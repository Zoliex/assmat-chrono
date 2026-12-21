import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectusClient } from '../src/directus.js';

const response = (data, status = 200) => new Response(status === 204 ? null : JSON.stringify({ data }), { status });

test('exige HTTPS en production et refuse les identifiants dans l’URL', () => {
  assert.throws(() => createDirectusClient('', 'production'));
  assert.throws(() => createDirectusClient('http://localhost:8055', 'production'));
  assert.throws(() => createDirectusClient('https://user:password@example.com', 'production'));
  assert.doesNotThrow(() => createDirectusClient('http://localhost:8055', 'integ'));
});

test('charge et convertit les données Directus sans conversion de date', async () => {
  const calls = [];
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/login')) return response({ access_token: 'access', refresh_token: 'refresh' });
    if (url.includes('/items/children')) return response([{ id: 'c', name: 'Léa', active: true, contract_mode: 'weekly', contract_schedules: { A: {} }, contract_start_date: '2026-01-01', contract_end_date: null, allow_complementary_overrun: true }]);
    if (url.includes('/items/attendance')) return response([{ id: 'a', child: 'c', date: '2026-03-19', status: 'present', arrival: '08:30:00', departure: null, exceptional: false }]);
    if (url.includes('/items/contract_schedule_periods')) return response([{ id: 'p', child: 'c', effective_from: '2026-03-01', effective_to: '2026-03-31', contract_mode: 'weekly', contract_schedules: { A: { monday: { arrival: '09:00', departure: '16:00' } } } }]);
    if (url.includes('/items/contract_week_resets')) return response([{ id: 'r', child: 'c', date: '2026-03-23', week: 'B' }]);
    throw new Error('Requête inattendue');
  });
  await client.login('test@example.com', 'password');
  const state = await client.load();
  assert.equal(state.children[0].name, 'Léa');
  assert.equal(state.children[0].contractStartDate, '2026-01-01');
  assert.equal(state.children[0].allowComplementaryOverrun, true);
  assert.equal(state.children[0].contractPeriods[0].effectiveFrom, '2026-03-01');
  assert.equal(state.children[0].contractPeriods[0].effectiveTo, '2026-03-31');
  assert.deepEqual(state.children[0].contractWeekResets, [{ id: 'r', childId: 'c', date: '2026-03-23', week: 'B' }]);
  assert.equal(state.entries[0].date, '2026-03-19');
  assert.equal(state.entries[0].arrival, '08:30');
  assert.equal(state.entries[0].departure, '');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer access');
});

test('refuse de charger des fiches de présence dupliquées depuis Directus', async () => {
  const client = createDirectusClient('http://localhost:8055', 'integ', async url => {
    if (url.endsWith('/auth/login')) return response({ access_token: 'access', refresh_token: 'refresh' });
    if (url.includes('/items/children')) return response([]);
    if (url.includes('/items/attendance')) {
      return response([
        { id: 'a', child: 'c', date: '2026-03-19' },
        { id: 'b', child: 'c', date: '2026-03-19' },
      ]);
    }
    if (url.includes('/items/contract_schedule_periods')) return response([]);
    if (url.includes('/items/contract_week_resets')) return response([]);
    throw new Error('Requête inattendue');
  });
  await client.login('test@example.com', 'password');
  await assert.rejects(client.load(), /plusieurs fiches de présence pour un même enfant et une même date/);
});

