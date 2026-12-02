// Health check for the UBee Market Supabase project.
// Usage: node scripts/check-supabase.mjs
import {
  accessToken,
  anonKey,
  apiKeys,
  clientConfig,
  logStep,
  management,
  projectRef,
  rest,
  serviceKey,
} from './lib.mjs';

const ref = projectRef();
const base = `https://${ref}.supabase.co`;
let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  logStep(ok, label, detail);
};

console.log(`Project : ${ref}`);
console.log(`URL     : ${clientConfig.url}`);
console.log('');

// 1. Auth endpoint and public settings.
try {
  const r = await fetch(`${base}/auth/v1/settings`, { headers: { apikey: await anonKey() } });
  const j = await r.json();
  check(r.ok, 'Auth endpoint', `email=${j.external?.email} confirm=${!j.mailer_autoconfirm}`);
} catch (e) {
  check(false, 'Auth endpoint', e.message);
}

// 2. Schema exists and RLS blocks anonymous reads.
try {
  const r = await fetch(`${base}/rest/v1/profiles?select=id&limit=1`, {
    headers: { apikey: await anonKey(), Authorization: `Bearer ${await anonKey()}` },
  });
  check(
    r.status === 401 || r.status === 403,
    'Schema + RLS',
    `anon profiles -> ${r.status} (ditolak, benar)`,
  );
} catch (e) {
  check(false, 'Schema + RLS', e.message);
}

// 3. Edge Function is deployed and rejects missing auth.
try {
  const r = await fetch(`${base}/functions/v1/market`, {
    method: 'POST',
    headers: { apikey: await anonKey(), 'Content-Type': 'application/json' },
    body: '{}',
  });
  const j = await r.json().catch(() => ({}));
  check(
    (r.status === 400 || r.status === 401) && /Masuk|Sesi/.test(j.error || ''),
    'Edge Function market',
    `status ${r.status}`,
  );
} catch (e) {
  check(false, 'Edge Function market', e.message);
}

// 4. Server-side access.
try {
  const rows = await rest('profiles?select=id&limit=1');
  check(Array.isArray(rows), 'Service role read', `${rows.length} baris`);
} catch (e) {
  check(false, 'Service role read', e.message);
}

// 5. Management checks when a token is available.
if (accessToken()) {
  try {
    const projects = await management('/projects');
    const project = projects.find((p) => p.ref === ref);
    check(project?.status === 'ACTIVE_HEALTHY', 'Project status', project?.status || 'tidak ditemukan');
  } catch (e) {
    check(false, 'Project status', e.message);
  }

  try {
    const funcs = await management(`/projects/${ref}/functions`);
    const fn = funcs.find((f) => f.slug === 'market');
    check(fn?.status === 'ACTIVE' && fn.verify_jwt, 'Function metadata', fn ? `v${fn.version}` : 'tidak ada');
  } catch (e) {
    check(false, 'Function metadata', e.message);
  }

  try {
    const secrets = await management(`/projects/${ref}/secrets`);
    const names = secrets.map((s) => s.name);
    const hasAI = names.includes('OPENAI_API_KEY');
    check(true, 'Secrets', `OPENAI_API_KEY=${hasAI ? 'ada' : 'belum ada'} (mode keyword fallback)`);
  } catch (e) {
    check(false, 'Secrets', e.message);
  }

  try {
    const auth = await management(`/projects/${ref}/config/auth`);
    check(
      auth.site_url === 'http://localhost:8000',
      'Auth Site URL',
      `${auth.site_url} | redirect=${auth.uri_allow_list || '(kosong)'}`,
    );
  } catch (e) {
    check(false, 'Auth Site URL', e.message);
  }

  try {
    const keys = await apiKeys();
    const service = keys.find((k) => k.id === 'service_role' || k.type === 'secret');
    check(!!service, 'Service role key', service ? 'tersedia' : 'tidak ada');
  } catch (e) {
    check(false, 'Service role key', e.message);
  }
} else {
  console.log('SKIP  Management checks — tidak ada access token.');
}

// 6. Verify the gateway can actually read each table.
try {
  await serviceKey();
  for (const table of [
    'profiles',
    'stores',
    'products',
    'orders',
    'reviews',
    'messages',
    'blocks',
    'reports',
    'moderation',
    'appeals',
    'audit',
  ]) {
    try {
      await rest(`${table}?select=*&limit=1`);
      check(true, `Table ${table}`);
    } catch (e) {
      check(false, `Table ${table}`, e.message);
    }
  }
} catch (e) {
  check(false, 'Service role key', e.message);
}

console.log('');
console.log(failures ? `${failures} pemeriksaan gagal.` : 'Semua pemeriksaan lulus.');
process.exit(failures ? 1 : 0);
