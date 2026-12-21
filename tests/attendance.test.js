import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContractWeekReset } from '../src/attendance.js';
import { absenceReasonLabel, adjacentWeekday, alternatingWeekForDate, attendanceMinutes, attendanceMonthSummary, attendanceReportDays, contractForChildDate, contractForDate, contractPresenceDelta, contractWeekMinutes, duration, formatContractWeekDuration, hasDuplicateAttendance, initialAbsenceReason, initialAttendanceStatus, isFrenchNationalHoliday, isWeekday, roundedDecimalHours, upsertAttendance, validateAttendance, validateContractDates, validateContractHours, validateContractPeriod, validateContractWeek, weeklyExcessMonthSummary } from '../src/attendance.js';

test('exclut les samedis et dimanches de la navigation', () => {
  assert.equal(isWeekday(new Date(2026, 2, 20)), true);
  assert.equal(isWeekday(new Date(2026, 2, 21)), false);
  assert.equal(isWeekday(new Date(2026, 2, 22)), false);
  assert.equal(adjacentWeekday(new Date(2026, 2, 20), 1).getDay(), 1);
  assert.equal(adjacentWeekday(new Date(2026, 2, 23), -1).getDay(), 5);
});

test('détecte les jours fériés nationaux fixes et mobiles en France métropolitaine', () => {
  for (const date of [
    new Date(2026, 0, 1),
    new Date(2026, 4, 1),
    new Date(2026, 6, 14),
    new Date(2026, 11, 25),
    new Date(2026, 3, 6),
    new Date(2026, 4, 14),
    new Date(2026, 4, 25),
  ]) {
    assert.equal(isFrenchNationalHoliday(date), true);
  }
  assert.equal(isFrenchNationalHoliday(new Date(2026, 3, 5)), false);
  assert.equal(isFrenchNationalHoliday(new Date(2026, 6, 13)), false);
});

test('accepte une arrivée seule et rejette les horaires égaux ou inversés', () => {
  assert.equal(validateAttendance('08:30', '', ''), '');
  assert.equal(validateAttendance('', '', '', ['RPE']), '');
  assert.equal(validateAttendance('', '', '', [], 'absent'), '');
  assert.equal(validateAttendance('', '', '', [], 'present', true), '');
  assert.notEqual(validateAttendance('08:30', '08:30', ''), '');
  assert.notEqual(validateAttendance('17:00', '08:00', ''), '');
  assert.notEqual(validateAttendance('17:00', '08:00', '', [], 'present', true), '');
  assert.notEqual(validateAttendance('', '', '  '), '');
});

test('calcule les durées sans convertir la date locale', () => {
  assert.equal(duration('08:30', '17:15'), '8 h 45');
  assert.equal(duration('08:30', ''), 'À compléter');
  assert.equal(duration('08:30', '08:30'), 'Horaires invalides');
});

test('arrondit les durées décimales au quart d’heure le plus proche', () => {
  assert.equal(roundedDecimalHours(attendanceMinutes({ arrival: '08:00', departure: '17:30' })), 9.5);
  assert.equal(roundedDecimalHours(547), 9);
  assert.equal(roundedDecimalHours(548), 9.25);
  assert.equal(roundedDecimalHours(7.5), 0.25);
  assert.equal(attendanceMinutes({ status: 'absent', arrival: '08:00', departure: '17:00' }), null);
  assert.equal(attendanceMinutes({ arrival: '08:00', departure: '' }), null);
  assert.equal(attendanceMinutes({ arrival: '17:00', departure: '08:00' }), null);
  assert.equal(attendanceMinutes({ arrival: '25:00', departure: '26:00' }), null);
});

test('prépare une cellule par jour pour le report, avec fériés enregistrés et horaires incomplets', () => {
  const days = attendanceReportDays([
    { date: '2026-05-02', arrival: '08:00', departure: '18:45' },
    { date: '2026-05-03', arrival: '08:00', departure: '17:08' },
    { date: '2026-05-04', status: 'absent', absenceReason: 'public_holiday' },
    { date: '2026-05-05', status: 'absent', absenceReason: 'planned' },
    { date: '2026-05-06', arrival: '08:00', departure: '' },
    { date: '2026-05-07', arrival: '17:00', departure: '08:00' },
    { date: '2026-06-02', arrival: '08:00', departure: '18:00' },
  ], '2026-05', 'Louis');
  assert.deepEqual(days.slice(0, 7), [
    { day: 1, value: '', status: 'empty' },
    { day: 2, value: '10,75', status: 'present' },
    { day: 3, value: '9,25', status: 'present' },
    { day: 4, value: 'FER', status: 'holiday' },
    { day: 5, value: 'ABSL', status: 'absent' },
    { day: 6, value: '', status: 'incomplete' },
    { day: 7, value: '', status: 'incomplete' },
  ]);
  assert.equal(days.length, 31);
});