test('transmet les dates du contrat et les périodes d’horaires à Directus', async () => {
  const calls = [];
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/login')) return response({ access_token: 'access', refresh_token: 'refresh' });
    return response(JSON.parse(options.body || '{}'));
  });
  await client.login('test@example.com', 'password');
  await client.createChild({ id: 'c', name: 'Léa', contractStartDate: '2026-01-01', contractEndDate: '2029-01-01', allowComplementaryOverrun: true });
  assert.equal(JSON.parse(calls.at(-1).options.body).contract_start_date, '2026-01-01');
  assert.equal(JSON.parse(calls.at(-1).options.body).contract_end_date, '2029-01-01');
  assert.equal(JSON.parse(calls.at(-1).options.body).allow_complementary_overrun, true);
  await client.updateChild({ id: 'c', allowComplementaryOverrun: false });
  assert.equal(JSON.parse(calls.at(-1).options.body).allow_complementary_overrun, false);
  const period = {
    id: 'p',
    childId: 'c',
    effectiveFrom: '2026-06-01',
    effectiveTo: '2026-06-30',
    contractMode: 'weekly',
    referenceWeek: '',
    contractSchedules: { A: { monday: { arrival: '09:00', departure: '16:00' } }, B: {} },
    note: 'Horaires d’été',
  };
  await client.createContractPeriod(period);
  assert.equal(calls.at(-1).url, 'http://localhost:8055/items/contract_schedule_periods');
  assert.deepEqual(JSON.parse(calls.at(-1).options.body), {
    id: 'p',
    child: 'c',
    effective_from: '2026-06-01',
    effective_to: '2026-06-30',
    contract_mode: 'weekly',
    contract_reference_week: null,
    contract_schedules: period.contractSchedules,
    note: 'Horaires d’été',
  });
  await client.updateContractPeriod(period);
  assert.equal(calls.at(-1).url, 'http://localhost:8055/items/contract_schedule_periods/p');
  assert.equal(calls.at(-1).options.method, 'PATCH');
});

test('transmet et relit le motif sans en inventer pour les anciennes absences', async () => {
  let payload;
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    if (url.endsWith('/auth/login')) return response({ access_token: 'access', refresh_token: 'refresh' });
    if (url.includes('/items/children')) return response([]);
    if (url.includes('/items/contract_week_resets')) return response([]);
    if (options.method === 'POST' || options.method === 'PATCH') {
      payload = JSON.parse(options.body);
      return response(payload);
    }
    return response([{ id: 'a', child: 'c', date: '2026-03-19', status: 'absent', absence_reason: 'caregiver_leave' }, { id: 'b', child: 'c', date: '2026-03-20', status: 'absent', absence_reason: null }, { id: 'c', child: 'c', date: '2026-03-23', status: 'absent', absence_reason: 'caregiver_absence' }]);
  });
  await client.login('test@example.com', 'password');
  await client.createEntry({ id: 'a', childId: 'c', date: '2026-03-19', status: 'absent', absenceReason: 'caregiver_leave' });
  assert.equal(payload.absence_reason, 'caregiver_leave');
  await client.createEntry({ id: 'b', childId: 'c', date: '2026-05-01', status: 'absent', absenceReason: 'public_holiday' });
  assert.equal(payload.absence_reason, 'public_holiday');
  await client.createEntry({ id: 'c', childId: 'c', date: '2026-03-23', status: 'absent', absenceReason: 'caregiver_absence' });
  assert.equal(payload.absence_reason, 'caregiver_absence');
  const state = await client.load();
  assert.equal(state.entries[0].absenceReason, 'caregiver_leave');
  assert.equal(state.entries[1].absenceReason, '');
  assert.equal(state.entries[2].absenceReason, 'caregiver_absence');
  await client.updateEntry({ id: 'a', status: 'present', absenceReason: 'caregiver_leave' });
  assert.equal(payload.absence_reason, null);
});

test('enregistre et supprime les repères A/B dans une collection dédiée', async () => {
  const calls = [];
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    calls.push({ url, options });
    return response({});
  });
  await client.createContractWeekReset({ id: 'r', childId: 'c', date: '2026-03-23', week: 'B' });
  assert.equal(calls.at(-1).url, 'http://localhost:8055/items/contract_week_resets');
  assert.deepEqual(JSON.parse(calls.at(-1).options.body), { id: 'r', child: 'c', date: '2026-03-23', week: 'B' });
  await client.deleteContractWeekReset('r');
  assert.equal(calls.at(-1).url, 'http://localhost:8055/items/contract_week_resets/r');
  assert.equal(calls.at(-1).options.method, 'DELETE');
});

