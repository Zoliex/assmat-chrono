import { absenceReasonLabel, absenceReasons, adjacentWeekday, attendanceMinutes, attendanceMonthSummary, attendanceReportDays, contractForChildDate, contractPresenceDelta, contractWeekMinutes, decimalHours, duration, formatContractWeekDuration, hasDuplicateAttendance, initialAbsenceReason, initialAttendanceStatus, isFrenchNationalHoliday, isWeekday, mondayOf, upsertAttendance, validateAttendance, validateContractDates, validateContractPeriod, validateContractWeek, validateContractWeekReset, weeklyExcessMonthSummary } from './attendance.js';
import { createDirectusClient } from './directus.js';
import { allocationFields, createExtraHoursAllocation, extraHoursForEntry, extraHoursMonthSummary, validateExtraHoursAllocation } from './extra-hours.js';
import { attendanceCsv } from './attendance-csv.js';

const KEY = 'assmat-chrono-v1';
const app = document.querySelector('#app');
const remote = import.meta.env.MODE !== 'dev';
const proxyAuth = remote && import.meta.env.VITE_DIRECTUS_PROXY_AUTH === 'true';
let directus;
let configurationError = '';
if (remote) {
  try {
    if (import.meta.env.MODE === 'production' && window.location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
      throw new Error('Le frontend de production doit être servi en HTTPS.');
    }
    directus = createDirectusClient(import.meta.env.VITE_DIRECTUS_URL, import.meta.env.MODE);
  } catch (error) {
    configurationError = error.message;
  }
}
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const pad = value => String(value).padStart(2, '0');
const localDate = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const today = () => localDate(new Date());
const dateObject = value => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};
const previousWeekdayDate = date => {
  const candidate = new Date(date);
  while (!isWeekday(candidate)) candidate.setDate(candidate.getDate() - 1);
  return candidate;
};
const dateLabel = value => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(dateObject(value));
const shortDate = value => new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long',
}).format(dateObject(value));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#${name}"></use></svg>`;
const emptyState = () => ({ children: [], entries: [] });
const activityChoices = ['Activités manuelles', 'RPE', 'Éveil musical'];
const allocationSummaryMarkup = report => `
  <span>HN (heures normales) : ${report.normalMinutes === null ? 'à compléter ou revalider' : `${decimalHours(report.normalMinutes)} h`}</span>
  <span>Hors plage arrondi : ${report.minutes === null ? 'non calculable' : `${decimalHours(report.minutes)} h`}</span>
  ${allocationFields.map(([key, label]) => `<span>${label} : ${decimalHours(report[key])} h</span>`).join('')}
  ${report.overrunMinutes ? `<span>Excédent déclaré HC : ${decimalHours(report.overrunMinutes)} h (sans ajout de présence)</span>` : ''}
  ${report.overrunReason ? `<span>Motif enregistré : ${escape(report.overrunReason)}</span>` : ''}
  <span>À répartir : ${report.remainingMinutes === null ? 'non calculable' : `${decimalHours(report.remainingMinutes)} h`} — ${escape(report.status)}</span>`;
const contractDays = [
  ['monday', 'Lundi'],
  ['tuesday', 'Mardi'],
  ['wednesday', 'Mercredi'],
  ['thursday', 'Jeudi'],
  ['friday', 'Vendredi'],
];
const readWeekForm = (form, week) => Object.fromEntries(contractDays.map(([day]) => [
  day,
  {
    arrival: form.elements[`${week}-${day}NotScheduled`].checked ? '' : form.elements[`${week}-${day}Arrival`].value,
    departure: form.elements[`${week}-${day}NotScheduled`].checked ? '' : form.elements[`${week}-${day}Departure`].value,
  },
]));
const legacyContractSchedule = child => {
  if (child.contractSchedules?.A) return child.contractSchedules.A;
  if (child.contractScheduleA) return child.contractScheduleA;
  if (child.contractSchedule) return child.contractSchedule;
  if (child.contractArrival && child.contractDeparture) {
    return Object.fromEntries(contractDays.map(([day]) => [
      day,
      { arrival: child.contractArrival, departure: child.contractDeparture },
    ]));
  }
  return {};
};
const contractSummary = child => contractDays
  .map(([day, label]) => {
    const hours = legacyContractSchedule(child)[day];
    return hours?.arrival && hours?.departure ? `${label} ${hours.arrival}–${hours.departure}` : '';
  })
  .filter(Boolean);
const contractSummaryMarkup = (child, fallback) => {
  const lines = contractSummary(child);
  const schedules = child.contractMode === 'alternating'
    ? [['A', legacyContractSchedule(child)], ['B', child.contractSchedules?.B || {}]]
    : [['', legacyContractSchedule(child)]];
  const hasHours = schedules.some(([, schedule]) => contractDays.some(([day]) => (
    schedule[day]?.arrival || schedule[day]?.departure
  )));
  if (!hasHours) return escape(fallback);
  const totals = schedules.map(([week, schedule]) => {
    const minutes = contractWeekMinutes(schedule);
    const label = week ? `Total semaine ${week}` : 'Total hebdomadaire';
    const value = minutes === null ? 'Horaires incomplets ou invalides' : formatContractWeekDuration(minutes);
    return `<span class="contract-week-total">${label} : ${value}</span>`;
  });
  return `${lines.map(escape).join('<br>')}${lines.length ? '<br>' : ''}${totals.join('<br>')}`;
};
const contractDateFields = (child, prefix) => `
  <div class="contract-date-fields">
    <label class="compact-time" for="${escape(prefix)}-start">Début du contrat<input id="${escape(prefix)}-start" name="contractStartDate" type="date" required value="${escape(child.contractStartDate || '')}"></label>
    <label class="compact-time" for="${escape(prefix)}-end">Fin du contrat (facultative)<input id="${escape(prefix)}-end" name="contractEndDate" type="date" value="${escape(child.contractEndDate || '')}"></label>
  </div>
  <label class="activity-choice"><input name="allowComplementaryOverrun" type="checkbox" ${child.allowComplementaryOverrun ? 'checked' : ''}><span>Autoriser une dérogation HC avec motif (ex. heure entamée selon accord du contrat)</span></label>
  <p class="hint">Option désactivée par défaut. Autorise uniquement des HC déclarées supérieures au hors-plage détecté, sans arrondi automatique et sans modifier la présence ni le seuil de 45 h. Les HS et la récup restent limitées au hors-plage.</p>`;
