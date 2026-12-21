import { attendanceMinutes, contractForChildDate, contractWeekMinutes, weeklyExcessMonthSummary } from './attendance.js';

export const allocationFields = [
  ['complementaryMinutes', 'HC déclarées'],
  ['supplementaryMinutes', 'HS déclarées'],
  ['recoveryMinutes', 'Récup à récupérer'],
];

export function allocationShapeError(allocation) {
  if (allocation === null || allocation === undefined) return '';
  if (typeof allocation !== 'object' || Array.isArray(allocation)
    || typeof allocation.basis !== 'string' || !allocation.basis || allocation.basis.length > 2000
    || (allocation.overrunReason !== undefined
      && (typeof allocation.overrunReason !== 'string' || allocation.overrunReason.length > 500))
    || allocationFields.some(([key]) => !Number.isInteger(allocation[key])
      || allocation[key] < 0 || allocation[key] > 1440 || allocation[key] % 15 !== 0)
    || allocationFields.reduce((total, [key]) => total + allocation[key], 0) > 1440) {
    return 'La répartition doit contenir trois durées positives ou nulles par quarts d’heure, sa référence de validation et un motif facultatif de 500 caractères maximum.';
  }
  return '';
}

function extraHoursContext(child, entry) {
  if (entry.status === 'absent') return { minutes: 0, rawMinutes: 0, basis: null };
  const minutes = attendanceMinutes(entry);
  if (minutes === null || !child
    || (child.contractStartDate && entry.date < child.contractStartDate)
    || (child.contractEndDate && entry.date > child.contractEndDate)) {
    return { minutes: null, rawMinutes: null, basis: null };
  }
  const date = new Date(`${entry.date}T12:00:00`);
  const contract = contractForChildDate(child, date);
  const schedule = contract.period || child;
  const schedules = schedule.contractSchedules || child.contractSchedules;
  const weekSchedule = schedule.contractMode === 'alternating'
    ? schedules?.[contract.week]
    : schedule.contractScheduleA || schedule.contractSchedule || schedules?.A;
  const legacyArrival = schedule.contractArrival || child.contractArrival;
  const legacyDeparture = schedule.contractDeparture || child.contractDeparture;
  if ((!weekSchedule && attendanceMinutes({ arrival: legacyArrival, departure: legacyDeparture }) === null)
    || (weekSchedule && contractWeekMinutes(weekSchedule) === null)
    || (contract.hours && attendanceMinutes(contract.hours) === null)) {
    return { minutes: null, rawMinutes: null, basis: null };
  }
  const toMinutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const overlap = contract.hours
    ? Math.max(0, Math.min(toMinutes(entry.departure), toMinutes(contract.hours.departure))
      - Math.max(toMinutes(entry.arrival), toMinutes(contract.hours.arrival)))
    : 0;
  return {
    minutes: Math.round((minutes - overlap) / 15) * 15,
    rawMinutes: minutes - overlap,
    basis: JSON.stringify([1, child.id, entry.date, entry.arrival, entry.departure,
      contract.hours?.arrival || '', contract.hours?.departure || '']),
  };
}

export function validateExtraHoursAllocation(allocation, child, entry) {
  const error = allocationShapeError(allocation);
  if (error || !allocation) return error;
  const context = extraHoursContext(child, entry);
  if (context.minutes === null || !context.basis || allocation.basis !== context.basis) {
    return 'Horaires ou contrat modifiés : la répartition doit être revalidée.';
  }
  const total = allocationFields.reduce((sum, [key]) => sum + allocation[key], 0);
  if (total <= context.minutes) return '';
  if (!child.allowComplementaryOverrun) return 'Le total HC + HS + récup dépasse la durée hors contrat détectée. Une dérogation HC peut être autorisée dans la fiche enfant.';
  if (context.rawMinutes <= 0) return 'Une dérogation HC nécessite une présence réelle hors horaires contractuels.';
  if (allocation.supplementaryMinutes + allocation.recoveryMinutes > context.minutes) {
    return 'Seules les HC peuvent dépasser : le total HS + récup doit rester limité au hors-plage détecté.';
  }
  return allocation.overrunReason?.trim() ? '' : 'Renseignez le motif de la dérogation HC (ex. heure entamée selon accord du contrat).';
}

export function createExtraHoursAllocation(child, entry, amounts) {
  return { ...amounts, basis: extraHoursContext(child, entry).basis };
}

export function extraHoursForEntry(child, entry) {
  const context = extraHoursContext(child, entry);
  const allocation = entry.extraHoursAllocation;
  const stale = Boolean(allocation && validateExtraHoursAllocation(allocation, child, entry));
  const values = Object.fromEntries(allocationFields.map(([key]) => [key, !stale && allocation ? allocation[key] : 0]));
  const allocated = Object.values(values).reduce((sum, value) => sum + value, 0);
  const overrunMinutes = context.minutes === null ? 0 : Math.max(0, allocated - context.minutes);
  const presenceMinutes = attendanceMinutes(entry);
  return {
    ...context,
    ...values,
    stale,
    // L'excédent déclaré HC ne correspond pas à de la présence à retirer des HN.
    normalMinutes: stale || context.minutes === null || presenceMinutes === null
      ? null : Math.round(presenceMinutes / 15) * 15 - allocated + overrunMinutes,
    remainingMinutes: context.minutes === null ? null : Math.max(0, context.minutes - allocated),
    overrunMinutes,
    overrunReason: allocation?.overrunReason || '',
    status: stale ? 'À revalider' : context.minutes === null ? 'Non calculable : horaires ou contrat à compléter'
      : overrunMinutes > 0 ? 'Dérogation HC déclarée — à vérifier'
        : context.minutes > allocated ? 'À répartir' : allocation ? 'Déclaré — à vérifier' : 'Sans dépassement',
  };
}

export function extraHoursMonthSummary(entries, child, month, today = new Date()) {
  const weekly = weeklyExcessMonthSummary(entries, child.id, month, today);
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const totals = () => ({
    minutes: 0, complementaryMinutes: 0, supplementaryMinutes: 0, recoveryMinutes: 0,
    normalMinutes: 0, remainingMinutes: 0, overrunMinutes: 0, stale: 0, unknown: 0,
  });
  const weeks = weekly.weeks.map(week => {
    const result = { ...week, ...totals(), attendanceMinutes: week.minutes, absence: false };
    for (const entry of entries.filter(item => item.childId === child.id
      && item.date >= week.start && item.date <= week.end && item.date <= todayKey)) {
      if (entry.status === 'absent') {
        result.absence = true;
        if (entry.extraHoursAllocation) result.stale++;
        continue;
      }
      const report = extraHoursForEntry(child, entry);
      if (report.minutes === null) result.unknown++;
      if (report.stale) result.stale++;
      result.normalMinutes = result.normalMinutes === null || report.normalMinutes === null
        ? null : result.normalMinutes + report.normalMinutes;
      for (const key of ['minutes', 'remainingMinutes', 'overrunMinutes', ...allocationFields.map(([field]) => field)]) {
        result[key] += report[key] ?? 0;
      }
    }
    result.provisional ||= result.absence || result.stale > 0 || result.unknown > 0 || result.remainingMinutes > 0;
    return result;
  });
  const total = totals();
  for (const week of weeks) {
    for (const key of Object.keys(total)) {
      total[key] = total[key] === null || week[key] === null ? null : total[key] + week[key];
    }
  }
  return { weeks, ...total, provisional: weeks.some(week => week.provisional), absence: weeks.some(week => week.absence) };
}
