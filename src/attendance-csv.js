import { absenceReasonLabel, attendanceMinutes, contractForChildDate, contractPresenceDelta, decimalHours } from './attendance.js';
import { allocationFields, extraHoursForEntry, extraHoursMonthSummary } from './extra-hours.js';

const hours = minutes => minutes === null ? '' : decimalHours(minutes);
const reportWarning = 'Reporter HN, HC et HS séparément ; durée et présence totales : contrôle uniquement, ne pas ajouter ; pas un calcul de paie';
const allocationValues = report => [
  hours(report.minutes),
  ...allocationFields.map(([key]) => hours(report[key])),
  hours(report.remainingMinutes),
  report.status,
];

export function attendanceExportRows(entries, child, month, today = new Date()) {
  const rows = entries.filter(item => item.childId === child.id && item.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
  const summary = extraHoursMonthSummary(entries, child, month, today);
  const header = [
    'Enfant', 'Date', 'Statut', 'Non prévu au contrat', 'Arrivée', 'Départ', 'Présence hors contrat',
    'Activités', 'Commentaire', 'Motif d’absence', 'Durée décimale (h)', 'Au-delà de 9 h (h)',
    'Hors plage arrondi (h)', 'HC déclarées (h)', 'HS déclarées (h)', 'Récup à récupérer (h)',
    'À répartir (h)', 'État répartition', 'Type de ligne', 'Début semaine', 'Fin semaine',
    'Présence semaine (h)', 'Au-delà de 45 h observé (h)', 'Avertissement',
    'Excédent déclaré HC (h)', 'Motif de la dérogation HC', 'Heures normales (h)',
  ];
  const dailyRows = rows.map(item => {
    const contract = contractForChildDate(child, new Date(`${item.date}T12:00:00`)).hours;
    const delta = item.status !== 'absent' && contract
      ? contractPresenceDelta(item.arrival, item.departure, contract.arrival, contract.departure) : '';
    const minutes = attendanceMinutes(item);
    const report = extraHoursForEntry(child, item);
    return [
      child.name, item.date, item.status === 'absent' ? 'Absent' : 'Présent', item.exceptional ? 'Oui' : 'Non',
      item.arrival, item.departure, delta ? `Hors contrat : ${delta}` : '', (item.activities || []).join(', '),
      item.note, item.status === 'absent' ? absenceReasonLabel(item.absenceReason) : '',
      hours(minutes), minutes === null ? '' : decimalHours(Math.max(0, minutes - 540)),
      ...allocationValues(report), 'Journée', '', '', '', '', [
        reportWarning,
        report.remainingMinutes ? 'HN provisoires : hors-plage non réparti inclus dans les HN' : '',
        report.normalMinutes === null && item.status !== 'absent' ? 'HN non calculables : compléter ou revalider la répartition' : '',
        report.overrunMinutes ? 'Excédent déclaré HC non déduit des HN, sans ajout de présence' : '',
      ].filter(Boolean).join(' ; '),
      hours(report.overrunMinutes), report.overrunReason, hours(report.normalMinutes),
    ];
  });
  const weeklyRows = summary.weeks.map(week => [
    child.name, week.end, 'Récapitulatif semaine', '', '', '', '', '', '', '', '', '',
    ...allocationValues({ ...week, status: week.provisional ? 'Provisoire / à vérifier' : 'Déclarations à vérifier' }),
    'Semaine (mois du dimanche)', week.start, week.end, hours(week.attendanceMinutes), hours(week.excessMinutes),
    [
      'Ne pas additionner ces lignes aux journées',
      reportWarning,
      week.absence ? 'Absence/congé/férié : semaine à vérifier, aucune heure assimilée' : '',
      week.unknown ? `${week.unknown} journée(s) non calculable(s)` : '',
      week.stale ? `${week.stale} répartition(s) à revalider (exclues des déclarations)` : '',
      week.remainingMinutes ? 'Répartition incomplète : hors-plage non réparti inclus dans les HN provisoires' : '',
      week.normalMinutes === null ? 'HN non calculables : compléter ou revalider les journées concernées' : '',
      week.overrunMinutes ? 'Excédent déclaré HC non déduit des HN, sans ajout de présence' : '',
    ].filter(Boolean).join(' ; '),
    hours(week.overrunMinutes), '', hours(week.normalMinutes),
  ]);
  return [header, ...dailyRows, ...weeklyRows];
}

export function attendanceCsv(entries, child, month, today = new Date()) {
  const quote = value => {
    let text = String(value ?? '');
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  return '\ufeff' + attendanceExportRows(entries, child, month, today)
    .map(row => row.map(quote).join(';')).join('\r\n');
}
