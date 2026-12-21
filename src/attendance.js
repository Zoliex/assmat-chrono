export function duration(arrival, departure) {
  if (!arrival || !departure) return 'À compléter';
  const [hours, minutes] = arrival.split(':').map(Number);
  const [endHours, endMinutes] = departure.split(':').map(Number);
  const total = endHours * 60 + endMinutes - hours * 60 - minutes;
  return total <= 0 ? 'Horaires invalides' : `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')}`;
}

const minutesOfDay = time => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

export function attendanceMinutes(entry) {
  if (entry.status === 'absent') return null;
  const validTime = value => {
    if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return false;
    const [hours, minutes] = value.split(':').map(Number);
    return hours < 24 && minutes < 60;
  };
  if (!validTime(entry.arrival) || !validTime(entry.departure)) return null;
  const minutes = minutesOfDay(entry.departure) - minutesOfDay(entry.arrival);
  return minutes > 0 ? minutes : null;
}

export function contractWeekMinutes(schedule) {
  let total = 0;
  for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']) {
    const hours = schedule?.[day] || {};
    if (!hours.arrival && !hours.departure) continue;
    const minutes = attendanceMinutes(hours);
    if (minutes === null) return null;
    total += minutes;
  }
  return total;
}

export function formatContractWeekDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `${hours} h ${String(remainder).padStart(2, '0')} (${(minutes / 60).toFixed(2).replace('.', ',')} h)`;
}

export const roundedDecimalHours = minutes => Math.round(minutes / 15) / 4;
export const decimalHours = minutes => roundedDecimalHours(minutes).toFixed(2).replace('.', ',');

export function attendanceReportDays(entries, month, childName = '') {
  const [year, monthNumber] = month.split('-').map(Number);
  const count = new Date(year, monthNumber, 0).getDate();
  const byDate = new Map(entries.map(entry => [entry.date, entry]));
  return Array.from({ length: count }, (_, index) => {
    const day = index + 1;
    const entry = byDate.get(`${month}-${String(day).padStart(2, '0')}`);
    if (!entry) return { day, value: '', status: 'empty' };
    if (entry.status === 'absent') {
      const code = new Map([
        ['caregiver_leave', 'CO'],
        ['caregiver_absence', 'ABSO'],
        ['planned', `ABS${childName.trim().normalize('NFC').charAt(0).toLocaleUpperCase('fr-FR')}`],
        ['public_holiday', 'FER'],
      ]).get(entry.absenceReason) || '';
      return { day, value: code, status: entry.absenceReason === 'public_holiday' ? 'holiday' : 'absent' };
    }
    const minutes = attendanceMinutes(entry);
    return minutes === null
      ? { day, value: '', status: 'incomplete' }
      : { day, value: decimalHours(minutes), status: 'present' };
  });
}

export function attendanceMonthSummary(entries) {
  const summary = { days: 0, incomplete: 0, minutes: 0, underEightDays: 0, underEightMinutes: 0, overNineMinutes: 0 };
  for (const entry of entries) {
    if (entry.status === 'absent') continue;
    const minutes = attendanceMinutes(entry);
    if (minutes === null) {
      summary.incomplete++;
      continue;
    }
    summary.days++;
    summary.minutes += minutes;
    if (minutes < 8 * 60) {
      summary.underEightDays++;
      summary.underEightMinutes += minutes;
    }
    summary.overNineMinutes += Math.max(0, minutes - 9 * 60);
  }
  return summary;
}

export function weeklyExcessMonthSummary(entries, childId, month, today = new Date()) {
  const [year, monthNumber] = month.split('-').map(Number);
  const firstDay = new Date(year, monthNumber - 1, 1, 12);
  const sunday = addDays(mondayOf(firstDay), 6);
  const todayKey = dateKey(today);
  const isSelectedMonthCurrent = month === todayKey.slice(0, 7);
  const weeks = [];

  while (sunday.getFullYear() === year && sunday.getMonth() === monthNumber - 1) {
    const start = dateKey(addDays(sunday, -6));
    const end = dateKey(sunday);
    const currentWeek = isSelectedMonthCurrent && start <= todayKey && todayKey <= end;
    if (end >= todayKey && !currentWeek) break;
    const weekEntries = entries.filter(entry => entry.childId === childId && entry.date >= start
      && entry.date <= end && (!currentWeek || entry.date <= todayKey));
    let minutes = 0;
    let incomplete = 0;
    for (const entry of weekEntries) {
      if (entry.status === 'absent') continue;
      const durationMinutes = attendanceMinutes(entry);
      if (durationMinutes === null) {
        incomplete++;
      } else {
        minutes += Math.round(durationMinutes / 15) * 15;
      }
    }
    weeks.push({
      start,
      end,
      minutes,
      excessMinutes: Math.max(0, minutes - 45 * 60),
      incomplete,
      provisional: currentWeek || incomplete > 0,
      records: weekEntries.length,
    });
    sunday.setDate(sunday.getDate() + 7);
  }

  return {
    weeks,
    excessMinutes: weeks.reduce((total, week) => total + week.excessMinutes, 0),
    incomplete: weeks.some(week => week.incomplete > 0),
    provisional: weeks.some(week => week.provisional),
  };
}