const contractFields = (schedule, week, isNew) => contractDays.map(([day, label]) => {
  const notScheduled = !isNew && !schedule[day]?.arrival && !schedule[day]?.departure;
  return `
    <div class="contract-day">
      <strong>${label}</strong>
      <label class="contract-off"><input name="${week}-${day}NotScheduled" type="checkbox" aria-label="Non accueilli le ${label.toLowerCase()}, semaine ${week}" ${notScheduled ? 'checked' : ''}><span>Non accueilli ce jour</span></label>
      <div class="times">
        <label class="compact-time">Arrivée<input name="${week}-${day}Arrival" type="time" value="${escape(schedule[day]?.arrival || '')}" ${notScheduled ? 'disabled' : ''}></label>
        <label class="compact-time">Départ<input name="${week}-${day}Departure" type="time" value="${escape(schedule[day]?.departure || '')}" ${notScheduled ? 'disabled' : ''}></label>
      </div>
      <p class="hint contract-clear-hint" hidden>Les horaires de ce jour seront supprimés à l’enregistrement.</p>
    </div>`;
}).join('');
const contractConfigFields = (child, isNew = false) => {
  const alternating = child.contractMode === 'alternating';
  const weekA = legacyContractSchedule(child);
  const weekB = child.contractSchedules?.B || {};
  return `
    <fieldset class="contract-mode-fieldset">
      <legend class="field-label">Organisation des semaines</legend>
      <div class="status-choices">
        <label class="status-choice"><input name="contractMode" type="radio" value="weekly" ${alternating ? '' : 'checked'}><span>Une semaine type</span></label>
        <label class="status-choice"><input name="contractMode" type="radio" value="alternating" ${alternating ? 'checked' : ''}><span>Alternance A / B</span></label>
      </div>
    </fieldset>
    <div class="reference-week" ${alternating ? '' : 'hidden'}>
      <label class="field-label" for="referenceWeek-${escape(child.id || 'new')}">Semaine de référence A</label>
      <input id="referenceWeek-${escape(child.id || 'new')}" name="referenceWeek" type="date" value="${escape(child.referenceWeek || localDate(mondayOf(new Date())))}">
      <p class="hint">Choisissez un lundi appartenant à une semaine A.</p>
    </div>
    <h3 class="contract-week-title">Semaine A</h3>
    <div class="contract-week">${contractFields(weekA, 'A', isNew)}</div>
    <div class="week-b-fields" ${alternating ? '' : 'hidden'}>
      <h3 class="contract-week-title">Semaine B</h3>
      <div class="contract-week">${contractFields(weekB, 'B', isNew)}</div>
    </div>`;
};
const readContractForm = form => ({
  contractMode: form.elements.contractMode.value,
  referenceWeek: form.elements.contractMode.value === 'alternating' ? form.elements.referenceWeek.value : '',
  contractSchedules: {
    A: readWeekForm(form, 'A'),
    B: form.elements.contractMode.value === 'alternating' ? readWeekForm(form, 'B') : {},
  },
});
const readContractDates = form => ({
  contractStartDate: form.elements.contractStartDate.value,
  contractEndDate: form.elements.contractEndDate.value,
  allowComplementaryOverrun: form.elements.allowComplementaryOverrun.checked,
});
const contractPeriodForm = (child, period) => {
  const isNew = !period;
  const schedule = period || child;
  const periodId = period?.id || 'new';
  return `
    <form class="contract-period-form" ${isNew
      ? `data-add-contract-period="${escape(child.id)}"`
      : `data-edit-contract-period="${escape(period.id)}" data-child-id="${escape(child.id)}"`}>
      <h3>${isNew ? 'Ajouter une période d’horaires' : 'Modifier cette période'}</h3>
      <div class="contract-date-fields">
        <label class="compact-time">Début de la période<input name="effectiveFrom" type="date" required value="${escape(period?.effectiveFrom || '')}"></label>
        <label class="compact-time">Fin de la période (facultative)<input name="effectiveTo" type="date" value="${escape(period?.effectiveTo || '')}"></label>
      </div>
      <p class="hint">Les dates de fin sont inclusives. Sans date de fin, cette période reste valable jusqu’à nouvel ordre.</p>
      ${contractConfigFields({ ...schedule, id: periodId }, false)}
      <label class="field-label">Note facultative<input name="note" maxlength="500" value="${escape(period?.note || '')}" placeholder="Ex. horaires modifiés à la demande des parents"></label>
      <p class="form-message" role="alert"></p>
      <button class="secondary">${isNew ? 'Ajouter cette période' : 'Enregistrer la période'}</button>
      ${period ? `<button class="danger small" type="button" data-remove-contract-period="${escape(period.id)}">Supprimer cette période</button>` : ''}
    </form>`;
};
const validateContractForm = (config, form) => {
  if (config.contractMode === 'alternating') {
    if (!config.referenceWeek || dateObject(config.referenceWeek).getDay() !== 1) {
      return 'Choisissez un lundi comme semaine de référence A.';
    }
  }
  for (const week of config.contractMode === 'alternating' ? ['A', 'B'] : ['A']) {
    for (const [day, label] of contractDays) {
      const hours = config.contractSchedules[week][day];
      if (!form.elements[`${week}-${day}NotScheduled`].checked && !hours.arrival && !hours.departure) {
        return `Semaine ${week}, ${label.toLowerCase()} : renseignez les horaires ou cochez « Non accueilli ce jour ».`;
      }
    }
  }
  const errorA = validateContractWeek(config.contractSchedules.A);
  if (errorA) return `Semaine A : ${errorA}`;
  if (config.contractMode === 'alternating') {
    const errorB = validateContractWeek(config.contractSchedules.B);
    if (errorB) return `Semaine B : ${errorB}`;
  }
  return '';
};

let state = emptyState();
let storageError = '';
if (!remote) {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (!parsed || !Array.isArray(parsed.children) || !Array.isArray(parsed.entries)) {
        throw new Error('Données locales invalides');
      }
      if (hasDuplicateAttendance(parsed.entries)) {
        storageError = 'Plusieurs fiches de présence existent pour un même enfant et une même date. Corrigez les doublons avant de continuer.';
      } else {
        state = {
          ...parsed,
          children: parsed.children.map(child => ({
            ...child,
            contractPeriods: child.contractPeriods || [],
            contractWeekResets: child.contractWeekResets || [],
          })),
        };
      }
    }
  } catch (error) {
    console.error('Impossible de lire les données locales.', error);
    storageError = 'Impossible de lire les données de ce navigateur. Aucune modification ne sera enregistrée ; ne les effacez pas.';
  }
}

let selectedDate = localDate(previousWeekdayDate(new Date()));
let selectedChild = state.children[0]?.id || '';
let view = state.children.length ? 'pointage' : 'enfants';
let message = '';
let messageError = false;
let saving = false;

async function save(next, operation) {
  if (storageError || saving) return false;
  saving = true;
  const buttons = [...document.querySelectorAll('button')].map(button => [button, button.disabled]);
  buttons.forEach(([button]) => { button.disabled = true; });
  try {
    if (remote) await operation();
    else localStorage.setItem(KEY, JSON.stringify(next));
    state = next;
    return true;
  } catch (error) {
    console.error('Impossible de sauvegarder les données.', error);
    message = remote ? error.message : 'Impossible de sauvegarder. Vérifiez le stockage de votre navigateur et réessayez.';
    messageError = true;
    return false;
  } finally {
    saving = false;
    buttons.forEach(([button, disabled]) => { button.disabled = disabled; });
  }
}

function renderLogin(error = '') {
  app.innerHTML = `<header class="topbar"><div class="topbar-inner"><div><p class="brand">Assmat Chrono</p><p class="brand-subtitle">Connexion privée</p></div></div></header>
    <main><div class="card"><h1>Connexion à votre espace</h1>
      ${error ? `<p class="alert" role="alert">${escape(error)}</p>` : ''}
      ${configurationError ? '' : `<form id="login-form">
        <label class="field-label" for="email">Adresse e-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
        <label class="field-label" for="password">Mot de passe</label><input id="password" name="password" type="password" autocomplete="current-password" required>
        <p id="login-message" class="form-message" role="alert"></p>
        <button class="primary" type="submit">Se connecter</button>
      </form>`}
    </div></main>`;
  document.querySelector('#login-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    form.elements.password.value = '';
    const button = form.querySelector('button');
    button.disabled = true;
    document.querySelector('#login-message').textContent = 'Connexion et chargement…';
    try {
      await directus.login(email, password);
      state = await directus.load();
      selectedChild = state.children[0]?.id || '';
      view = state.children.length ? 'pointage' : 'enfants';
      notice('');
      render();
    } catch (loginError) {
      console.error('Connexion ou chargement Directus impossible.', loginError);
      document.querySelector('#login-message').textContent = loginError.message;
      button.disabled = false;
    }
  });
}

function notice(text, isError = false) {
  message = text;
  messageError = isError;
}