test('distingue les codes d’absence assmat, enfant et férié sans ajouter d’heures', () => {
  const reasons = ['caregiver_leave', 'caregiver_absence', 'planned', 'public_holiday', 'not_scheduled', '', 'unknown'];
  const entries = reasons.map((absenceReason, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    status: 'absent', absenceReason,
  }));
  const days = attendanceReportDays(entries, '2026-12', 'Louis');
  assert.deepEqual(days.slice(0, 7).map(({ value }) => value), ['CO', 'ABSO', 'ABSL', 'FER', '', '', '']);
  assert.equal(days[0].status, 'absent');
  assert.equal(days[1].status, 'absent');
  assert.equal(days[3].status, 'holiday');
  assert.equal(attendanceReportDays(entries, '2026-12', '  élise ')[2].value, 'ABSÉ');
  assert.equal(attendanceReportDays(entries, '2026-12', 'e\u0301lise')[2].value, 'ABSÉ');
  assert.equal(attendanceReportDays(entries, '2026-12')[2].value, 'ABS');
  assert.equal(attendanceMonthSummary(entries).minutes, 0);
});

test('adapte le report aux mois de 28, 29, 30 et 31 jours', () => {
  for (const [month, length] of [['2025-02', 28], ['2024-02', 29], ['2026-04', 30], ['2026-01', 31]]) {
    const days = attendanceReportDays([], month);
    assert.equal(days.length, length);
    assert.equal(days.at(-1).day, length);
  }
});

test('totalise les minutes exactes avant arrondi et signale les présences incomplètes', () => {
  const summary = attendanceMonthSummary([
    { status: 'present', arrival: '08:00', departure: '17:07' },
    { status: 'present', arrival: '08:00', departure: '17:07' },
    { status: 'present', arrival: '08:00', departure: '17:00' },
    { status: 'absent', arrival: '', departure: '' },
    { status: 'present', arrival: '08:00', departure: '' },
    { status: 'present', arrival: '', departure: '' },
    { status: 'present', arrival: '17:00', departure: '08:00' },
  ]);
  assert.deepEqual(summary, { days: 3, incomplete: 3, minutes: 1634, underEightDays: 0, underEightMinutes: 0, overNineMinutes: 14 });
  assert.equal(roundedDecimalHours(summary.minutes), 27.25);
  assert.equal(roundedDecimalHours(summary.overNineMinutes), 0.25);
  assert.deepEqual(attendanceMonthSummary([]), { days: 0, incomplete: 0, minutes: 0, underEightDays: 0, underEightMinutes: 0, overNineMinutes: 0 });
});

test('compte les présences de moins de huit heures exactes et additionne leurs durées avant arrondi', () => {
  const summary = attendanceMonthSummary([
    { status: 'present', arrival: '08:00', departure: '15:59' },
    { status: 'present', arrival: '08:00', departure: '15:07' },
    { status: 'present', arrival: '08:00', departure: '15:07' },
    { status: 'present', arrival: '08:00', departure: '16:00' },
    { status: 'present', arrival: '08:00', departure: '16:01' },
    { status: 'absent', arrival: '', departure: '' },
    { status: 'present', arrival: '08:00', departure: '' },
  ]);
  assert.equal(summary.underEightDays, 3);
  assert.equal(summary.underEightMinutes, 1333);
  assert.equal(roundedDecimalHours(summary.underEightMinutes), 22.25);
  assert.equal(summary.incomplete, 1);
});

