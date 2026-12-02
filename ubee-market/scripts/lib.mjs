// Shared helpers for UBee Market Supabase scripts.
// Node 18+ (global fetch). No dependencies.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');

function readClientConfig() {
  const src = readFileSync(join(repo, 'config.js'), 'utf8');
  const url = src.match(/supabaseUrl:\s*["']([^"']+)/)?.[1];
  const anonKey = src.match(/supabaseAnonKey:\s*["']([^"']+)/)?.[1];
  if (!url) throw new Error('supabaseUrl tidak ditemukan di config.js');
  return { url: url.replace(/\/$/, ''), anonKey };
}

export const clientConfig = readClientConfig();

export function projectRef() {
  return (
    process.env.SUPABASE_PROJECT_REF ||
    new URL(clientConfig.url).hostname.split('.')[0]
  );
}

export function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN.trim();
  try {
    return execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export async function management(path, init = {}) {
  const token = accessToken();
  if (!token) throw new Error('Butuh SUPABASE_ACCESS_TOKEN atau token Supabase CLI di Keychain.');
  const headers = { Authorization: `Bearer ${token}`, ...(init.headers || {}) };
  if (init.body && typeof init.body !== 'string' && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    init = { ...init, body: JSON.stringify(init.body) };
  }
  const r = await fetch('https://api.supabase.com/v1' + path, { ...init, headers });
  const text = await r.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!r.ok) {
    throw new Error(`Management API ${r.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
  return body;
}

export async function apiKeys() {
  return management(`/projects/${projectRef()}/api-keys`);
}

export async function serviceKey() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const keys = await apiKeys();
  const key = keys.find((k) => k.id === 'service_role' || k.type === 'secret');
  if (!key) throw new Error('Service role key tidak ditemukan.');
  return key.api_key;
}

export async function anonKey() {
  return process.env.SUPABASE_ANON_KEY || clientConfig.anonKey;
}

export async function sql(query) {
  return management(`/projects/${projectRef()}/database/query`, {
    method: 'POST',
    body: { query },
  });
}

async function parse(r) {
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function rest(path, init = {}) {
  const key = init.key || (await serviceKey());
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...(init.headers || {}),
  };
  let body = init.body;
  if (body && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const r = await fetch(`https://${projectRef()}.supabase.co/rest/v1/${path}`, {
    ...init,
    body,
    headers,
  });
  const data = await parse(r);
  if (!r.ok) {
    const message = typeof data === 'string' ? data : data.message || JSON.stringify(data);
    throw new Error(`REST ${r.status}: ${message}`);
  }
  return data;
}

export async function authAdmin(path, init = {}) {
  const key = await serviceKey();
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...(init.headers || {}),
  };
  let body = init.body;
  if (body && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const r = await fetch(`https://${projectRef()}.supabase.co/auth/v1/admin/${path}`, {
    ...init,
    body,
    headers,
  });
  const data = await parse(r);
  if (!r.ok) {
    const message = typeof data === 'string' ? data : data.message || JSON.stringify(data);
    throw new Error(`Auth admin ${r.status}: ${message}`);
  }
  return data;
}

export async function login(email, password) {
  const r = await fetch(
    `https://${projectRef()}.supabase.co/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        apikey: await anonKey(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    },
  );
  const data = await parse(r);
  if (!r.ok) {
    const message = typeof data === 'string' ? data : data.error_description || data.msg || data.error;
    throw new Error(`Login gagal: ${message || r.status}`);
  }
  return data;
}

export async function callFunction(token, action, data = {}) {
  const r = await fetch(
    `https://${projectRef()}.supabase.co/functions/v1/market`,
    {
      method: 'POST',
      headers: {
        apikey: await anonKey(),
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, ...data }),
    },
  );
  const body = await parse(r);
  if (!r.ok) {
    const message = typeof body === 'string' ? body : body.error || JSON.stringify(body);
    throw new Error(`${action}: ${message}`);
  }
  return body;
}

export async function createConfirmedUser({ email, password, name, npm, program }) {
  return authAdmin('users', {
    method: 'POST',
    body: {
      email,
      password,
      email_confirm: true,
      user_metadata: { name, npm, program },
    },
  });
}

export async function findUserByEmail(email) {
  const data = await authAdmin('users?per_page=1000');
  return (data.users || []).find((u) => u.email?.toLowerCase() === email.toLowerCase()) || null;
}

export async function deleteUser(id) {
  return authAdmin(`users/${id}`, { method: 'DELETE' });
}

export async function listStorage(bucket, prefix) {
  const key = await serviceKey();
  const r = await fetch(`https://${projectRef()}.supabase.co/storage/v1/object/list/${bucket}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefix, limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
  });
  const data = await parse(r);
  if (!r.ok) throw new Error(`Storage list ${r.status}: ${JSON.stringify(data)}`);
  return data;
}

export async function removeStorage(bucket, prefixes) {
  if (!prefixes.length) return;
  const key = await serviceKey();
  const r = await fetch(`https://${projectRef()}.supabase.co/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes }),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`Storage delete ${r.status}: ${text}`);
  }
}

export function logStep(ok, label, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
}

export function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Environment ${name} belum diisi.`);
  return v;
}
