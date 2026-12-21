import { hasDuplicateAttendance, validateContractWeekReset } from './attendance.js';
import { allocationShapeError } from './extra-hours.js';

function publicUrl(value, mode) {
  let url;
  try {
    url = typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && typeof window !== 'undefined'
      ? new URL(value, window.location.origin)
      : new URL(value);
  } catch {
    throw new Error('Configurez une URL Directus valide dans VITE_DIRECTUS_URL.');
  }
  const localHttp = (mode === 'integ' || mode === 'development') && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!localHttp && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw new Error('Utilisez une URL Directus HTTPS sans identifiants ; HTTP est réservé à localhost en intégration.');
  }
  return url.href.replace(/\/+$/, '');
}

const time = value => value ? value.slice(0, 5) : '';
const childFromApi = item => ({
  id: item.id,
  name: item.name,
  contractStartDate: item.contract_start_date || '',
  contractEndDate: item.contract_end_date || '',
  contractMode: item.contract_mode || 'weekly',
  allowComplementaryOverrun: item.allow_complementary_overrun === true,
  referenceWeek: item.contract_reference_week || '',
  contractSchedules: item.contract_schedules || { A: {}, B: {} },
  contractScheduleA: item.contract_schedules?.A || {},
  contractPeriods: [],
  contractWeekResets: [],
});
const childToApi = item => ({
  id: item.id,
  name: item.name,
  active: true,
  contract_start_date: item.contractStartDate || null,
  contract_end_date: item.contractEndDate || null,
  contract_mode: item.contractMode,
  contract_reference_week: item.referenceWeek || null,
  contract_schedules: item.contractSchedules,
  ...(item.allowComplementaryOverrun === undefined ? {} : { allow_complementary_overrun: item.allowComplementaryOverrun }),
});
const contractPeriodFromApi = item => ({
  id: item.id,
  childId: item.child,
  effectiveFrom: item.effective_from,
  effectiveTo: item.effective_to || '',
  contractMode: item.contract_mode || 'weekly',
  referenceWeek: item.contract_reference_week || '',
  contractSchedules: item.contract_schedules || { A: {}, B: {} },
  contractScheduleA: item.contract_schedules?.A || {},
  note: item.note || '',
});
const contractPeriodToApi = item => ({
  id: item.id,
  child: item.childId,
  effective_from: item.effectiveFrom,
  effective_to: item.effectiveTo || null,
  contract_mode: item.contractMode,
  contract_reference_week: item.referenceWeek || null,
  contract_schedules: item.contractSchedules,
  note: item.note || null,
});
const contractWeekResetFromApi = item => ({
  id: item.id,
  childId: item.child,
  date: item.date,
  week: item.week,
});
const contractWeekResetToApi = item => ({
  id: item.id,
  child: item.childId,
  date: item.date,
  week: item.week,
});
const entryFromApi = item => ({
  id: item.id,
  childId: item.child,
  date: item.date,
  status: item.status,
  absenceReason: item.absence_reason || '',
  arrival: time(item.arrival),
  departure: time(item.departure),
  activities: item.activities || [],
  exceptional: item.exceptional,
  note: item.note || '',
  extraHoursAllocation: item.extra_hours_allocation ?? null,
});
const entryToApi = item => ({
  id: item.id,
  child: item.childId,
  date: item.date,
  status: item.status,
  absence_reason: item.status === 'absent' ? item.absenceReason || null : null,
  arrival: item.arrival || null,
  departure: item.departure || null,
  activities: item.activities,
  exceptional: item.exceptional,
  note: item.note || null,
  ...(item.extraHoursAllocation === undefined ? {} : { extra_hours_allocation: item.extraHoursAllocation }),
});