function render() {
  if (!state.children.some(child => child.id === selectedChild)) {
    selectedChild = state.children[0]?.id || '';
  }
  const child = state.children.find(item => item.id === selectedChild);
  const entry = state.entries.find(item => item.childId === selectedChild && item.date === selectedDate);
  const month = selectedDate.slice(0, 7);
  const rows = state.entries.filter(item => item.childId === selectedChild && item.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
  const monthlySummary = attendanceMonthSummary(rows);
  const reportDays = attendanceReportDays(rows, month, child?.name);
  const weeklySummary = weeklyExcessMonthSummary(state.entries, selectedChild, month);
  const extraSummary = child ? extraHoursMonthSummary(state.entries, child, month) : null;
  const entryExtra = child && entry ? extraHoursForEntry(child, entry) : null;
  const options = state.children.map(item => `<option value="${escape(item.id)}" ${item.id === selectedChild ? 'selected' : ''}>${escape(item.name)}</option>`).join('');
  const disabled = storageError ? 'disabled' : '';
  const selectedIsToday = selectedDate === today();
  const selectedIsPublicHoliday = isFrenchNationalHoliday(dateObject(selectedDate));
  const selectedContract = child ? contractForChildDate(child, dateObject(selectedDate)) : null;
  const isAbsent = initialAttendanceStatus(entry, selectedContract?.hours, selectedIsPublicHoliday) === 'absent';
  const absenceReason = initialAbsenceReason(entry, selectedContract?.hours, selectedIsPublicHoliday);
  const selectedDelta = entry?.status !== 'absent' && selectedContract?.hours
    ? contractPresenceDelta(entry?.arrival, entry?.departure, selectedContract.hours.arrival, selectedContract.hours.departure)
    : '';
  const legacyAbsence = entry?.status === 'absent' && !entry.absenceReason;
  const availableReasons = absenceReasons.filter(([value]) => value !== 'not_scheduled' || !selectedContract?.hours || entry?.absenceReason === value);
  const unknownReason = absenceReason && !absenceReasons.some(([value]) => value === absenceReason);

  app.innerHTML = `
    <svg aria-hidden="true" class="icons" xmlns="http://www.w3.org/2000/svg">
      <symbol id="clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></symbol>
      <symbol id="calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M7 3v4M17 3v4M3 10h18"></path></symbol>
      <symbol id="history" viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"></rect><path d="M8 7h8M8 11h2M14 11h2M8 15h2M14 15h2"></path></symbol>
      <symbol id="child" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M9 10h.01M15 10h.01M9 15c1.7 1.5 4.3 1.5 6 0M12 3c-1.5 1-1.5 2.5 0 3"></path></symbol>
      <symbol id="left" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"></path></symbol>
      <symbol id="right" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"></path></symbol>
      <symbol id="download" viewBox="0 0 24 24"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"></path></symbol>
      <symbol id="save" viewBox="0 0 24 24"><path d="M5 3h12l3 3v15H4V3h1zm3 0v6h8V3M8 21v-8h8v8"></path></symbol>
    </svg>
    <header class="topbar"><div class="topbar-inner">
      <div class="logo">${icon('clock')}</div>
      <div><p class="brand">Assmat Chrono</p><p class="brand-subtitle"><span class="dot"></span>Votre espace de suivi</p></div>
    </div></header>
    <main>
      <p class="storage-notice">${remote ? (proxyAuth ? 'Données enregistrées sur Directus via le proxy serveur.' : 'Données enregistrées sur Directus avec votre compte privé.') : 'Données enregistrées uniquement sur cet appareil, dans ce navigateur.'}</p>
      ${remote && !proxyAuth ? '<button class="secondary" type="button" id="logout">Se déconnecter</button>' : ''}
      ${storageError ? `<p class="alert" role="alert">${escape(storageError)}</p>` : ''}
      ${message ? `<p class="${messageError ? 'alert' : 'success'}" role="${messageError ? 'alert' : 'status'}">${escape(message)}</p>` : ''}
      ${view === 'pointage' ? `
        <section class="view" aria-labelledby="page-title">
          <div class="view-heading"><h1 id="page-title">Pointage</h1><p class="muted">Les horaires de la journée, en toute simplicité.</p></div>
          <div class="card date-card">
            <div class="date-row">
              <button class="arrow" type="button" id="previous-day" aria-label="Jour précédent">${icon('left')}</button>
              <div><p class="date-title">${selectedIsToday ? 'Aujourd’hui — ' : ''}${escape(dateLabel(selectedDate))}</p>${selectedIsPublicHoliday ? '<p class="holiday-notice">Jour férié national</p>' : ''}<label class="date-input-label">Choisir un jour ouvré<input id="date" type="date" required value="${escape(selectedDate)}"></label><p id="date-message" class="form-message" role="alert"></p></div>
              <button class="arrow next" type="button" id="next-day" aria-label="Jour suivant">${icon('right')}</button>
            </div>
            <button class="primary" type="button" id="today">${icon('calendar')}${isWeekday(new Date()) ? 'Revenir à aujourd’hui' : 'Revenir au dernier jour ouvré'}</button>
          </div>
          ${child ? `
            <div class="card child-card">
              <div class="child-heading"><div class="avatar" aria-hidden="true">${escape(child.name.slice(0, 1).toUpperCase())}</div><div class="child-info">
                <h2>${escape(child.name)}</h2><p class="muted">Horaires de présence du jour</p>
              </div><span class="badge ${entry ? 'saved' : 'unsaved'}">${entry ? '✓ Enregistré' : '○ Non enregistré'}</span></div>
              ${selectedContract?.hours ? `<p class="contract-reminder">${icon('clock')}Rappel contrat${selectedContract.week ? ` — semaine ${selectedContract.week}` : ''} : <strong>${escape(selectedContract.hours.arrival)} → ${escape(selectedContract.hours.departure)}</strong></p>` : ''}
              ${selectedContract?.hours ? `<button class="contract-fill" type="button" id="fill-contract-hours" data-arrival="${escape(selectedContract.hours.arrival)}" data-departure="${escape(selectedContract.hours.departure)}">${icon('clock')}Utiliser les horaires du contrat</button>` : ''}
              <div class="divider"></div>
              <label class="field-label" for="child-select">Enfant</label><select id="child-select">${options}</select>
              <form id="entry-form">
                <fieldset class="status-fieldset">
                  <legend class="field-label">Statut de la journée</legend>
                  <div class="status-choices">
                    <label class="status-choice present"><input name="status" type="radio" value="present" ${isAbsent ? '' : 'checked'}><span>Présent</span></label>
                    <label class="status-choice absent"><input name="status" type="radio" value="absent" ${isAbsent ? 'checked' : ''}><span>Absent</span></label>
                  </div>
                </fieldset>
                <p class="absence-note" id="absence-note" ${isAbsent ? '' : 'hidden'}>Aucun horaire ni calcul de présence pour cette journée. Vous pouvez ajouter un commentaire.</p>
                <div id="absence-reason-group" ${isAbsent ? '' : 'hidden'}>
                  <label class="field-label" for="absence-reason">Motif de l’absence</label>
                  <select id="absence-reason" name="absenceReason" ${isAbsent ? '' : 'disabled'}>
                    ${legacyAbsence ? `<option value="" ${absenceReason === '' ? 'selected' : ''}>Motif non renseigné (ancienne saisie)</option>` : ''}
                    ${unknownReason ? `<option value="${escape(absenceReason)}" selected>Motif inconnu : ${escape(absenceReason)}</option>` : ''}
                    ${availableReasons.map(([value, label]) => `<option value="${value}" ${absenceReason === value ? 'selected' : ''}>${escape(label)}${value === 'not_scheduled' && selectedContract?.hours ? ' (enregistré précédemment)' : ''}</option>`).join('')}
                  </select>
                </div>
                ${selectedContract?.hours
                  ? `<input name="exceptional" type="hidden" value="${!isAbsent && entry?.exceptional ? 'true' : 'false'}">`
                  : `<label class="exception-choice" ${isAbsent ? 'hidden' : ''}><input name="exceptional" type="checkbox" ${!isAbsent && (!entry || entry.exceptional) ? 'checked' : ''}><span><strong>Jour non prévu au contrat</strong><small>À décocher uniquement si cette journée devient habituelle.</small></span></label>`}
                <span class="field-label">Horaires réels</span>
                <div class="times">
                  <label class="time-card">Arrivée réelle<input name="arrival" type="time" value="${escape(entry?.arrival || '')}" ${isAbsent ? 'disabled' : ''}></label>
                  <label class="time-card">Départ réel<input name="departure" type="time" value="${escape(entry?.departure || '')}" ${isAbsent ? 'disabled' : ''}></label>
                </div>
                <div class="duration"><span>Durée de présence</span><div class="duration-values"><strong id="duration">${isAbsent ? 'Absent' : duration(entry?.arrival, entry?.departure)}</strong><span class="contract-delta" id="contract-delta" ${selectedDelta ? '' : 'hidden'}>${selectedDelta ? `Hors contrat : ${escape(selectedDelta)}` : ''}</span></div></div>
                <section id="extra-hours-section" class="monthly-summary" aria-labelledby="extra-hours-title" hidden>
                  <h3 id="extra-hours-title">Répartir le dépassement (facultatif)</h3>
                  <p id="extra-hours-detected" class="hint" role="status"></p>
                  <p class="hint">Déclarations à vérifier : HC = heures complémentaires, HS = heures supplémentaires. La récup désigne des heures effectuées à récupérer plus tard, sans suivi des prises. Aucun choix n’est automatique ; la récup ne retire aucune présence du seuil de 45 h.</p>
                  ${child.allowComplementaryOverrun ? '<p class="hint">Dérogation HC autorisée pour ce contrat : vous pouvez déclarer plus de HC que le hors-plage arrondi, avec un motif obligatoire. Les HS et la récup ne bénéficient pas de cette dérogation.</p>' : ''}
                  <fieldset id="extra-hours-fields" class="activity-fieldset">
                    <legend class="field-label">Heures décimales, par pas de 0,25 h</legend>
                    <div class="allocation-inputs">
                      ${allocationFields.map(([key, label]) => `<label class="compact-time">${label}<input name="${key}" type="number" inputmode="decimal" min="0" max="24" step="0.25" placeholder="0" value="${entryExtra && !entryExtra.stale && entry?.extraHoursAllocation ? entryExtra[key] / 60 : ''}"></label>`).join('')}
                    </div>
                    ${child.allowComplementaryOverrun || entry?.extraHoursAllocation?.overrunReason ? `<label class="field-label">Motif de la dérogation HC<textarea name="overrunReason" rows="2" maxlength="500" placeholder="Ex. heure entamée selon accord du contrat">${escape(entryExtra && !entryExtra.stale ? entry?.extraHoursAllocation?.overrunReason || '' : '')}</textarea></label>` : ''}
                  </fieldset>
                  <p id="extra-hours-remaining" class="hint" role="status"></p>
                </section>
                <p id="extra-hours-stale" class="summary-warning" ${entryExtra?.stale ? '' : 'hidden'}>Une ancienne répartition est conservée mais exclue des totaux.${entry?.extraHoursAllocation ? ` Anciennes valeurs : ${allocationFields.map(([key, label]) => `${label} ${decimalHours(entry.extraHoursAllocation[key])} h`).join(' ; ')}.${entry.extraHoursAllocation.overrunReason ? ` Motif enregistré : ${escape(entry.extraHoursAllocation.overrunReason)}.` : ''}` : ''} Corrigez les horaires ou le contrat pour revalider la répartition si un dépassement est détecté, ou effacez-la.</p>
                ${entry?.extraHoursAllocation ? '<label class="activity-choice"><input name="clearAllocation" type="checkbox"><span>Effacer la répartition enregistrée</span></label>' : ''}
                <fieldset class="activity-fieldset" ${isAbsent ? 'disabled' : ''}>
                  <legend class="field-label">Activités facultatives</legend>
                  <div class="activity-choices">
                    ${activityChoices.map(activity => `<label class="activity-choice"><input name="activities" type="checkbox" value="${escape(activity)}" ${(entry?.activities || []).includes(activity) ? 'checked' : ''}><span>${escape(activity)}</span></label>`).join('')}
                  </div>
                </fieldset>
                <label class="field-label" for="note">Commentaire facultatif</label>
                <textarea id="note" name="note" rows="2" maxlength="500" placeholder="Ajouter une note pour cette journée">${escape(entry?.note || '')}</textarea>
                <p id="form-message" class="form-message" role="alert"></p>
                <button class="primary" ${disabled}>${icon('save')}${entry ? 'Enregistrer les modifications' : 'Enregistrer la journée'}</button>
                ${entry ? '<button class="danger" type="button" id="remove-entry">Supprimer cette journée</button>' : ''}
              </form>
            </div>` : `<div class="card"><h2>Bienvenue !</h2><p class="muted">Ajoutez un enfant pour commencer le pointage.</p><button class="primary" type="button" data-view="enfants">Ajouter un enfant</button></div>`}
        </section>` : ''}
      ${view === 'historique' ? `
        <section class="view" aria-labelledby="page-title">
          <div class="view-heading"><h1 id="page-title">Historique mensuel</h1><p class="muted">Retrouvez les journées d’un enfant.</p></div>
          ${child ? `<div class="card">
            <label class="field-label" for="history-child">Enfant</label><select id="history-child">${options}</select>
            <label class="field-label" for="month">Mois affiché</label><input id="month" type="month" value="${escape(month)}">
            <button class="secondary" type="button" id="export">${icon('download')}Exporter le mois en CSV</button>
          </div>
          <div class="card child-card">
            <div class="child-heading"><div class="avatar" aria-hidden="true">${escape(child.name.slice(0, 1).toUpperCase())}</div><div class="child-info"><h2>${escape(child.name)}</h2><p class="muted">Présences du mois</p></div></div>
            <section class="monthly-summary report-summary" aria-labelledby="report-title">
              <h3 id="report-title">Heures par jour</h3>
              <p class="hint">Heures décimales à reporter séparément : HN = heures normales restantes, HC (bleu) = heures complémentaires, HS (violet) = heures supplémentaires déclarées. La récup est retirée des HN et affichée à part. La présence totale reste dans le détail des journées : ne pas l’ajouter aux HN/HC/HS. Déclarations à vérifier. CO = congés assmat ; ABSO = absence assmat ; ABS + initiale de l’enfant = absence prévue de l’enfant (ABSL pour Louis) ; FER = jour férié.</p>
              <ul class="report-grid" aria-label="Jours du mois">
                ${reportDays.map(({ day, value, status }) => {
                  const date = `${month}-${pad(day)}`;
                  const item = rows.find(row => row.date === date);
                  const allocation = item ? extraHoursForEntry(child, item) : null;
                  let hoursMarkup = `<span class="report-sr-only">${status === 'absent' ? 'Absence' : 'Aucune saisie'}</span>`;
                  if (status === 'present') {
                    hoursMarkup = allocation.normalMinutes === null
                      ? `<span>Prés. ${escape(value)}</span><span class="report-note">HN non calculables</span>`
                      : `<span class="report-normal">HN ${decimalHours(allocation.normalMinutes)}</span>`;
                  } else if (status === 'incomplete') {
                    hoursMarkup = `<button type="button" class="report-incomplete" data-date="${escape(date)}" aria-label="Jour ${day} : horaires à compléter ou corriger">!</button>`;
                  } else if (value) {
                    hoursMarkup = `<span class="report-sr-only">${escape(absenceReasonLabel(item.absenceReason))} : </span><span>${escape(value)}</span>`;
                  }
                  return `<li class="report-day"><span class="report-date"><span class="report-sr-only">Jour </span>${day}</span><span class="report-value">${hoursMarkup}</span>
                    ${allocation?.complementaryMinutes > 0 ? `<span class="report-allocation report-hc">HC ${decimalHours(allocation.complementaryMinutes)}</span>` : ''}
                    ${allocation?.supplementaryMinutes > 0 ? `<span class="report-allocation report-hs">HS ${decimalHours(allocation.supplementaryMinutes)}</span>` : ''}
                    ${allocation?.recoveryMinutes > 0 ? `<span class="report-allocation report-recovery">Récup ${decimalHours(allocation.recoveryMinutes)}</span>` : ''}
                    ${!allocation?.stale && allocation?.remainingMinutes > 0 ? `<span class="report-note">HN provisoires : à répartir</span>` : ''}
                    ${allocation?.stale ? `<button type="button" class="report-stale" data-date="${escape(date)}" aria-label="Jour ${day} : répartition HC / HS / récup à revalider">À revalider</button>` : ''}
                  </li>`;
                }).join('')}
              </ul>
              <p class="hint">! : horaires à compléter ou corriger. HN = présence arrondie au quart d’heure − HC − HS − récup, sans déduire l’excédent déclaré HC lié à une dérogation. Le hors-plage non réparti reste dans les HN provisoires. Une répartition périmée ou un contrat incomplet empêche le calcul des HN. Les jours non prévus au contrat, les absences sans motif connu et les jours sans saisie restent vides.</p>
              <details class="allocation-daily">
                <summary>Détail HN / HC / HS / récup par jour pour Excel</summary>
                <p class="hint">Déclarations à vérifier, en heures décimales. Ces lignes suivent les dates des journées ; les cumuls ci-dessous sont affectés au mois du dimanche.</p>
                ${rows.length ? rows.slice().reverse().map(item => {
                  const report = extraHoursForEntry(child, item);
                  return `<div class="allocation-day"><button type="button" class="date-link" data-date="${escape(item.date)}">${escape(shortDate(item.date))}</button>${allocationSummaryMarkup(report)}</div>`;
                }).join('') : '<p class="hint">Aucune saisie.</p>'}
              </details>
            </section>
            <section class="monthly-summary" aria-label="Récapitulatif mensuel">
              <h3>Récapitulatif mensuel</h3>
              <dl>
                <div><dt>Jours de présence complets</dt><dd>${monthlySummary.days}</dd></div>
                <div><dt>Présence totale</dt><dd>${decimalHours(monthlySummary.minutes)} h</dd></div>
                <div><dt>Jours de présence de moins de 8 h</dt><dd>${monthlySummary.underEightDays}</dd></div>
                <div><dt>Heures cumulées sur ces jours</dt><dd>${decimalHours(monthlySummary.underEightMinutes)} h</dd></div>
                <div><dt>Total au-delà de 9 h par jour</dt><dd>${decimalHours(monthlySummary.overNineMinutes)} h</dd></div>
              </dl>
              ${monthlySummary.incomplete ? `<p class="summary-warning" role="status">${monthlySummary.incomplete} journée${monthlySummary.incomplete > 1 ? 's' : ''} présente${monthlySummary.incomplete > 1 ? 's' : ''} avec horaires incomplets ou invalides : exclue${monthlySummary.incomplete > 1 ? 's' : ''} des totaux. Complétez ou corrigez les horaires.</p>` : ''}
              <p class="hint">Le seuil de 8 h utilise les durées exactes avant arrondi. Durées décimales arrondies au quart d’heure le plus proche. Les totaux sont arrondis après addition des durées exactes. Repères à vérifier dans votre fichier Excel.</p>
            </section>
            <section class="monthly-summary" aria-label="Dépassement hebdomadaire de 45 heures">
              <h3>Au-delà de 45 h par semaine</h3>
              <dl>
                <div><dt>Total du mois${weeklySummary.provisional ? ' (provisoire)' : ''}</dt><dd>${decimalHours(weeklySummary.excessMinutes)} h</dd></div>
              </dl>
              ${weeklySummary.weeks.length ? `<dl class="weekly-summary">
                ${weeklySummary.weeks.map(week => `<div><dt>${escape(shortDate(week.start))} au ${escape(shortDate(week.end))}${week.provisional ? ' — provisoire' : ''}</dt><dd>${week.records ? `${decimalHours(week.minutes)} h · +${decimalHours(week.excessMinutes)} h` : 'Aucune saisie'}</dd></div>`).join('')}
              </dl>` : '<p class="hint">Aucune semaine à afficher pour ce mois.</p>'}
              ${weeklySummary.incomplete ? '<p class="summary-warning" role="status">Des horaires incomplets ou invalides sont exclus : les semaines concernées et le total du mois sont provisoires. Complétez ou corrigez les pointages.</p>' : ''}
              <p class="hint">Pour chaque semaine : durée arrondie · dépassement. Semaines du lundi au dimanche, affectées au mois de leur dimanche ; la semaine en cours apparaît provisoirement avec les seuls pointages jusqu’à aujourd’hui. Chaque journée complète est arrondie au quart d’heure le plus proche avant addition. Seuls les pointages enregistrés sont pris en compte ; les journées sans saisie ne sont pas détectées. Ce dépassement est un calcul arithmétique, pas une qualification d’heures supplémentaires ni un calcul de paie.</p>
            </section>
            <section class="monthly-summary" aria-label="Répartition déclarée HC HS récup">
              <h3>HC / HS / récup déclarées — à vérifier</h3>
              <p class="hint">Cumuls des semaines affectées à ce mois (dimanche), distincts des présences et du dépassement de 45 h.${extraSummary.provisional ? ' Récapitulatif provisoire ou incomplet.' : ''}</p>
              <dl>
                <div><dt>HN (heures normales)</dt><dd class="normal-hours-total">${extraSummary.normalMinutes === null ? 'À compléter ou revalider' : `${decimalHours(extraSummary.normalMinutes)} h`}</dd></div>
                ${allocationFields.map(([key, label]) => `<div><dt>${label}</dt><dd>${decimalHours(extraSummary[key])} h</dd></div>`).join('')}
                <div><dt>Hors plage à répartir</dt><dd>${decimalHours(extraSummary.remainingMinutes)} h</dd></div>
                <div><dt>Excédent déclaré HC (sans ajout de présence)</dt><dd>${decimalHours(extraSummary.overrunMinutes)} h</dd></div>
              </dl>
              ${extraSummary.weeks.map(week => `<details class="allocation-week">
                <summary>${escape(shortDate(week.start))} au ${escape(shortDate(week.end))}${week.provisional ? ' — provisoire / à vérifier' : ' — déclarations à vérifier'}</summary>
                <div class="allocation-day">${allocationSummaryMarkup({ ...week, status: 'Déclarations à vérifier' })}</div>
                ${week.absence ? '<p class="summary-warning">Absence, congé ou jour férié enregistré : semaine à vérifier. Aucune heure assimilée n’est inventée.</p>' : ''}
                ${week.stale || week.unknown ? `<p class="summary-warning">${week.stale} répartition(s) à revalider ; ${week.unknown} journée(s) non calculable(s). Ces valeurs ne sont pas incluses dans les totaux déclarés.</p>` : ''}
              </details>`).join('')}
              <p class="hint">Le hors-plage est arrondi au quart d’heure après addition des périodes avant/après contrat de chaque journée, sans compensation. Sur un jour non prévu avec contrat renseigné, toute la présence est proposée. Une dérogation HC autorisée dans la fiche enfant peut dépasser cette durée avec un motif, sans changer les présences. Les répartitions devenues périmées sont conservées mais exclues jusqu’à revalidation. Ni qualification juridique définitive, ni majoration, ni salaire calculé. Les jours sans pointage ne sont pas détectés.</p>
            </section>
            <div class="divider"></div>
            ${rows.length ? rows.map(item => {
              const contracted = contractForChildDate(child, dateObject(item.date)).hours;
              const delta = contracted && item.status !== 'absent'
                ? contractPresenceDelta(item.arrival, item.departure, contracted.arrival, contracted.departure)
                : '';
              const minutes = attendanceMinutes(item);
              return `<div class="history-row ${item.exceptional ? 'exception-row' : ''}"><div><button class="date-link" type="button" data-date="${escape(item.date)}">${escape(shortDate(item.date))}</button>${item.exceptional ? '<span class="exception-label">Non prévu au contrat</span>' : ''}${item.status === 'absent' ? `<span class="absence-label">Absent — ${escape(absenceReasonLabel(item.absenceReason))}</span>` : `<span>${escape(item.arrival || '—')} → ${escape(item.departure || '—')}</span>`}${minutes !== null ? `<span>Durée décimale : ${decimalHours(minutes)} h · Au-delà de 9 h : ${decimalHours(Math.max(0, minutes - 540))} h</span>` : item.status !== 'absent' ? '<span class="summary-warning">Horaires à compléter ou corriger</span>' : ''}${delta ? `<span class="contract-delta">Hors contrat : ${escape(delta)}</span>` : ''}${item.activities?.length ? `<span class="history-activities">Activités : ${escape(item.activities.join(', '))}</span>` : ''}${item.note ? `<span class="history-note">${escape(item.note)}</span>` : ''}</div><div class="hours-wrap"><strong class="hours ${item.status === 'absent' ? 'is-absent' : ''}">${item.status === 'absent' ? 'Absent' : duration(item.arrival, item.departure)}</strong></div></div>`;
            }).join('') : '<p class="muted">Aucune saisie pour ce mois.</p>'}
            <p class="hint">Sélectionnez une date pour consulter ou modifier la journée.</p>
          </div>` : '<div class="card"><p class="muted">Ajoutez un enfant pour consulter son historique.</p><button class="primary" type="button" data-view="enfants">Ajouter un enfant</button></div>'}
        </section>` : ''}
      ${view === 'enfants' ? `
        <section class="view" aria-labelledby="page-title">
          <div class="view-heading"><h1 id="page-title">Enfants</h1><p class="muted">Les enfants que vous accueillez.</p></div>
          <div class="card">
            <h2>Ajouter un enfant</h2>
            <form id="add-child">
              <label class="field-label" for="name">Prénom ou nom d’usage</label><input id="name" name="name" required maxlength="80" placeholder="Ex. Léa">
              <span class="field-label">Dates du contrat</span>
              ${contractDateFields({}, 'new-contract')}
              <p class="hint">La date de début est obligatoire. Laissez la fin vide si le contrat est toujours en cours ; aucune durée de trois ans n’est imposée.</p>
              <span class="field-label">Horaires de contrat habituels</span>
              <p class="hint">Cochez les journées sans accueil ; décochez-les pour saisir les horaires habituels.</p>
              ${contractConfigFields({}, true)}
              <p id="child-message" class="form-message" role="alert"></p><button class="primary" ${disabled}>Ajouter un enfant</button>
            </form>
          </div>
          <div class="card"><h2>Enfants accueillis</h2>
            ${state.children.length ? state.children.map(item => {
              const periods = [...(item.contractPeriods || [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
              const dateSummary = item.contractStartDate
                ? `Contrat : ${item.contractStartDate} → ${item.contractEndDate || 'en cours'}`
                : 'Dates de contrat à renseigner';
              return `<details class="child-record">
                <summary class="child-summary">
                  <span class="avatar" aria-hidden="true">${escape(item.name.slice(0, 1).toUpperCase())}</span>
                  <span class="child-info"><strong>${escape(item.name)}</strong><span class="muted">${escape(dateSummary)}<span class="contract-summary">${contractSummaryMarkup(item, 'Aucun horaire de référence renseigné')}</span></span></span>
                  <span class="expand-label">Modifier</span>
                </summary>
                <form class="contract-dates-form" data-edit-contract-dates="${escape(item.id)}">
                  <span class="field-label">Dates du contrat</span>
                  ${contractDateFields(item, `contract-${item.id}`)}
                  <p class="hint">La date de début est obligatoire. Laissez la fin vide si le contrat est toujours en cours.</p>
                  <p class="form-message" role="alert"></p><button class="secondary" ${disabled}>Enregistrer les paramètres du contrat</button>
                </form>
                <p class="field-label">Horaires de référence</p><p class="hint contract-summary">${contractSummaryMarkup(item, 'Aucun horaire de référence renseigné.')}</p>
                ${item.contractMode === 'alternating' || periods.some(period => period.contractMode === 'alternating') || item.contractWeekResets?.length ? `
                  <section class="contract-period-list" aria-label="Repères d’alternance A/B">
                    <h3>Reprise de l’alternance A/B</h3>
                    <p class="hint">Forcez A ou B sur un lundi. L’alternance repart de ce repère jusqu’au suivant, même après un changement d’horaires. Aucun horaire ni pointage n’est modifié. Les semaines antérieures restent inchangées.</p>
                    ${(item.contractWeekResets || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(reset => `
                      <div class="contract-period-record">
                        <strong>${escape(shortDate(reset.date))} — semaine ${escape(reset.week)}</strong>
                        <button class="danger" type="button" data-remove-week-reset="${escape(reset.id)}" data-child-id="${escape(item.id)}">Supprimer ce repère</button>
                      </div>`).join('')}
                    <form class="contract-period-form" data-add-week-reset="${escape(item.id)}">
                      <label class="field-label">Lundi de reprise<input name="resetDate" type="date" required value="${escape(localDate(mondayOf(dateObject(selectedDate))))}"></label>
                      <label class="field-label">Semaine à appliquer<select name="resetWeek"><option value="A">Semaine A</option><option value="B">Semaine B</option></select></label>
                      <p class="form-message" role="alert"></p>
                      <button class="secondary">Enregistrer le repère</button>
                    </form>
                  </section>` : ''}
                <div class="contract-period-list"><h3>Périodes d’horaires modifiées</h3>
                  ${periods.length ? periods.map(period => `<details class="contract-period-record">
                    <summary class="contract-period-summary">${escape(period.effectiveFrom)} → ${escape(period.effectiveTo || 'en cours')}<span class="contract-summary">${contractSummaryMarkup(period, 'Horaires non renseignés')}</span></summary>
                    ${contractPeriodForm(item, period)}
                  </details>`).join('') : '<p class="hint">Aucune période modifiée. Les horaires de référence s’appliquent pendant le contrat.</p>'}
                </div>
                ${contractPeriodForm(item, null)}
                <button class="danger small" type="button" data-remove-child="${escape(item.id)}" ${disabled}>Supprimer ${escape(item.name)}</button>
              </details>`;
            }).join('') : '<p class="muted empty">Aucun enfant ajouté pour le moment.</p>'}
          </div>
        </section>` : ''}
    </main>
    <nav class="bottom-nav" aria-label="Navigation principale"><div class="nav-inner">
      ${[['pointage', 'calendar', 'Pointage'], ['historique', 'history', 'Historique'], ['enfants', 'child', 'Enfants']].map(([id, symbol, label]) => `<button class="nav-button" type="button" data-view="${id}" ${view === id ? 'aria-current="page"' : ''}>${icon(symbol)}${label}</button>`).join('')}
    </div></nav>`;

  document.querySelector('#logout')?.addEventListener('click', async event => {
    event.currentTarget.disabled = true;
    try {
      await directus.logout();
      renderLogin();
    } catch (error) {
      console.error('Déconnexion Directus impossible.', error);
      renderLogin(`Déconnexion locale effectuée. ${error.message}`);
    } finally {
      state = emptyState();
      selectedChild = '';
      notice('');
    }
  });
  document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    view = button.dataset.view;
    if (view === 'pointage' && !isWeekday(dateObject(selectedDate))) {
      selectedDate = localDate(previousWeekdayDate(dateObject(selectedDate)));
    }
    notice('');
    render();
    window.scrollTo(0, 0);
  }));
  document.querySelector('#add-child')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    const contractDates = readContractDates(form);
    const contractConfig = readContractForm(form);
    const dateError = validateContractDates(contractDates.contractStartDate, contractDates.contractEndDate);
    const contractError = validateContractForm(contractConfig, form);
    if (!name) {
      document.querySelector('#child-message').textContent = 'Saisissez un prénom ou un nom d’usage.';
    } else if (dateError || contractError) {
      document.querySelector('#child-message').textContent = dateError || contractError;
      return;
    } else {
      const id = crypto.randomUUID();
      const child = {
        id,
        name,
        ...contractDates,
        ...contractConfig,
        contractScheduleA: contractConfig.contractSchedules.A,
        contractPeriods: [],
        contractWeekResets: [],
      };
      if (await save({ ...state, children: [...state.children, child] }, () => directus.createChild(child))) {
        selectedChild = id;
        view = 'pointage';
        notice(`${name} a été ajouté.`);
      } else {
        document.querySelector('#child-message').textContent = message;
        return;
      }
    }
    render();
  });
  document.querySelectorAll('[data-edit-contract-dates]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const original = state.children.find(child => child.id === form.dataset.editContractDates);
    if (!original) return;
    const dates = readContractDates(form);
    const error = validateContractDates(dates.contractStartDate, dates.contractEndDate, original.contractPeriods || []);
    if (error) {
      form.querySelector('.form-message').textContent = error;
      return;
    }
    const updated = state.children.map(child => child.id === original.id ? { ...child, ...dates } : child);
    const child = updated.find(item => item.id === original.id);
    if (await save({ ...state, children: updated }, () => directus.updateChild(child))) {
      notice('Paramètres du contrat enregistrés.');
      render();
    } else {
      form.querySelector('.form-message').textContent = message;
    }
  }));
  document.querySelectorAll('[data-add-contract-period]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const child = state.children.find(item => item.id === form.dataset.addContractPeriod);
    if (!child) return;
    const period = {
      id: crypto.randomUUID(),
      childId: child.id,
      effectiveFrom: form.elements.effectiveFrom.value,
      effectiveTo: form.elements.effectiveTo.value,
      ...readContractForm(form),
      note: form.elements.note.value.trim(),
    };
    const dateError = validateContractPeriod(period, child.contractPeriods || [], child.contractStartDate, child.contractEndDate);
    const scheduleError = validateContractForm(period, form);
    if (dateError || scheduleError) {
      form.querySelector('.form-message').textContent = dateError || scheduleError;
      return;
    }
    const updated = state.children.map(item => item.id === child.id
      ? { ...item, contractPeriods: [...(item.contractPeriods || []), period] }
      : item);
    if (await save({ ...state, children: updated }, () => directus.createContractPeriod(period))) {
      notice('Période d’horaires enregistrée.');
      render();
    } else {
      form.querySelector('.form-message').textContent = message;
    }
  }));
  document.querySelectorAll('[data-add-week-reset]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const child = state.children.find(item => item.id === form.dataset.addWeekReset);
    if (!child) return;
    const reset = {
      id: crypto.randomUUID(),
      childId: child.id,
      date: form.elements.resetDate.value,
      week: form.elements.resetWeek.value,
    };
    const error = validateContractWeekReset(reset, child);
    if (error) {
      form.querySelector('.form-message').textContent = error;
      return;
    }
    if (reset.date <= today() && !confirm('Ce repère peut changer les rappels A/B déjà affichés depuis ce lundi, sans modifier les pointages. Continuer ?')) return;
    const children = state.children.map(item => item.id === child.id
      ? { ...item, contractWeekResets: [...(item.contractWeekResets || []), reset] }
      : item);
    if (await save({ ...state, children }, () => directus.createContractWeekReset(reset))) {
      notice('Repère d’alternance enregistré.');
      render();
    } else {
      form.querySelector('.form-message').textContent = message;
    }
  }));
  document.querySelectorAll('[data-remove-week-reset]').forEach(button => button.addEventListener('click', async () => {
    const child = state.children.find(item => item.id === button.dataset.childId);
    const reset = child?.contractWeekResets?.find(item => item.id === button.dataset.removeWeekReset);
    if (!reset || !confirm('Supprimer ce repère ? Le cycle précédent reprendra depuis ce lundi ; les pointages resteront inchangés.')) return;
    const children = state.children.map(item => item.id === child.id
      ? { ...item, contractWeekResets: item.contractWeekResets.filter(existing => existing.id !== reset.id) }
      : item);
    if (await save({ ...state, children }, () => directus.deleteContractWeekReset(reset.id))) {
      notice('Repère d’alternance supprimé.');
    }
    render();
  }));
  document.querySelectorAll('[data-edit-contract-period]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const child = state.children.find(item => item.id === form.dataset.childId);
    const original = child?.contractPeriods?.find(item => item.id === form.dataset.editContractPeriod);
    if (!child || !original) return;
    const period = {
      ...original,
      effectiveFrom: form.elements.effectiveFrom.value,
      effectiveTo: form.elements.effectiveTo.value,
      ...readContractForm(form),
      note: form.elements.note.value.trim(),
    };
    const dateError = validateContractPeriod(period, child.contractPeriods || [], child.contractStartDate, child.contractEndDate);
    const scheduleError = validateContractForm(period, form);
    if (dateError || scheduleError) {
      form.querySelector('.form-message').textContent = dateError || scheduleError;
      return;
    }
    const updated = state.children.map(item => item.id === child.id
      ? { ...item, contractPeriods: item.contractPeriods.map(existing => existing.id === period.id ? period : existing) }
      : item);
    if (await save({ ...state, children: updated }, () => directus.updateContractPeriod(period))) {
      notice('Période d’horaires mise à jour.');
      render();
    } else {
      form.querySelector('.form-message').textContent = message;
    }
  }));
  document.querySelectorAll('#add-child, [data-add-contract-period], [data-edit-contract-period]').forEach(form => {
    form.querySelectorAll('.contract-off input').forEach(checkbox => checkbox.addEventListener('change', () => {
      const day = checkbox.closest('.contract-day');
      const inputs = [...day.querySelectorAll('input[type="time"]')];
      inputs.forEach(input => { input.disabled = checkbox.checked; });
      day.querySelector('.contract-clear-hint').hidden = !checkbox.checked || !inputs.some(input => input.value);
    }));
    form.elements.contractMode.forEach(input => input.addEventListener('change', () => {
      const alternating = form.elements.contractMode.value === 'alternating';
      form.querySelector('.reference-week').hidden = !alternating;
      form.querySelector('.week-b-fields').hidden = !alternating;
    }));
  });
  document.querySelectorAll('[data-remove-contract-period]').forEach(button => button.addEventListener('click', async () => {
    const child = state.children.find(item => item.contractPeriods?.some(period => period.id === button.dataset.removeContractPeriod));
    const period = child?.contractPeriods.find(item => item.id === button.dataset.removeContractPeriod);
    if (!child || !period || !confirm(`Supprimer la période du ${period.effectiveFrom} au ${period.effectiveTo || 'sans date de fin'} ?`)) return;
    const updated = state.children.map(item => item.id === child.id
      ? { ...item, contractPeriods: item.contractPeriods.filter(existing => existing.id !== period.id) }
      : item);
    if (await save({ ...state, children: updated }, () => directus.deleteContractPeriod(period.id))) {
      notice('Période d’horaires supprimée.');
    }
    render();
  }));
  document.querySelectorAll('[data-remove-child]').forEach(button => button.addEventListener('click', async () => {
    const id = button.dataset.removeChild;
    const item = state.children.find(candidate => candidate.id === id);
    if (item && confirm(`Supprimer ${item.name} et toutes ses saisies ?`)) {
      if (await save({ children: state.children.filter(candidate => candidate.id !== id), entries: state.entries.filter(candidate => candidate.childId !== id) }, () => directus.deleteChild(id))) {
        notice(`${item.name} a été supprimé.`);
      }
      render();
    }
  }));
  for (const selector of ['#child-select', '#history-child']) {
    document.querySelector(selector)?.addEventListener('change', event => {
      selectedChild = event.target.value;
      notice('');
      render();
    });
  }
  const changeDate = date => {
    selectedDate = date;
    notice('');
    render();
  };
  document.querySelector('#date')?.addEventListener('change', event => {
    if (event.target.value) {
      const date = dateObject(event.target.value);
      if (!isWeekday(date)) {
        event.target.value = selectedDate;
        notice('L’accueil a lieu uniquement du lundi au vendredi. Choisissez un jour ouvré.', true);
        render();
        return;
      }
      changeDate(event.target.value);
    }
  });
  document.querySelector('#today')?.addEventListener('click', () => changeDate(localDate(previousWeekdayDate(new Date()))));
  for (const [selector, offset] of [['#previous-day', -1], ['#next-day', 1]]) {
    document.querySelector(selector)?.addEventListener('click', () => {
      changeDate(localDate(adjacentWeekday(dateObject(selectedDate), offset)));
    });
  }
  document.querySelector('#month')?.addEventListener('change', event => {
    if (event.target.value) changeDate(`${event.target.value}-01`);
  });
  document.querySelectorAll('[data-date]').forEach(button => button.addEventListener('click', () => {
    view = 'pointage';
    changeDate(button.dataset.date);
    window.scrollTo(0, 0);
  }));
  const form = document.querySelector('#entry-form');
  if (form) {
    let allocationDraftBasis = entryExtra?.basis;
    const formEntry = () => ({
      ...entry,
      childId: selectedChild,
      date: selectedDate,
      arrival: form.elements.arrival.value,
      departure: form.elements.departure.value,
      status: form.elements.status.value,
    });
    const readAllocation = () => createExtraHoursAllocation(child, formEntry(), {
      ...Object.fromEntries(allocationFields.map(([key]) => [key, Number(form.elements[key].value || 0) * 60])),
      ...(form.elements.overrunReason ? { overrunReason: form.elements.overrunReason.value.trim() } : {}),
    });
    const updateAllocation = () => {
      const report = extraHoursForEntry(child, formEntry());
      const enabled = report.minutes !== null && (report.minutes > 0 || (child.allowComplementaryOverrun && report.rawMinutes > 0));
      if (allocationDraftBasis !== report.basis) {
        allocationFields.forEach(([key]) => { form.elements[key].value = ''; });
        if (form.elements.overrunReason) form.elements.overrunReason.value = '';
        allocationDraftBasis = report.basis;
      }
      document.querySelector('#extra-hours-section').hidden = !(report.rawMinutes > 0);
      document.querySelector('#extra-hours-fields').disabled = !enabled || Boolean(form.elements.clearAllocation?.checked);
      document.querySelector('#extra-hours-detected').textContent = report.minutes === null
        ? 'Calcul indisponible : complétez les horaires et le contrat.'
        : `Hors plage réel : ${Math.floor(report.rawMinutes / 60)} h ${pad(report.rawMinutes % 60)}. Arrondi à répartir : ${decimalHours(report.minutes)} h.`;
      const hasInput = allocationFields.some(([key]) => form.elements[key].value !== '');
      const allocation = readAllocation();
      const error = hasInput && !form.elements.clearAllocation?.checked ? validateExtraHoursAllocation(allocation, child, formEntry()) : '';
      const remaining = hasInput && !form.elements.clearAllocation?.checked
        ? report.minutes - allocationFields.reduce((total, [key]) => total + allocation[key], 0)
        : report.remainingMinutes;
      const overrun = hasInput && !form.elements.clearAllocation?.checked
        ? Math.max(0, -remaining)
        : form.elements.clearAllocation?.checked ? 0 : report.overrunMinutes;
      document.querySelector('#extra-hours-remaining').textContent = error || (remaining === null
        ? 'Répartition non calculable.'
        : `À répartir : ${decimalHours(form.elements.clearAllocation?.checked ? report.minutes : Math.max(0, remaining))} h.${overrun ? ` Excédent déclaré HC : ${decimalHours(overrun)} h, sans ajout de présence.` : ''} Laissez vide pour enregistrer seulement les horaires.`);
      document.querySelector('#extra-hours-stale').hidden = !report.stale;
    };
    const updateDuration = () => {
      document.querySelector('#duration').textContent = form.elements.status.value === 'absent'
        ? 'Absent'
        : duration(form.elements.arrival.value, form.elements.departure.value);
      const deltaBadge = document.querySelector('#contract-delta');
      const delta = form.elements.status.value === 'absent' || !selectedContract?.hours
        ? ''
        : contractPresenceDelta(
          form.elements.arrival.value,
          form.elements.departure.value,
          selectedContract.hours.arrival,
          selectedContract.hours.departure,
        );
      deltaBadge.textContent = delta ? `Hors contrat : ${delta}` : '';
      deltaBadge.hidden = !delta;
      updateAllocation();
    };
    form.elements.status.forEach(input => input.addEventListener('change', () => {
      const absent = form.elements.status.value === 'absent';
      form.elements.arrival.disabled = absent;
      form.elements.departure.disabled = absent;
      form.querySelector('.activity-fieldset').disabled = absent;
      document.querySelector('#absence-note').hidden = !absent;
      document.querySelector('#absence-reason-group').hidden = !absent;
      form.elements.absenceReason.disabled = !absent;
      const exceptionChoice = form.querySelector('.exception-choice');
      if (exceptionChoice) {
        exceptionChoice.hidden = absent;
        form.elements.exceptional.checked = absent ? false : true;
      }
      if (absent) {
        form.elements.arrival.value = '';
        form.elements.departure.value = '';
        [...form.elements.activities].forEach(activity => {
          activity.checked = false;
        });
      }
      updateDuration();
    }));
    form.elements.arrival.addEventListener('input', updateDuration);
    form.elements.departure.addEventListener('input', updateDuration);
    allocationFields.forEach(([key]) => form.elements[key].addEventListener('input', updateAllocation));
    form.elements.overrunReason?.addEventListener('input', updateAllocation);
    form.elements.clearAllocation?.addEventListener('change', updateAllocation);
    updateAllocation();
    document.querySelector('#fill-contract-hours')?.addEventListener('click', event => {
      if (form.elements.status.value === 'absent') {
        form.elements.status.value = 'present';
        form.elements.arrival.disabled = false;
        form.elements.departure.disabled = false;
        form.querySelector('.activity-fieldset').disabled = false;
        document.querySelector('#absence-note').hidden = true;
        document.querySelector('#absence-reason-group').hidden = true;
        form.elements.absenceReason.disabled = true;
        const exceptionChoice = form.querySelector('.exception-choice');
        if (exceptionChoice) {
          exceptionChoice.hidden = false;
          form.elements.exceptional.checked = true;
        }
      }
      form.elements.arrival.value = event.currentTarget.dataset.arrival;
      form.elements.departure.value = event.currentTarget.dataset.departure;
      updateDuration();
      document.querySelector('#form-message').textContent = 'Horaires du contrat remplis. Vous pouvez encore les modifier.';
      form.elements.arrival.focus();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const arrival = form.elements.arrival.value;
      const departure = form.elements.departure.value;
      const status = form.elements.status.value;
      const absenceReason = status === 'absent' ? form.elements.absenceReason.value : '';
      const exceptional = status !== 'absent' && (form.elements.exceptional.type === 'checkbox'
        ? form.elements.exceptional.checked
        : form.elements.exceptional.value === 'true');
      const note = form.elements.note.value.trim();
      const activities = status === 'absent' ? [] : [...form.elements.activities]
        .filter(input => input.checked)
        .map(input => input.value);
      if (!isWeekday(dateObject(selectedDate))) {
        document.querySelector('#form-message').textContent = 'L’accueil a lieu uniquement du lundi au vendredi.';
        return;
      }
      if (status === 'absent' && !absenceReasons.some(([value]) => value === absenceReason) && !(legacyAbsence && absenceReason === '')) {
        document.querySelector('#form-message').textContent = 'Choisissez un motif d’absence valide.';
        return;
      }
      const error = validateAttendance(arrival, departure, note, activities, status, exceptional);
      if (error) {
        document.querySelector('#form-message').textContent = error;
        return;
      }
      let extraHoursAllocation = entry?.extraHoursAllocation || null;
      const hasAllocation = allocationFields.some(([key]) => form.elements[key].value !== '');
      if (form.elements.clearAllocation?.checked) {
        extraHoursAllocation = null;
      } else if (hasAllocation) {
        extraHoursAllocation = readAllocation();
        const allocationError = validateExtraHoursAllocation(extraHoursAllocation, child, formEntry());
        if (allocationError) {
          document.querySelector('#form-message').textContent = allocationError;
          return;
        }
      }
      const updated = upsertAttendance(state.entries, { childId: selectedChild, date: selectedDate, status, absenceReason, exceptional, arrival, departure, note, activities, extraHoursAllocation });
      const updatedEntry = updated.find(item => item.childId === selectedChild && item.date === selectedDate);
      if (!await save({ ...state, entries: updated }, () => entry ? directus.updateEntry(updatedEntry) : directus.createEntry(updatedEntry))) {
        document.querySelector('#form-message').textContent = message;
        return;
      }
      notice(extraHoursForEntry(child, updatedEntry).stale
        ? 'Journée enregistrée. L’ancienne répartition est à revalider et n’est plus comptée dans les totaux déclarés.'
        : 'Journée enregistrée.');
      render();
    });
  }
  document.querySelector('#remove-entry')?.addEventListener('click', async () => {
    if (confirm('Supprimer cette journée ?')) {
      if (await save({ ...state, entries: state.entries.filter(item => item.id !== entry.id) }, () => directus.deleteEntry(entry.id))) notice('Journée supprimée.');
      render();
    }
  });
  document.querySelector('#export')?.addEventListener('click', () => {
    const csv = attendanceCsv(state.entries, child, month);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `assmat-${month}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

if (remote && proxyAuth && !configurationError) {
  app.innerHTML = '<header class="topbar"><div class="topbar-inner"><div><p class="brand">Assmat Chrono</p><p class="brand-subtitle">Connexion au serveur…</p></div></div></header><main><div class="card"><p>Chargement des données…</p></div></main>';
  directus.load()
    .then(loaded => {
      state = loaded;
      selectedChild = state.children[0]?.id || '';
      view = state.children.length ? 'pointage' : 'enfants';
      render();
    })
    .catch(error => {
      console.error('Chargement Directus impossible.', error);
      configurationError = error.message;
      renderLogin(configurationError);
    });
} else if (remote) {
  renderLogin(configurationError);
} else {
  render();
}