const timeOfDay = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const formatMinutes = minutes => {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} min`;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
};

export function contractPresenceDelta(arrival, departure, contractArrival, contractDeparture) {
  if (!contractArrival || !contractDeparture) return '';
  const contractStart = minutesOfDay(contractArrival);
  const contractEnd = minutesOfDay(contractDeparture);
  const periods = [];

  if (arrival) {
    const arrivalMinutes = minutesOfDay(arrival);
    if (arrivalMinutes < contractStart) {
      const periodEnd = departure ? Math.min(minutesOfDay(departure), contractStart) : contractStart;
      if (periodEnd > arrivalMinutes) {
        periods.push(`${arrival}–${timeOfDay(periodEnd)} (${formatMinutes(periodEnd - arrivalMinutes)})`);
      }
    }
  }

  if (departure) {
    const departureMinutes = minutesOfDay(departure);
    const periodStart = arrival ? Math.max(minutesOfDay(arrival), contractEnd) : contractEnd;
    if (departureMinutes > periodStart) {
      periods.push(`${timeOfDay(periodStart)}–${departure} (${formatMinutes(departureMinutes - periodStart)})`);
    }
  }

  return periods.join(' · ');
}

export function isWeekday(date) {
  const day = date.getDay();
  return day !== 0 && day !== 6;
}

const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12);
}

export function isFrenchNationalHoliday(date) {
  const year = date.getFullYear();
  const key = dateKey(date);
  const fixedDates = [
    `${year}-01-01`, `${year}-05-01`, `${year}-05-08`, `${year}-07-14`,
    `${year}-08-15`, `${year}-11-01`, `${year}-11-11`, `${year}-12-25`,
  ];
  if (fixedDates.includes(key)) return true;
  const easter = easterSunday(year);
  return [1, 39, 50].some(days => dateKey(addDays(easter, days)) === key);
}

export function adjacentWeekday(date, direction) {
  const next = new Date(date);
  do {
    next.setDate(next.getDate() + direction);
  } while (!isWeekday(next));
  return next;
}

export function validateAttendance(arrival, departure, note, activities = [], status = 'present', exceptional = false) {
  if (status === 'absent') {
    return '';
  }
  if (arrival && departure && departure <= arrival) {
    return 'Le départ doit être strictement après l’arrivée.';
  }
  if (!exceptional && !arrival && !departure && !note.trim() && activities.length === 0) {
    return 'Saisissez au moins une information.';
  }
  return '';
}

export function validateContractHours(arrival, departure) {
  if (!arrival && !departure) return '';
  if (!arrival || !departure) return 'Renseignez les deux horaires de contrat ou laissez-les vides.';
  if (departure <= arrival) return 'Le départ prévu doit être après l’arrivée prévue.';
  return '';
}

export function validateContractWeek(schedule) {
  for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday']) {
    const hours = schedule[day] || { arrival: '', departure: '' };
    const error = validateContractHours(hours.arrival, hours.departure);
    if (error) return `Horaires du ${day === 'monday' ? 'lundi' : day === 'tuesday' ? 'mardi' : day === 'wednesday' ? 'mercredi' : day === 'thursday' ? 'jeudi' : 'vendredi'} : ${error}`;
  }
  return '';
}

export function validateContractDates(start, end, periods = []) {
  if (!start) return 'Renseignez la date de début du contrat.';
  if (end && end < start) return 'La date de fin du contrat doit être le même jour ou après son début.';
  if (periods.some(period => period.effectiveFrom < start || (end && (!period.effectiveTo || period.effectiveTo > end)))) {
    return 'Les dates du contrat doivent inclure toutes les périodes d’horaires enregistrées.';
  }
  return '';
}

export function validateContractPeriod(period, periods, contractStart = '', contractEnd = '') {
  if (!period.effectiveFrom) return 'Renseignez la date de début de la période d’horaires.';
  if (period.effectiveTo && period.effectiveTo < period.effectiveFrom) {
    return 'La date de fin de la période doit être le même jour ou après son début.';
  }
  if (contractStart && period.effectiveFrom < contractStart) {
    return 'La période d’horaires ne peut pas commencer avant le contrat.';
  }
  if (contractEnd && (!period.effectiveTo || period.effectiveTo > contractEnd)) {
    return 'La période d’horaires doit se terminer au plus tard à la fin du contrat.';
  }
  const overlaps = periods.some(existing => {
    if (existing.id === period.id) return false;
    const beforeExistingEnd = !existing.effectiveTo || period.effectiveFrom <= existing.effectiveTo;
    const afterExistingStart = !period.effectiveTo || period.effectiveTo >= existing.effectiveFrom;
    return beforeExistingEnd && afterExistingStart;
  });
  return overlaps ? 'Les périodes d’horaires ne peuvent pas se chevaucher.' : '';
}

export function mondayOf(date) {
  const monday = new Date(date);
  const day = monday.getDay();
  monday.setDate(monday.getDate() - (day === 0 ? 6 : day - 1));
  monday.setHours(12, 0, 0, 0);
  return monday;
}

export function alternatingWeekForDate(referenceDate, date) {
  const millisecondsPerWeek = 7 * 24 * 60 * 60 * 1000;
  const referenceMonday = mondayOf(referenceDate);
  const currentMonday = mondayOf(date);
  const weekDifference = Math.round((currentMonday - referenceMonday) / millisecondsPerWeek);
  return Math.abs(weekDifference % 2) === 0 ? 'A' : 'B';
}

export function validateContractWeekReset(reset, child) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reset.date || '')) return 'Choisissez un lundi de reprise.';
  const date = new Date(`${reset.date}T12:00:00`);
  if (Number.isNaN(date.getTime()) || dateKey(date) !== reset.date || date.getDay() !== 1) {
    return 'Le repère doit être placé sur un lundi.';
  }
  if (!['A', 'B'].includes(reset.week)) return 'Choisissez la semaine A ou B.';
  if ((child.contractStartDate && reset.date < child.contractStartDate)
    || (child.contractEndDate && reset.date > child.contractEndDate)) {
    return 'Le lundi de reprise doit être compris dans les dates du contrat.';
  }
  if (contractForChildDate(child, date).week === null) return 'Ce lundi doit appartenir à un contrat en alternance A/B.';
  if ((child.contractWeekResets || []).some(item => item.id !== reset.id && item.date === reset.date)) {
    return 'Un repère existe déjà pour ce lundi. Supprimez-le avant de le remplacer.';
  }
  return '';
}

export function contractForDate(schedule, legacyArrival = '', legacyDeparture = '', date = new Date()) {
  const keys = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const day = schedule?.[keys[date.getDay()]];
  if (day) return day.arrival && day.departure ? day : null;
  return isWeekday(date) && legacyArrival && legacyDeparture
    ? { arrival: legacyArrival, departure: legacyDeparture }
    : null;
}

export function contractForChildDate(child, date) {
  const dateValue = dateKey(date);
  if ((child.contractStartDate && dateValue < child.contractStartDate)
    || (child.contractEndDate && dateValue > child.contractEndDate)) {
    return { week: null, hours: null, period: null };
  }
  const period = (child.contractPeriods || []).find(item => item.effectiveFrom <= dateValue
    && (!item.effectiveTo || dateValue <= item.effectiveTo)) || null;
  const schedule = period || child;
  const alternating = schedule.contractMode === 'alternating';
  let week = alternating && schedule.referenceWeek
    ? alternatingWeekForDate(new Date(`${schedule.referenceWeek}T12:00:00`), date)
    : 'A';
  if (alternating) {
    const reset = (child.contractWeekResets || [])
      .filter(item => item.date <= dateKey(mondayOf(date)))
      .reduce((latest, item) => !latest || item.date > latest.date ? item : latest, null);
    if (reset) {
      const sameParity = alternatingWeekForDate(new Date(`${reset.date}T12:00:00`), date) === 'A';
      week = sameParity ? reset.week : reset.week === 'A' ? 'B' : 'A';
    }
  }
  const schedules = schedule.contractSchedules || child.contractSchedules;
  const hoursByDay = alternating
    ? schedules?.[week] || {}
    : schedule.contractScheduleA || schedule.contractSchedule || schedules?.A || {};
  return {
    week: alternating ? week : null,
    hours: contractForDate(hoursByDay, schedule.contractArrival || child.contractArrival, schedule.contractDeparture || child.contractDeparture, date),
    period,
  };
}

export function initialAttendanceStatus(entry, scheduledHours, publicHoliday = false) {
  return entry ? (entry.status === 'absent' ? 'absent' : 'present') : (publicHoliday || !scheduledHours ? 'absent' : 'present');
}

export const absenceReasons = [
  ['not_scheduled', 'Jour non prévu au contrat'],
  ['planned', 'Absence prévue (malade, gardé par les parents)'],
  ['caregiver_leave', 'Congés assmat'],
  ['caregiver_absence', 'Absence assmat'],
  ['public_holiday', 'Jour férié'],
];

export function initialAbsenceReason(entry, scheduledHours, publicHoliday = false) {
  if (entry?.status === 'absent') return entry.absenceReason || '';
  if (publicHoliday) return 'public_holiday';
  return scheduledHours ? 'planned' : 'not_scheduled';
}

export function absenceReasonLabel(reason) {
  if (!reason) return 'Motif non renseigné';
  return absenceReasons.find(([value]) => value === reason)?.[1] || 'Motif inconnu';
}

export function hasDuplicateAttendance(entries) {
  const keys = new Set();
  return entries.some(({ childId, date }) => {
    const key = `${childId}\u0000${date}`;
    if (keys.has(key)) return true;
    keys.add(key);
    return false;
  });
}

export function upsertAttendance(entries, values, createId = () => crypto.randomUUID()) {
  const existing = entries.find(item => item.childId === values.childId && item.date === values.date);
  return existing
    ? entries.map(item => item.id === existing.id ? { ...item, ...values } : item)
    : [...entries, { id: createId(), ...values }];
}
