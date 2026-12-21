import test from 'node:test';
import assert from 'node:assert/strict';
import { createExtraHoursAllocation, extraHoursForEntry, extraHoursMonthSummary, validateExtraHoursAllocation } from '../src/extra-hours.js';
import { attendanceCsv, attendanceExportRows } from '../src/attendance-csv.js';

const child = {
  id: 'c',
  contractStartDate: '2026-01-01',
  contractMode: 'weekly',
  contractSchedules: { A: {
    monday: { arrival: '08:00', departure: '17:00' },
    tuesday: { arrival: '08:00', departure: '17:00' },
  } },
};
const entry = { childId: 'c', date: '2026-12-21', arrival: '07:30', departure: '17:30', status: 'present' };
const amounts = { complementaryMinutes: 15, supplementaryMinutes: 15, recoveryMinutes: 15 };
const declared = (values = entry) => ({ ...values, extraHoursAllocation: createExtraHoursAllocation(child, values, amounts) });

test('détecte séparément les plages hors contrat sans compensation et arrondit leur somme au quart', () => {
  assert.equal(extraHoursForEntry(child, entry).minutes, 60);
  assert.equal(extraHoursForEntry(child, { ...entry, departure: '16:00' }).minutes, 30);
  assert.equal(extraHoursForEntry(child, { ...entry, arrival: '07:56', departure: '17:04' }).minutes, 15);
  assert.equal(extraHoursForEntry(child, { ...entry, arrival: '07:57', departure: '17:04' }).minutes, 0);
  assert.equal(extraHoursForEntry(child, { ...entry, arrival: '06:00', departure: '07:00' }).minutes, 60);
  assert.equal(extraHoursForEntry(child, { ...entry, date: '2026-12-23' }).minutes, 600);
});

test('permet une répartition partielle sans changer la présence ni le seuil hebdomadaire', () => {
  const values = declared();
  const report = extraHoursForEntry(child, values);
  assert.equal(report.remainingMinutes, 15);
  assert.equal(report.recoveryMinutes, 15);
  assert.equal(report.status, 'À répartir');
  assert.equal(validateExtraHoursAllocation(values.extraHoursAllocation, child, values), '');
  const before = extraHoursMonthSummary([entry], child, '2026-12', new Date(2026, 11, 22));
  const after = extraHoursMonthSummary([values], child, '2026-12', new Date(2026, 11, 22));
  assert.equal(before.weeks.at(-1).attendanceMinutes, after.weeks.at(-1).attendanceMinutes);
  assert.equal(after.weeks.at(-1).attendanceMinutes, 600);
});

test('sépare les heures normales des HC, HS et récup sans modifier la présence', () => {
  const report = extraHoursForEntry(child, declared());
  assert.equal(report.normalMinutes, 555);
  assert.equal(report.normalMinutes + report.complementaryMinutes + report.supplementaryMinutes + report.recoveryMinutes, 600);
  assert.equal(report.remainingMinutes, 15);
  assert.equal(extraHoursForEntry(child, entry).normalMinutes, 600);
  const full = { ...entry, extraHoursAllocation: createExtraHoursAllocation(child, entry, {
    complementaryMinutes: 15, supplementaryMinutes: 30, recoveryMinutes: 15,
  }) };
  assert.equal(extraHoursForEntry(child, full).normalMinutes, 540);
  const summary = extraHoursMonthSummary([full], child, '2026-12', new Date(2026, 11, 22));
  assert.equal(summary.normalMinutes, 540);
  assert.equal(summary.weeks.at(-1).normalMinutes, 540);
  assert.equal(summary.weeks.at(-1).attendanceMinutes, 600);
});