test('transmet, relit et efface les déclarations HC HS récup sans toucher aux heures réelles', async () => {
  const allocation = { complementaryMinutes: 15, supplementaryMinutes: 0, recoveryMinutes: 30, basis: 'référence', overrunReason: 'Accord du contrat' };
  let payload;
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    if (options.method === 'POST' || options.method === 'PATCH') {
      payload = JSON.parse(options.body);
      return response(payload);
    }
    return response(url.includes('/items/attendance')
      ? [{ id: 'a', child: 'c', date: '2026-12-21', arrival: '08:00:00', departure: '18:00:00', extra_hours_allocation: allocation }]
      : []);
  });
  await client.createEntry({ id: 'a', arrival: '08:00', departure: '18:00', extraHoursAllocation: allocation });
  assert.deepEqual(payload.extra_hours_allocation, allocation);
  assert.equal(payload.departure, '18:00');
  const state = await client.load();
  assert.deepEqual(state.entries[0].extraHoursAllocation, allocation);
  await client.updateEntry({ id: 'a', extraHoursAllocation: null });
  assert.equal(payload.extra_hours_allocation, null);
});

test('refuse une répartition mal formée venant de Directus au lieu de l’ignorer', async () => {
  const client = createDirectusClient('http://localhost:8055', 'integ', async url => response(
    url.includes('/items/attendance') ? [{ id: 'a', extra_hours_allocation: { recoveryMinutes: -1 } }] : [],
  ));
  await assert.rejects(client.load(), /Répartition HC\/HS\/récup invalide/);
});
test('signale une collection de repères non configurée sans inventer de cycle', async () => {
  const client = createDirectusClient('http://localhost:8055', 'integ', async url => (
    url.includes('/items/contract_week_resets') ? response(null, 403) : response([])
  ));
  await assert.rejects(client.load(), /Accès refusé/);
});
test('renouvelle une session expirée et ne masque pas un refus Directus', async () => {
  let attempts = 0;
  const client = createDirectusClient('http://localhost:8055', 'integ', async url => {
    if (url.endsWith('/auth/login')) return response({ access_token: 'old', refresh_token: 'refresh' });
    if (url.endsWith('/auth/refresh')) return response({ access_token: 'new', refresh_token: 'new-refresh' });
    if (url.endsWith('/items/children')) {
      attempts++;
      return attempts === 1 ? response(null, 401) : response(null, 403);
    }
    throw new Error('Requête inattendue');
  });
  await client.login('test@example.com', 'password');
  await assert.rejects(client.createChild({ id: 'c' }), /Accès refusé/);
  assert.equal(attempts, 2);
});

test('partage le renouvellement entre deux lectures simultanées', async () => {
  let refreshes = 0;
  const client = createDirectusClient('http://localhost:8055', 'integ', async (url, options) => {
    if (url.endsWith('/auth/login')) return response({ access_token: 'old', refresh_token: 'refresh' });
    if (url.endsWith('/auth/refresh')) {
      refreshes++;
      await new Promise(resolve => setTimeout(resolve, 10));
      return response({ access_token: 'new', refresh_token: 'new-refresh' });
    }
    return options.headers.Authorization === 'Bearer old' ? response(null, 401) : response([]);
  });
  await client.login('test@example.com', 'password');
  assert.deepEqual(await client.load(), { children: [], entries: [] });
  assert.equal(refreshes, 1);
});

test('n’envoie pas d’en-tête Authorization vide en mode proxy sans login', async () => {
  const headers = [];
  const client = createDirectusClient('https://example.com/directus', 'production', async (_url, options) => {
    headers.push(options.headers);
    return response([]);
  });
  await client.load();
  assert.equal(headers.length, 4);
  for (const item of headers) {
    assert.equal('Authorization' in item, false);
  }
});
