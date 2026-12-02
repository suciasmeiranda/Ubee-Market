// Create or promote a UBee Market developer account.
// Usage:
//   node scripts/create-developer.mjs --email you@example.com --password '...'
// Optional: --name "Nama" --npm 9999999999 --program Developer
import { randomBytes } from 'node:crypto';
import {
  authAdmin,
  createConfirmedUser,
  findUserByEmail,
  projectRef,
  rest,
} from './lib.mjs';

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const email = arg('email');
if (!email) {
  console.error('Wajib: --email you@example.com [--password "..."]');
  process.exit(1);
}

const password = arg('password') || `Ubee-${randomBytes(9).toString('base64url')}!9`;
const name = arg('name', 'Developer UBee');
const npm = arg('npm', '9999999999');
const program = arg('program', 'Developer');

if (!/^[0-9]{5,20}$/.test(npm)) {
  console.error('NPM harus 5-20 digit angka.');
  process.exit(1);
}

console.log(`Project: ${projectRef()}`);
console.log(`Email  : ${email}`);

let user = await findUserByEmail(email);
if (user) {
  console.log('Akun auth sudah ada — memperbarui password dan metadata.');
  user = await authAdmin(`users/${user.id}`, {
    method: 'PUT',
    body: {
      password,
      email_confirm: true,
      user_metadata: { name, npm, program },
    },
  });
} else {
  console.log('Membuat akun auth baru (email langsung dikonfirmasi).');
  user = await createConfirmedUser({ email, password, name, npm, program });
}

// The signup trigger creates the profile. Give it a moment if needed.
let profile = null;
for (let i = 0; i < 10; i++) {
  const rows = await rest(`profiles?select=id,role,status&id=eq.${user.id}`);
  profile = rows[0] || null;
  if (profile) break;
  await new Promise((r) => setTimeout(r, 300));
}

if (!profile) {
  throw new Error('Profil tidak terbentuk. Periksa trigger public.new_student().');
}

const updated = await rest(`profiles?id=eq.${user.id}`, {
  method: 'PATCH',
  headers: { Prefer: 'return=representation' },
  body: {
    role: 'developer',
    status: 'approved',
    suspended: false,
    verify_reason: null,
    name,
    npm,
    program,
  },
});

console.log('');
console.log('Developer siap dipakai.');
console.log(`  Email    : ${email}`);
console.log(`  Password : ${password}`);
console.log(`  User ID  : ${user.id}`);
console.log(`  Role     : ${updated[0]?.role || 'developer'}`);
console.log('');
console.log('Segera ganti password setelah login pertama. Jangan bagikan password ini.');