test('calcule les HN par journée arrondie sans déduire l’excédent déclaré HC', () => {
  const flexible = { ...child, allowComplementaryOverrun: true };
  for (const [departure, hc, hs, recovery, normal] of [
    ['17:15', 60, 0, 0, 540],
    ['17:05', 60, 0, 0, 540],
    ['17:08', 60, 0, 0, 540],
    ['17:30', 90, 15, 15, 540],
  ]) {
    const values = { ...entry, arrival: '08:00', departure };
    values.extraHoursAllocation = createExtraHoursAllocation(flexible, values, {
      complementaryMinutes: hc, supplementaryMinutes: hs, recoveryMinutes: recovery,
      overrunReason: 'Accord du contrat',
    });
    const report = extraHoursForEntry(flexible, values);
    assert.equal(report.stale, false);
    assert.equal(report.normalMinutes, normal);
    assert.equal(report.normalMinutes + hc + hs + recovery - report.overrunMinutes,
      Math.round(((Number(departure.slice(0, 2)) - 8) * 60 + Number(departure.slice(3))) / 15) * 15);
  }
  const unscheduled = { ...entry, date: '2026-12-23', arrival: '08:00', departure: '09:00' };
  unscheduled.extraHoursAllocation = createExtraHoursAllocation(child, unscheduled, {
    complementaryMinutes: 30, supplementaryMinutes: 15, recoveryMinutes: 15,
  });
  assert.equal(extraHoursForEntry(child, unscheduled).normalMinutes, 0);
  const exported = attendanceExportRows([unscheduled], child, '2026-12', new Date(2026, 11, 24));
  assert.equal(exported[1][exported[0].indexOf('Heures normales (h)')], '0,00');
  const roundedEntries = ['21', '22'].map(day => ({
    ...entry, date: `2026-12-${day}`, arrival: '08:00', departure: '17:07',
  }));
  assert.equal(extraHoursMonthSummary(roundedEntries, child, '2026-12', new Date(2026, 11, 23)).normalMinutes, 1080);
});

test('ne fournit pas de HN fiables pour une répartition périmée ou une journée non calculable', () => {
  const stale = { ...declared(), departure: '18:00' };
  assert.equal(extraHoursForEntry(child, stale).normalMinutes, null);
  assert.equal(extraHoursForEntry(child, { ...entry, departure: '' }).normalMinutes, null);
  assert.equal(extraHoursForEntry({ id: 'c' }, entry).normalMinutes, null);
  assert.equal(extraHoursForEntry(child, { ...entry, status: 'absent' }).normalMinutes, null);
  for (const invalid of [stale, { ...entry, departure: '' }]) {
    const summary = extraHoursMonthSummary([
      declared({ ...entry, date: '2026-12-14' }), invalid,
    ], child, '2026-12', new Date(2026, 11, 22));
    assert.equal(summary.weeks.at(-1).normalMinutes, null);
    assert.equal(summary.normalMinutes, null);
    assert.equal(summary.provisional, true);
  }
});

test('refuse dépassements, fractions hors quart, valeurs négatives ou invalides', () => {
  for (const overrides of [
    { complementaryMinutes: 75 }, { recoveryMinutes: -15 }, { recoveryMinutes: 1 },
    { recoveryMinutes: NaN }, { recoveryMinutes: '15' },
  ]) {
    const allocation = createExtraHoursAllocation(child, entry, { ...amounts, ...overrides });
    assert.notEqual(validateExtraHoursAllocation(allocation, child, entry), '');
  }
});

test('autorise une dérogation manuelle HC par contrat avec motif et conserve les compteurs réels', () => {
  const flexible = { ...child, allowComplementaryOverrun: true };
  const values = { ...entry, arrival: '08:00', departure: '17:15' };
  const allocation = createExtraHoursAllocation(flexible, values, {
    complementaryMinutes: 60, supplementaryMinutes: 0, recoveryMinutes: 0,
    overrunReason: 'Heure entamée selon accord du contrat',
  });
  assert.notEqual(validateExtraHoursAllocation(allocation, child, values), '');
  assert.equal(validateExtraHoursAllocation(allocation, flexible, values), '');
  const report = extraHoursForEntry(flexible, { ...values, extraHoursAllocation: allocation });
  assert.equal(report.rawMinutes, 15);
  assert.equal(report.minutes, 15);
  assert.equal(report.complementaryMinutes, 60);
  assert.equal(report.overrunMinutes, 45);
  assert.equal(report.remainingMinutes, 0);
  assert.equal(report.stale, false);
  const summary = extraHoursMonthSummary([{ ...values, extraHoursAllocation: allocation }], flexible, '2026-12', new Date(2026, 11, 22));
  assert.equal(summary.overrunMinutes, 45);
  assert.equal(summary.weeks.at(-1).attendanceMinutes, 555);
  assert.equal(summary.weeks.at(-1).excessMinutes, 0);
  assert.equal(extraHoursForEntry(child, { ...values, extraHoursAllocation: allocation }).stale, true);
});