test('calcule les dépassements des semaines passées et les cumule par enfant', () => {
  const entries = [
    ...['06', '07', '08', '09', '10'].map((day, index) => ({ childId: 'a', date: `2026-07-${day}`, arrival: '08:00', departure: index < 3 ? '17:30' : '17:45' })),
    ...['13', '14', '15', '16', '17'].map(day => ({ childId: 'a', date: `2026-07-${day}`, arrival: '08:00', departure: '17:15' })),
    { childId: 'b', date: '2026-07-06', arrival: '00:00', departure: '23:59' },
  ];
  const result = weeklyExcessMonthSummary(entries, 'a', '2026-07', new Date(2026, 6, 19));
  assert.deepEqual(result.weeks.map(week => [week.start, week.minutes, week.excessMinutes]), [
    ['2026-06-29', 0, 0],
    ['2026-07-06', 48 * 60, 3 * 60],
    ['2026-07-13', 46 * 60 + 15, 75],
  ]);
  assert.equal(result.excessMinutes, 255);
  assert.equal(result.incomplete, false);
});

test('arrondit chaque journée avant le seuil de 45 h', () => {
  const week = departure => ['06', '07', '08', '09', '10'].map(day => ({
    childId: 'a', date: `2026-07-${day}`, arrival: '08:00', departure,
  }));
  const summary = entries => weeklyExcessMonthSummary(entries, 'a', '2026-07', new Date(2026, 6, 13)).weeks[1];
  const below = week('17:00');
  below[0].departure = '16:52';
  assert.equal(summary(below).minutes, 44 * 60 + 45);
  assert.equal(summary(below).excessMinutes, 0);
  assert.equal(summary(week('17:07')).excessMinutes, 0);
  assert.equal(summary(week('17:08')).excessMinutes, 75);
  const above = week('17:00');
  above[0].departure = '17:08';
  assert.equal(summary(above).excessMinutes, 15);
});

test('affecte la semaine entière au mois de son dimanche, même à la nouvelle année', () => {
  const entries = ['2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02']
    .map((date, index) => ({ childId: 'a', date, arrival: '08:00', departure: index < 3 ? '17:30' : '17:45' }));
  const today = new Date(2026, 0, 5);
  assert.equal(weeklyExcessMonthSummary(entries, 'a', '2025-12', today).excessMinutes, 0);
  const january = weeklyExcessMonthSummary(entries, 'a', '2026-01', today);
  assert.equal(january.excessMinutes, 180);
  assert.equal(january.weeks[0].start, '2025-12-29');
  assert.equal(january.weeks[0].end, '2026-01-04');
});

test('inclut la semaine en cours à titre provisoire, sans compter les pointages futurs', () => {
  const currentWeek = weeklyExcessMonthSummary([
    ...['21', '22', '23', '24', '25'].map(day => ({
      childId: 'a', date: `2026-12-${day}`, arrival: '08:00', departure: '17:30',
    })),
    { childId: 'a', date: '2026-12-26', arrival: '08:00', departure: '17:30' },
  ], 'a', '2026-12', new Date(2026, 11, 25));
  const weekOf21 = currentWeek.weeks.find(week => week.start === '2026-12-21');
  assert.equal(weekOf21.end, '2026-12-27');
  assert.equal(weekOf21.minutes, 47 * 60 + 30);
  assert.equal(weekOf21.excessMinutes, 2 * 60 + 30);
  assert.equal(weekOf21.records, 5);
  assert.equal(weekOf21.provisional, true);
  assert.equal(currentWeek.provisional, true);

  const sunday = weeklyExcessMonthSummary([], 'a', '2026-07', new Date(2026, 6, 5, 23, 59));
  assert.equal(sunday.weeks.length, 1);
  assert.equal(sunday.weeks[0].provisional, true);
  const monday = weeklyExcessMonthSummary([], 'a', '2026-07', new Date(2026, 6, 6));
  assert.equal(monday.weeks.find(week => week.start === '2026-07-06').provisional, true);
  assert.equal(weeklyExcessMonthSummary([], 'a', '2026-08', new Date(2026, 6, 31)).weeks.length, 0);
});

test('signale les semaines provisoires, y compris les saisies incomplètes du mois précédent', () => {
  const entries = [
    ...['2026-06-30', '2026-07-01', '2026-07-02', '2026-07-03']
      .map(date => ({ childId: 'a', date, arrival: '08:00', departure: '20:00' })),
    { childId: 'a', date: '2026-07-04', status: 'absent' },
    { childId: 'a', date: '2026-06-29', arrival: '08:00', departure: '' },
    { childId: 'b', date: '2026-06-29', arrival: '08:00', departure: '' },
  ];
  const result = weeklyExcessMonthSummary(entries, 'a', '2026-07', new Date(2026, 6, 6));
  assert.equal(result.weeks[0].incomplete, 1);
  assert.equal(result.weeks[0].excessMinutes, 180);
  assert.equal(result.excessMinutes, 180);
  assert.equal(result.incomplete, true);
});

