import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDirectusClient } from '../src/directus.js';
import { contractForChildDate } from '../src/attendance.js';
import { createExtraHoursAllocation, extraHoursForEntry } from '../src/extra-hours.js';

test('repères A/B et répartitions HC/HS/récup : stockage privé, contraintes et suppression en cascade', {
  skip: process.env.ASSMAT_DIRECTUS_TEST !== '1',
}, async () => {
  process.loadEnvFile('.env');
  const base = 'http://localhost:8055';
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.DIRECTUS_ADMIN_EMAIL, password: process.env.DIRECTUS_ADMIN_PASSWORD }),
  });
  assert.equal(login.ok, true, 'Connexion administrateur locale nécessaire.');
  const token = (await login.json()).data.access_token;
  const admin = async (path, method = 'GET', body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const details = await response.json();
      const fields = (details.errors || []).map(error => `${error.extensions?.code || 'ERREUR'}:${error.extensions?.field || ''}`).join(', ');
      assert.fail(`Échec API locale : ${method} ${path} (${response.status}, ${fields}).`);
    }
    return response.status === 204 ? null : (await response.json()).data;
  };
  const roles = await admin('/roles?limit=-1');
  const role = roles.find(item => item.name === 'Assmat Chrono');
  assert.ok(role, 'Rôle privé Assmat Chrono nécessaire.');
  const userId = randomUUID();
  const childId = randomUUID();
  const email = `week-reset-${userId}@example.com`;
  const password = `Aa9!${randomUUID()}${randomUUID()}`;
  let userCreated = false;
  let childCreated = false;
  try {
    await admin('/users', 'POST', { id: userId, email, password, role: role.id, status: 'active' });
    userCreated = true;
    const client = createDirectusClient(base, 'integ');
    await client.login(email, password);
    await client.createChild({
      id: childId,
      name: 'Test temporaire repère A/B',
      contractStartDate: '2026-01-01',
      contractEndDate: '2026-12-31',
      contractMode: 'alternating',
      referenceWeek: '2026-03-16',
      contractSchedules: { A: {}, B: {} },
    });
    childCreated = true;
    const reset = { id: randomUUID(), childId, date: '2026-03-23', week: 'A' };
    await client.createContractWeekReset(reset);
    const child = (await client.load()).children.find(item => item.id === childId);
    assert.deepEqual(child.contractWeekResets, [reset]);
    assert.equal(contractForChildDate(child, new Date(2026, 2, 23)).week, 'A');
    const entry = {
      id: randomUUID(), childId, date: '2026-03-23', status: 'present',
      arrival: '08:00', departure: '18:00', exceptional: true, activities: [], note: 'Test temporaire répartition',
    };
    entry.extraHoursAllocation = createExtraHoursAllocation(child, entry, {
      complementaryMinutes: 60, supplementaryMinutes: 60, recoveryMinutes: 60,
    });
    await client.createEntry(entry);
    let stored = (await client.load()).entries.find(item => item.id === entry.id);
    assert.deepEqual(stored.extraHoursAllocation, entry.extraHoursAllocation);
    assert.equal(stored.arrival, '08:00');
    assert.equal(stored.departure, '18:00');
    assert.equal(extraHoursForEntry(child, stored).remainingMinutes, 420);
    for (const recoveryMinutes of [-15, 1, '15']) {
      await assert.rejects(client.updateEntry({
        ...entry, extraHoursAllocation: { ...entry.extraHoursAllocation, recoveryMinutes },
      }));
    }
    await client.updateEntry({ ...entry, departure: '17:00' });
    stored = (await client.load()).entries.find(item => item.id === entry.id);
    assert.equal(extraHoursForEntry(child, stored).stale, true);
    assert.equal(extraHoursForEntry(child, stored).complementaryMinutes, 0);
    await client.updateEntry({ ...entry, extraHoursAllocation: null });
    assert.equal((await client.load()).entries.find(item => item.id === entry.id).extraHoursAllocation, null);
    const publicAllocation = await fetch(`${base}/items/attendance/${entry.id}?fields=id,extra_hours_allocation`);
    assert.ok([401, 403].includes(publicAllocation.status), 'Aucun accès public aux déclarations.');
    assert.equal(child.allowComplementaryOverrun, false);
    const flexible = { ...child, allowComplementaryOverrun: true };
    await client.updateChild(flexible);
    const override = createExtraHoursAllocation(flexible, entry, {
      complementaryMinutes: 660, supplementaryMinutes: 0, recoveryMinutes: 0,
      overrunReason: 'Accord du contrat : heure entamée',
    });
    await client.updateEntry({ ...entry, extraHoursAllocation: override });
    const reloaded = await client.load();
    const reloadedChild = reloaded.children.find(item => item.id === childId);
    const reloadedEntry = reloaded.entries.find(item => item.id === entry.id);
    assert.equal(reloadedChild.allowComplementaryOverrun, true);
    assert.equal(reloadedEntry.extraHoursAllocation.overrunReason, override.overrunReason);
    assert.equal(extraHoursForEntry(reloadedChild, reloadedEntry).overrunMinutes, 60);
    for (const overrunReason of [123, 'x'.repeat(501)]) {
      await assert.rejects(client.updateEntry({
        ...entry, extraHoursAllocation: { ...override, overrunReason },
      }));
    }
    await client.updateChild({ ...flexible, allowComplementaryOverrun: false });
    const disabled = (await client.load()).children.find(item => item.id === childId);
    assert.equal(disabled.allowComplementaryOverrun, false);
    assert.equal(extraHoursForEntry(disabled, reloadedEntry).stale, true);
    await assert.rejects(client.createContractWeekReset({ ...reset, id: randomUUID() }));
    await assert.rejects(client.createContractWeekReset({ ...reset, id: randomUUID(), date: '2026-03-24' }));
    await assert.rejects(client.createContractWeekReset({ ...reset, id: randomUUID(), date: '2026-03-30', week: 'C' }));
    const publicRead = await fetch(`${base}/items/contract_week_resets`);
    assert.ok([401, 403].includes(publicRead.status), 'Aucun accès public aux repères.');
    await client.deleteContractWeekReset(reset.id);
    const restored = (await client.load()).children.find(item => item.id === childId);
    assert.equal(contractForChildDate(restored, new Date(2026, 2, 23)).week, 'B');
    await client.createContractWeekReset(reset);
    const absence = {
      id: randomUUID(), childId, date: '2026-03-24', status: 'absent',
      absenceReason: 'caregiver_absence', arrival: '', departure: '', activities: [], note: 'Test temporaire absence assmat',
    };
    await client.createEntry(absence);
    assert.equal((await client.load()).entries.find(item => item.id === absence.id).absenceReason, 'caregiver_absence');
    await assert.rejects(client.updateEntry({ ...absence, absenceReason: 'invalid_reason' }));
    await client.deleteEntry(absence.id);
    await client.deleteChild(childId);
    childCreated = false;
    const leftovers = await admin(`/items/contract_week_resets?filter[child][_eq]=${childId}`);
    assert.deepEqual(leftovers, []);
    await client.logout();
  } finally {
    try {
      if (childCreated) await admin(`/items/children/${childId}`, 'DELETE');
    } finally {
      if (userCreated) await admin(`/users/${userId}`, 'DELETE');
    }
  }
});
