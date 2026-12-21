import { spawnSync } from 'node:child_process';

// This local administration script never runs in the browser.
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
  if (!response.ok) throw new Error(`Configuration Directus refusée : ${method} ${path} (${response.status}).`);
  return response.status === 204 ? null : (await response.json()).data;
}

try {
  if (!process.env.DIRECTUS_ADMIN_EMAIL || !process.env.DIRECTUS_ADMIN_PASSWORD) {
    throw new Error('Renseignez les identifiants administrateur locaux dans .env.');
  }
  const login = await request('/auth/login', 'POST', {
    email: process.env.DIRECTUS_ADMIN_EMAIL,
    password: process.env.DIRECTUS_ADMIN_PASSWORD,
    mode: 'json',
  });
  token = login.access_token;
  const policies = await request('/policies?limit=-1');
  const policy = policies.find(item => item.name === 'Assmat Chrono - accès privé');
  if (!policy) throw new Error('Créez d’abord la politique Assmat Chrono - accès privé.');
  const collections = await request('/collections');
  if (!collections.some(item => item.collection === 'contract_week_resets')) {
    await request('/collections', 'POST', {
      collection: 'contract_week_resets',
      meta: { icon: 'event_repeat', note: 'Repères explicites de reprise des semaines A/B.' },
      schema: {},
      fields: [
        { field: 'id', type: 'uuid', meta: { special: ['uuid'], hidden: true }, schema: { is_primary_key: true, is_nullable: false } },
        { field: 'child', type: 'uuid', meta: { interface: 'select-dropdown-m2o', special: ['m2o'], required: true }, schema: { is_nullable: false } },
        { field: 'date', type: 'date', meta: { interface: 'datetime', required: true }, schema: { is_nullable: false } },
        { field: 'week', type: 'string', meta: { interface: 'select-dropdown', required: true, options: { choices: [{ text: 'A', value: 'A' }, { text: 'B', value: 'B' }] } }, schema: { is_nullable: false, max_length: 1 } },
        { field: 'date_created', type: 'timestamp', meta: { special: ['date-created'], readonly: true, hidden: true } },
        { field: 'date_updated', type: 'timestamp', meta: { special: ['date-updated'], readonly: true, hidden: true } },
      ],
    });
  }
  const relations = await request('/relations');
  if (!relations.some(item => item.collection === 'contract_week_resets' && item.field === 'child')) {
    await request('/relations', 'POST', {
      collection: 'contract_week_resets',
      field: 'child',
      related_collection: 'children',
      schema: { on_delete: 'CASCADE' },
      meta: { many_collection: 'contract_week_resets', many_field: 'child', one_collection: 'children' },
    });
  }
  const sql = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_monday') THEN
    ALTER TABLE public.contract_week_resets ADD CONSTRAINT contract_week_resets_monday CHECK (EXTRACT(ISODOW FROM date) = 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_week_valid') THEN
    ALTER TABLE public.contract_week_resets ADD CONSTRAINT contract_week_resets_week_valid CHECK (week IN ('A', 'B'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_child_date_unique') THEN
    ALTER TABLE public.contract_week_resets ADD CONSTRAINT contract_week_resets_child_date_unique UNIQUE (child, date);
  END IF;
END $$;
`;
  const result = spawnSync('wsl.exe', [
    '--exec', 'docker', 'compose', 'exec', '-T', 'database', 'sh', '-c',
    'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1',
  ], { input: sql, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    throw new Error('Contraintes PostgreSQL non confirmées. Vérifiez Docker dans WSL et appliquez le SQL du README avant de réessayer.');
  }
  const permissions = await request('/permissions?limit=-1');
  for (const action of ['read', 'create', 'delete']) {
    if (!permissions.some(item => item.collection === 'contract_week_resets' && item.action === action && item.policy === policy.id)) {
      await request('/permissions', 'POST', {
        policy: policy.id,
        collection: 'contract_week_resets',
        action,
        permissions: {},
        validation: {},
        fields: ['id', 'child', 'date', 'week', 'date_created', 'date_updated'],
      });
    }
  }
  await request('/items/contract_week_resets?limit=1&fields=id,child,date,week');
  console.log('Collection, relation, contraintes et permissions privées des repères A/B configurées.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