test('signale séparément les périodes réellement effectuées avant ou après le contrat', () => {
  assert.equal(contractPresenceDelta('07:45', '16:00', '08:00', '17:00'), '07:45–08:00 (15 min)');
  assert.equal(contractPresenceDelta('08:00', '17:15', '08:00', '17:00'), '17:00–17:15 (15 min)');
  assert.equal(contractPresenceDelta('07:45', '17:30', '08:00', '17:00'), '07:45–08:00 (15 min) · 17:00–17:30 (30 min)');
  assert.equal(contractPresenceDelta('08:00', '16:00', '08:00', '17:00'), '');
  assert.equal(contractPresenceDelta('07:45', '', '08:00', '17:00'), '07:45–08:00 (15 min)');
  assert.equal(contractPresenceDelta('18:00', '19:00', '08:00', '17:00'), '18:00–19:00 (1 h)');
  assert.equal(contractPresenceDelta('', '17:15', '08:00', '17:00'), '17:00–17:15 (15 min)');
  assert.equal(contractPresenceDelta('07:45', '16:00', '', '17:00'), '');
});

test('valide les horaires de contrat facultatifs', () => {
  assert.equal(validateContractHours('', ''), '');
  assert.equal(validateContractHours('08:30', '17:30'), '');
  assert.notEqual(validateContractHours('08:30', ''), '');
  assert.notEqual(validateContractHours('17:30', '08:30'), '');
});

test('calcule et formate la durée hebdomadaire des horaires contractuels', () => {
  const schedule = {
    monday: { arrival: '08:00', departure: '16:30' },
    tuesday: { arrival: '09:15', departure: '17:00' },
    wednesday: { arrival: '', departure: '' },
  };
  assert.equal(contractWeekMinutes(schedule), 16 * 60 + 15);
  assert.equal(formatContractWeekDuration(contractWeekMinutes(schedule)), '16 h 15 (16,25 h)');
  assert.equal(contractWeekMinutes({ monday: { arrival: '', departure: '' } }), 0);
  assert.equal(contractWeekMinutes({ monday: { arrival: '08:00', departure: '' } }), null);
});

test('sélectionne les horaires du contrat selon le jour de la semaine', () => {
  const schedule = {
    monday: { arrival: '08:30', departure: '17:30' },
    friday: { arrival: '09:00', departure: '16:00' },
  };
  assert.deepEqual(contractForDate(schedule, '', '', new Date(2026, 2, 16)), schedule.monday);
  assert.deepEqual(contractForDate(schedule, '', '', new Date(2026, 2, 20)), schedule.friday);
  assert.equal(contractForDate(schedule, '', '', new Date(2026, 2, 17)), null);
  assert.equal(contractForDate({ tuesday: { arrival: '', departure: '' } }, '08:30', '17:30', new Date(2026, 2, 17)), null);
  assert.deepEqual(contractForDate({}, '08:30', '17:30', new Date(2026, 2, 17)), { arrival: '08:30', departure: '17:30' });
  assert.equal(validateContractWeek({ monday: { arrival: '17:00', departure: '08:00' } }).startsWith('Horaires du lundi'), true);
  assert.equal(validateContractWeek({}), '');
});

test('valide les dates et empêche le chevauchement des périodes d’horaires', () => {
  const periods = [
    { id: 'a', effectiveFrom: '2026-01-01', effectiveTo: '2026-03-31' },
    { id: 'b', effectiveFrom: '2026-04-01', effectiveTo: '2026-12-31' },
  ];
  assert.notEqual(validateContractDates('', '', []), '');
  assert.notEqual(validateContractDates('2026-04-01', '2026-03-31', []), '');
  assert.equal(validateContractDates('2026-01-01', '2026-12-31', periods), '');
  assert.notEqual(validateContractDates('2026-02-01', '2026-12-31', periods), '');
  assert.equal(validateContractPeriod({ id: 'c', effectiveFrom: '2026-03-15', effectiveTo: '2026-04-15' }, periods), 'Les périodes d’horaires ne peuvent pas se chevaucher.');
  assert.equal(validateContractPeriod({ id: 'c', effectiveFrom: '2027-01-01', effectiveTo: '' }, periods), '');
  assert.equal(validateContractPeriod({ id: 'a', effectiveFrom: '2026-01-01', effectiveTo: '2026-03-31' }, periods), '');
  assert.notEqual(validateContractPeriod({ effectiveFrom: '2025-12-01', effectiveTo: '2026-02-01' }, [], '2026-01-01', '2026-12-31'), '');
});