test('exige un motif et refuse toute dérogation HS/récup ou sans présence réelle hors contrat', () => {
  const flexible = { ...child, allowComplementaryOverrun: true };
  const values = { ...entry, arrival: '08:00', departure: '17:15' };
  const amounts = {
    complementaryMinutes: 60, supplementaryMinutes: 0, recoveryMinutes: 0,
    overrunReason: 'Accord du contrat',
  };
  for (const overrides of [
    { overrunReason: '' }, { overrunReason: '  ' }, { overrunReason: 'x'.repeat(501) },
    { overrunReason: 123 }, { supplementaryMinutes: 15, recoveryMinutes: 15 },
    { supplementaryMinutes: 30 }, { recoveryMinutes: 30 },
  ]) {
    const allocation = createExtraHoursAllocation(flexible, values, { ...amounts, ...overrides });
    assert.notEqual(validateExtraHoursAllocation(allocation, flexible, values), '');
  }
  const regular = { ...values, departure: '17:00' };
  assert.notEqual(validateExtraHoursAllocation(createExtraHoursAllocation(flexible, regular, amounts), flexible, regular), '');
  const short = { ...values, departure: '17:05' };
  const allocation = createExtraHoursAllocation(flexible, short, amounts);
  assert.equal(validateExtraHoursAllocation(allocation, flexible, short), '');
  const report = extraHoursForEntry(flexible, { ...short, extraHoursAllocation: allocation });
  assert.equal(report.rawMinutes, 5);
  assert.equal(report.minutes, 0);
  assert.equal(report.overrunMinutes, 60);
});

test('exporte séparément la dérogation HC et son motif sans gonfler les présences', () => {
  const flexible = { ...child, allowComplementaryOverrun: true };
  const values = { ...entry, arrival: '08:00', departure: '17:15' };
  values.extraHoursAllocation = createExtraHoursAllocation(flexible, values, {
    complementaryMinutes: 60, supplementaryMinutes: 0, recoveryMinutes: 0,
    overrunReason: 'Heure entamée',
  });
  const rows = attendanceExportRows([values], flexible, '2026-12', new Date(2026, 11, 22));
  const col = name => rows[0].indexOf(name);
  assert.ok(rows.every(row => row.length === rows[0].length));
  assert.equal(rows[1][col('Excédent déclaré HC (h)')], '0,75');
  assert.equal(rows[1][col('Motif de la dérogation HC')], 'Heure entamée');
  assert.equal(rows[1][col('Durée décimale (h)')], '9,25');
  assert.equal(rows[1][col('Heures normales (h)')], '9,00');
  const week = rows.find(row => row[col('Début semaine')] === '2026-12-21');
  assert.equal(week[col('Excédent déclaré HC (h)')], '0,75');
  assert.equal(week[col('Présence semaine (h)')], '9,25');
  assert.equal(week[col('Heures normales (h)')], '9,00');
});
test('conserve mais exclut les anciennes déclarations après modification des horaires, contrats ou repères', () => {
  const values = declared();
  const changed = { ...values, departure: '18:00' };
  const report = extraHoursForEntry(child, changed);
  assert.equal(report.stale, true);
  assert.equal(report.complementaryMinutes, 0);
  assert.equal(report.remainingMinutes, 90);
  assert.equal(values.extraHoursAllocation.complementaryMinutes, 15);
  const alternate = {
    ...child, contractMode: 'alternating', referenceWeek: '2026-12-21',
    contractSchedules: { ...child.contractSchedules, B: { monday: { arrival: '09:00', departure: '16:00' } } },
    contractWeekResets: [{ date: '2026-12-21', week: 'B' }],
  };
  assert.equal(extraHoursForEntry(alternate, values).stale, true);
  assert.equal(extraHoursForEntry({ ...child, contractPeriods: [{
    effectiveFrom: '2026-12-01', contractMode: 'weekly',
    contractSchedules: { A: { monday: { arrival: '09:00', departure: '16:00' } } },
  }] }, values).stale, true);
});

test('ne transforme pas un contrat manquant ou un pointage incomplet en zéro heure fiable', () => {
  assert.equal(extraHoursForEntry(child, { ...entry, departure: '' }).minutes, null);
  assert.equal(extraHoursForEntry({ id: 'c' }, entry).minutes, null);
  assert.equal(extraHoursForEntry({ id: 'c', contractArrival: '08:00' }, entry).minutes, null);
  assert.equal(extraHoursForEntry({ id: 'c', contractArrival: '08:00', contractDeparture: '17:00' }, entry).minutes, 60);
  assert.equal(extraHoursForEntry({ ...child, contractEndDate: '2026-12-20' }, entry).minutes, null);
  assert.equal(extraHoursForEntry(child, { ...entry, status: 'absent' }).minutes, 0);
});

