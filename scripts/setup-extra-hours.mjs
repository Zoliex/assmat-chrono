import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

process.loadEnvFile('.env');
const base = 'http://localhost:8055';
let token = '';
async function request(path, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`Configuration HC/HS/récup refusée : ${method} ${path} (${response.status}).`);
  return response.status === 204 ? null : (await response.json()).data;
}

try {
  if (!process.env.DIRECTUS_ADMIN_EMAIL || !process.env.DIRECTUS_ADMIN_PASSWORD) {
    throw new Error('Renseignez les identifiants administrateur locaux dans .env.');
  }
  token = (await request('/auth/login', 'POST', {
    email: process.env.DIRECTUS_ADMIN_EMAIL,
    password: process.env.DIRECTUS_ADMIN_PASSWORD,
    mode: 'json',
  })).access_token;
  const policy = (await request('/policies?limit=-1')).find(item => item.name === 'Assmat Chrono - accès privé');
  if (!policy) throw new Error('Politique privée Assmat Chrono - accès privé manquante.');
  const childFields = await request('/fields/children');
  if (!childFields.some(item => item.field === 'allow_complementary_overrun')) {
    await request('/fields/children', 'POST', {
      field: 'allow_complementary_overrun',
      type: 'boolean',
      schema: { is_nullable: false, default_value: false },
      meta: {
        interface: 'boolean',
        note: 'Autoriser une dérogation manuelle HC avec motif, sans modifier la présence. Désactivé par défaut.',
      },
    });
  }
  const fields = await request('/fields/attendance');
  if (!fields.some(item => item.field === 'extra_hours_allocation')) {
    await request('/fields/attendance', 'POST', {
      field: 'extra_hours_allocation',
      type: 'json',
      schema: { is_nullable: true },
      meta: {
        interface: 'input-code',
        options: { language: 'json' },
        note: 'Déclaration facultative HC/HS/récup en minutes, avec référence de validation des horaires. Pas un calcul de paie.',
      },
    });
  }
  const result = spawnSync('wsl.exe', [
    '--exec', 'docker', 'compose', 'exec', '-T', 'database', 'sh', '-c',
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1',
  ], { input: readFileSync(new URL('./extra-hours.sql', import.meta.url), 'utf8'), encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Error('Validation PostgreSQL non confirmée. Vérifiez Docker dans WSL et appliquez scripts\\extra-hours.sql avant de réessayer.');
  }
  const permissions = await request('/permissions?limit=-1');
  for (const [collection, field] of [['attendance', 'extra_hours_allocation'], ['children', 'allow_complementary_overrun']]) {
    for (const action of ['read', 'create', 'update']) {
      const permission = permissions.find(item => item.collection === collection && item.policy === policy.id && item.action === action);
      if (!permission || !Array.isArray(permission.fields)) throw new Error(`Permission privée ${collection}/${action} à configurer explicitement.`);
      if (!permission.fields.includes('*') && !permission.fields.includes(field)) {
        await request(`/permissions/${permission.id}`, 'PATCH', { fields: [...permission.fields, field] });
      }
    }
  }
  await request('/items/attendance?limit=1&fields=id,extra_hours_allocation');
  await request('/items/children?limit=1&fields=id,allow_complementary_overrun');
  console.log('Champs de répartition et dérogation HC, contraintes PostgreSQL et permissions privées configurés. Aucun pointage existant modifié.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