test('sélectionne les horaires contractuels applicables à la date demandée', () => {
  const child = {
    contractMode: 'weekly',
    contractStartDate: '2026-01-01',
    contractEndDate: '2026-12-31',
    contractScheduleA: { monday: { arrival: '08:00', departure: '17:00' } },
    contractPeriods: [{
      id: 'changed-hours',
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-03-31',
      contractMode: 'weekly',
      contractSchedules: { A: { monday: { arrival: '09:00', departure: '16:00' } } },
    }],
  };
  assert.deepEqual(contractForChildDate(child, new Date(2026, 1, 2)).hours, { arrival: '08:00', departure: '17:00' });
  assert.deepEqual(contractForChildDate(child, new Date(2026, 2, 2)).hours, { arrival: '09:00', departure: '16:00' });
  assert.deepEqual(contractForChildDate(child, new Date(2026, 3, 6)).hours, { arrival: '08:00', departure: '17:00' });
  assert.equal(contractForChildDate(child, new Date(2027, 0, 4)).hours, null);
});

test('propose absent sans horaires ou un jour férié et conserve les statuts déjà enregistrés', () => {
  const hours = { arrival: '08:30', departure: '17:30' };
  assert.equal(initialAttendanceStatus(undefined, null), 'absent');
  assert.equal(initialAttendanceStatus(undefined, hours), 'present');
  assert.equal(initialAttendanceStatus(undefined, hours, true), 'absent');
  assert.equal(initialAttendanceStatus({ status: 'present' }, null), 'present');
  assert.equal(initialAttendanceStatus({ status: 'present' }, hours, true), 'present');
  assert.equal(initialAttendanceStatus({ status: 'absent' }, hours), 'absent');
  assert.equal(initialAttendanceStatus({}, null), 'present');
});

test('préremplit le motif de jour férié et conserve les motifs déjà enregistrés', () => {
  const hours = { arrival: '08:30', departure: '17:30' };
  assert.equal(initialAbsenceReason(undefined, null), 'not_scheduled');
  assert.equal(initialAbsenceReason(undefined, hours), 'planned');
  assert.equal(initialAbsenceReason(undefined, hours, true), 'public_holiday');
  assert.equal(initialAbsenceReason({ status: 'present' }, hours, true), 'public_holiday');
  assert.equal(initialAbsenceReason({ status: 'absent' }, null), '');
  assert.equal(initialAbsenceReason({ status: 'absent', absenceReason: 'caregiver_leave' }, hours), 'caregiver_leave');
  assert.equal(initialAbsenceReason({ status: 'absent', absenceReason: 'planned' }, hours, true), 'planned');
  assert.equal(absenceReasonLabel(''), 'Motif non renseigné');
  assert.equal(absenceReasonLabel('public_holiday'), 'Jour férié');
  assert.equal(initialAbsenceReason({ status: 'absent', absenceReason: 'caregiver_absence' }, hours, true), 'caregiver_absence');
  assert.equal(absenceReasonLabel('caregiver_absence'), 'Absence assmat');
});

test('alterne les contrats A et B à partir du lundi de référence', () => {
  assert.equal(alternatingWeekForDate(new Date(2026, 2, 16), new Date(2026, 2, 20)), 'A');
  assert.equal(alternatingWeekForDate(new Date(2026, 2, 16), new Date(2026, 2, 23)), 'B');
  assert.equal(alternatingWeekForDate(new Date(2026, 2, 16), new Date(2026, 2, 30)), 'A');
  const child = {
    contractMode: 'alternating',
    referenceWeek: '2026-03-16',
    contractSchedules: {
      A: { monday: { arrival: '08:30', departure: '17:30' } },
      B: { monday: { arrival: '09:00', departure: '16:30' } },
    },
  };
  assert.deepEqual(contractForChildDate(child, new Date(2026, 2, 23)).hours, child.contractSchedules.B.monday);
});