export function createDirectusClient(url, mode, fetcher = fetch) {
  const base = publicUrl(url, mode);
  let accessToken = '';
  let refreshToken = '';
  let refreshing;

  async function raw(path, options = {}) {
    let response;
    try {
      response = await fetcher(`${base}${path}`, options);
    } catch (error) {
      console.error('Erreur réseau Directus.', error);
      throw new Error('Directus est inaccessible. Vérifiez la connexion et réessayez.');
    }
    return response;
  }

  async function request(path, method = 'GET', body) {
    const send = () => raw(path, {
      method,
      headers: {
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const sentToken = accessToken;
    let response = await send();
    if (response.status === 401 && refreshToken) {
      if (sentToken === accessToken) {
        if (!refreshing) {
          refreshing = (async () => {
            const refreshed = await raw('/auth/refresh', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh_token: refreshToken, mode: 'json' }),
            });
            if (!refreshed.ok) throw new Error('Votre session a expiré. Déconnectez-vous puis reconnectez-vous.');
            const result = await refreshed.json();
            accessToken = result.data.access_token;
            refreshToken = result.data.refresh_token;
          })().finally(() => { refreshing = undefined; });
        }
        await refreshing;
      }
      response = await send();
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('Accès refusé par Directus. Vérifiez votre session et vos permissions.');
      if (response.status === 409 || response.status === 400) throw new Error('Directus a refusé la modification. Vérifiez les données et les éventuels doublons.');
      throw new Error(`Erreur Directus (${response.status}). La modification n’a pas été confirmée.`);
    }
    return response.status === 204 ? null : response.json();
  }

  async function list(collection) {
    const items = [];
    for (let offset = 0; ; offset += 100) {
      const fields = collection === 'attendance'
        ? '&fields=id,child,date,status,absence_reason,arrival,departure,activities,exceptional,note,extra_hours_allocation'
        : collection === 'contract_schedule_periods'
          ? '&fields=id,child,effective_from,effective_to,contract_mode,contract_reference_week,contract_schedules,note'
          : collection === 'contract_week_resets'
            ? '&fields=id,child,date,week'
          : '';
      let result;
      try {
        result = await request(`/items/${collection}?limit=100&offset=${offset}${fields}`);
      } catch (error) {
        if (collection === 'attendance') {
          throw new Error(`Impossible de charger les présences. Vérifiez aussi le champ extra_hours_allocation et ses permissions privées. ${error.message}`);
        }
        if (collection === 'contract_week_resets') {
          throw new Error(`Impossible de charger les repères A/B. Vérifiez la collection contract_week_resets et ses permissions privées. ${error.message}`);
        }
        throw error;
      }
      if (!Array.isArray(result?.data)) throw new Error('Réponse Directus invalide.');
      items.push(...result.data);
      if (result.data.length < 100) return items;
    }
  }

  return {
    async login(email, password) {
      const response = await raw('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, mode: 'json' }),
      });
      if (!response.ok) throw new Error('Connexion impossible. Vérifiez vos identifiants et les permissions Directus.');
      const result = await response.json();
      accessToken = result.data.access_token;
      refreshToken = result.data.refresh_token;
    },
    async logout() {
      try {
        if (refreshToken) {
          const response = await raw('/auth/logout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: refreshToken, mode: 'json' }),
          });
          if (!response.ok) throw new Error('La déconnexion distante n’a pas été confirmée.');
        }
      } finally {
        accessToken = '';
        refreshToken = '';
      }
    },
    async load() {
      const [children, entries, periods, resets] = await Promise.all([
        list('children'),
        list('attendance'),
        list('contract_schedule_periods'),
        list('contract_week_resets'),
      ]);
      const attendance = entries.map(entryFromApi);
      for (const entry of attendance) {
        const error = allocationShapeError(entry.extraHoursAllocation);
        if (error) throw new Error(`Répartition HC/HS/récup invalide dans Directus : ${error}`);
      }
      if (hasDuplicateAttendance(attendance)) {
        throw new Error('Directus contient plusieurs fiches de présence pour un même enfant et une même date. Corrigez les doublons avant de continuer.');
      }
      const activeChildren = children.filter(item => item.active).map(childFromApi);
      const childrenById = new Map(activeChildren.map(child => [child.id, child]));
      for (const item of periods.map(contractPeriodFromApi)) {
        childrenById.get(item.childId)?.contractPeriods.push(item);
      }
      for (const item of resets.map(contractWeekResetFromApi)) {
        const child = childrenById.get(item.childId);
        if (!child) continue;
        // Historical markers remain valid even if contract dates or modes are later edited.
        const error = validateContractWeekReset(item, {
          contractMode: 'alternating',
          contractWeekResets: child.contractWeekResets,
        });
        if (error) throw new Error(`Repère A/B invalide dans Directus : ${error}`);
        child.contractWeekResets.push(item);
      }
      return { children: activeChildren, entries: attendance };
    },
    createChild: item => request('/items/children', 'POST', childToApi(item)),
    updateChild: item => request(`/items/children/${encodeURIComponent(item.id)}`, 'PATCH', childToApi(item)),
    deleteChild: id => request(`/items/children/${encodeURIComponent(id)}`, 'DELETE'),
    createContractPeriod: item => request('/items/contract_schedule_periods', 'POST', contractPeriodToApi(item)),
    updateContractPeriod: item => request(`/items/contract_schedule_periods/${encodeURIComponent(item.id)}`, 'PATCH', contractPeriodToApi(item)),
    deleteContractPeriod: id => request(`/items/contract_schedule_periods/${encodeURIComponent(id)}`, 'DELETE'),
    createContractWeekReset: item => request('/items/contract_week_resets', 'POST', contractWeekResetToApi(item)),
    deleteContractWeekReset: id => request(`/items/contract_week_resets/${encodeURIComponent(id)}`, 'DELETE'),
    createEntry: item => request('/items/attendance', 'POST', entryToApi(item)),
    updateEntry: item => request(`/items/attendance/${encodeURIComponent(item.id)}`, 'PATCH', entryToApi(item)),
    deleteEntry: id => request(`/items/attendance/${encodeURIComponent(id)}`, 'DELETE'),
  };
}