test('affecte les répartitions au mois du dimanche, exclut le futur et avertit en cas d’absence', () => {
  const values = declared({ ...entry, date: '2026-12-28' });
  assert.equal(extraHoursMonthSummary([values], child, '2026-12', new Date(2027, 0, 4)).complementaryMinutes, 0);
  const summary = extraHoursMonthSummary([
    values, { ...entry, date: '2027-01-01', status: 'absent' },
  ], child, '2027-01', new Date(2027, 0, 4));
  assert.equal(summary.complementaryMinutes, 15);
  assert.equal(summary.weeks[0].start, '2026-12-28');
  assert.equal(summary.normalMinutes, 555);
  assert.equal(summary.absence, true);
  assert.equal(summary.provisional, true);
  const current = extraHoursMonthSummary([declared(), { ...entry, date: '2026-12-22' }], child, '2026-12', new Date(2026, 11, 21));
  assert.equal(current.weeks.at(-1).attendanceMinutes, 600);
  assert.equal(current.remainingMinutes, 15);
  assert.equal(current.normalMinutes, 555);
});

test('exporte journées et semaines dans des lignes distinctes avec colonnes cohérentes et virgules décimales', () => {
  const values = { ...declared(), note: '=SUM(A1:A2); "test"' };
  const named = { ...child, name: 'Enfant test' };
  const today = new Date(2026, 11, 22);
  const rows = attendanceExportRows([values], named, '2026-12', today);
  const column = name => rows[0].indexOf(name);
  assert.ok(rows.every(row => row.length === rows[0].length));
  assert.equal(rows[1][column('HC déclarées (h)')], '0,25');
  assert.equal(rows[1][column('À répartir (h)')], '0,25');
  assert.equal(rows[1][column('Heures normales (h)')], '9,25');
  assert.match(rows[1][column('Avertissement')], /hors-plage non réparti inclus dans les HN/);
  assert.equal(rows[1][column('Type de ligne')], 'Journée');
  const week = rows.find(row => row[column('Début semaine')] === '2026-12-21');
  assert.equal(week[column('HC déclarées (h)')], '0,25');
  assert.equal(week[column('Présence semaine (h)')], '10,00');
  assert.equal(week[column('Heures normales (h)')], '9,25');
  assert.equal(week[column('Type de ligne')], 'Semaine (mois du dimanche)');
  const csv = attendanceCsv([values], named, '2026-12', today);
  assert.equal(csv[0], '\ufeff');
  assert.ok(csv.includes('"\u0027=SUM(A1:A2); ""test"""'));
  const staleRows = attendanceExportRows([{ ...values, departure: '18:00' }], named, '2026-12', today);
  assert.equal(staleRows[1][column('HC déclarées (h)')], '0,00');
  assert.equal(staleRows[1][column('État répartition')], 'À revalider');
  assert.equal(staleRows[1][column('Heures normales (h)')], '');
  const staleWeek = staleRows.find(row => row[column('Début semaine')] === '2026-12-21');
  assert.equal(staleWeek[column('Heures normales (h)')], '');
  assert.match(staleWeek[column('Avertissement')], /HN non calculables/);
});

test('garde le total observé de 45 h même si le dépassement est déclaré en récup', () => {
  const entries = ['21', '22', '23', '24', '25'].map(day => {
    const values = { ...entry, date: `2026-12-${day}`, arrival: '08:00', departure: '18:00' };
    const report = extraHoursForEntry(child, values);
    return {
      ...values,
      extraHoursAllocation: createExtraHoursAllocation(child, values, {
        complementaryMinutes: 0, supplementaryMinutes: 0, recoveryMinutes: report.minutes,
      }),
    };
  });
  const week = extraHoursMonthSummary(entries, child, '2026-12', new Date(2026, 11, 28)).weeks.at(-1);
  assert.equal(week.attendanceMinutes, 50 * 60);
  assert.equal(week.excessMinutes, 5 * 60);
  assert.equal(week.recoveryMinutes, 32 * 60);
});