test('relance A/B à partir du dernier lundi forcé sans modifier les horaires ni les pointages', () => {
  const child = {
    contractMode: 'alternating',
    referenceWeek: '2026-03-16',
    contractSchedules: {
      A: { monday: { arrival: '08:00', departure: '17:00' } },
      B: { monday: { arrival: '09:00', departure: '16:00' } },
    },
    contractWeekResets: [
      { id: 'later', date: '2026-04-06', week: 'B' },
      { id: 'first', date: '2026-03-23', week: 'A' },
    ],
  };
  assert.equal(contractForChildDate(child, new Date(2026, 2, 16)).week, 'A');
  assert.equal(contractForChildDate(child, new Date(2026, 2, 23)).week, 'A');
  assert.equal(contractForChildDate(child, new Date(2026, 2, 30)).week, 'B');
  assert.deepEqual(contractForChildDate(child, new Date(2026, 3, 6)).hours, child.contractSchedules.B.monday);
  assert.equal(contractForChildDate(child, new Date(2026, 3, 13)).week, 'A');
  assert.equal(contractForChildDate({ ...child, contractWeekResets: child.contractWeekResets.slice(1) }, new Date(2026, 3, 6)).week, 'A');
  assert.equal(contractForChildDate({ ...child, contractMode: 'weekly' }, new Date(2026, 3, 6)).week, null);
});

test('valide les lundis forcés, les dates du contrat et les doublons', () => {
  const child = {
    contractMode: 'alternating',
    contractStartDate: '2026-03-01',
    contractEndDate: '2026-12-31',
    contractWeekResets: [{ id: 'r', date: '2026-03-23', week: 'A' }],
  };
  assert.equal(validateContractWeekReset({ date: '2026-03-30', week: 'B' }, child), '');
  for (const reset of [
    { date: '2026-03-24', week: 'A' },
    { date: '2026-02-30', week: 'A' },
    { date: '2026-03-30', week: 'C' },
    { date: '2026-03-23', week: 'B' },
    { date: '2027-01-04', week: 'A' },
  ]) assert.notEqual(validateContractWeekReset(reset, child), '');
  assert.notEqual(validateContractWeekReset({ date: '2026-03-30', week: 'A' }, { contractMode: 'weekly' }), '');
});

test('conserve les repères au changement de période et à la nouvelle année', () => {
  const child = {
    contractMode: 'alternating',
    referenceWeek: '2025-12-15',
    contractWeekResets: [{ date: '2025-12-29', week: 'B' }],
    contractPeriods: [{
      effectiveFrom: '2026-01-01',
      contractMode: 'alternating',
      referenceWeek: '2026-01-05',
      contractSchedules: { A: {}, B: {} },
    }],
  };
  assert.equal(contractForChildDate(child, new Date(2026, 0, 5)).week, 'A');
  assert.equal(contractForChildDate(child, new Date(2026, 0, 12)).week, 'B');
});
test('une nouvelle saisie remplace la fiche du même enfant et de la même date', () => {
  const base = { childId: 'enfant-1', date: '2026-03-19', arrival: '08:30', departure: '', note: '' };
  const first = upsertAttendance([], base, () => 'fiche-1');
  const updated = upsertAttendance(first, { ...base, departure: '17:15' }, () => 'fiche-2');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, 'fiche-1');
  assert.equal(updated[0].departure, '17:15');
  assert.equal(upsertAttendance(updated, { ...base, childId: 'enfant-2' }, () => 'fiche-3').length, 2);
  assert.equal(upsertAttendance(updated, { ...base, date: '2026-03-20' }, () => 'fiche-4').length, 2);
});

test('détecte les fiches dupliquées pour un même enfant et une même date', () => {
  assert.equal(hasDuplicateAttendance([
    { childId: 'enfant-1', date: '2026-03-19' },
    { childId: 'enfant-1', date: '2026-03-19' },
  ]), true);
  assert.equal(hasDuplicateAttendance([
    { childId: 'enfant-1', date: '2026-03-19' },
    { childId: 'enfant-2', date: '2026-03-19' },
    { childId: 'enfant-1', date: '2026-03-20' },
  ]), false);
});
