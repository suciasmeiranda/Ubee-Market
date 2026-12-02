// End-to-end test against the real Supabase project.
// Creates temporary accounts, exercises the full flow, then deletes them.
// Usage: node scripts/e2e-supabase.mjs
import { randomBytes } from 'node:crypto';
import {
  callFunction,
  createConfirmedUser,
  deleteUser,
  listStorage,
  login,
  projectRef,
  removeStorage,
  rest,
  sql,
} from './lib.mjs';

const suffix = Date.now().toString(36);
const password = `Ubee-${randomBytes(8).toString('base64url')}!7`;
const png1x1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0ZkAAAAASUVORK5CYII=';

const emails = {
  dev: `e2e-dev-${suffix}@ubee.test`,
  student: `e2e-student-${suffix}@ubee.test`,
  seller: `e2e-seller-${suffix}@ubee.test`,
};
const baseNpm = Number(String(Date.now()).slice(-7)) * 1000;

const created = [];
let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

async function waitForProfile(id) {
  for (let i = 0; i < 20; i++) {
    const rows = await rest(`profiles?select=id,status,role&id=eq.${id}`);
    if (rows.length) return rows[0];
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Profil tidak terbentuk.');
}

async function createAccount(kind, name, npm) {
  const email = emails[kind];
  const user = await createConfirmedUser({
    email,
    password,
    name,
    npm: String(npm),
    program: kind === 'dev' ? 'Developer' : kind === 'seller' ? 'Manajemen' : 'Ilmu Hukum',
  });
  created.push({ id: user.id, email });
  await waitForProfile(user.id);
  return user;
}

async function setProfile(id, patch) {
  return rest(`profiles?id=eq.${id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: patch,
  });
}

async function expectError(label, fn, pattern) {
  try {
    await fn();
    check(false, label, 'seharusnya ditolak');
  } catch (e) {
    check(pattern.test(e.message), label, e.message);
  }
}

async function cleanup() {
  if (!created.length) return;
  const ids = created.map((c) => c.id);
  const list = ids.map((id) => `'${id}'`).join(',');

  for (const c of created) {
    for (const bucket of ['ktm-private', 'market-private']) {
      try {
        const objects = await listStorage(bucket, c.id);
        const prefixes = (objects || [])
          .filter((o) => o.id)
          .map((o) => (o.name?.startsWith(c.id + '/') ? o.name : `${c.id}/${o.name}`));
        if (prefixes.length) await removeStorage(bucket, prefixes);
      } catch (e) {
        console.warn(`WARN cleanup storage ${bucket}: ${e.message}`);
      }
    }
  }

  try {
    await sql(`
      delete from public.audit where actor in (${list}) or target in (${list});
      delete from public.appeals where user_id in (${list}) or target_id in (
        select id from public.moderation where user_id in (${list}) or reviewer_id in (${list})
      );
      delete from public.reviews where user_id in (${list})
        or product_id in (select id from public.products where seller_id in (${list}))
        or order_id in (select id from public.orders where buyer_id in (${list}) or seller_id in (${list}));
      delete from public.messages where sender_id in (${list}) or recipient_id in (${list});
      delete from public.blocks where owner in (${list}) or target in (${list});
      delete from public.orders where buyer_id in (${list}) or seller_id in (${list});
      delete from public.reports where user_id in (${list});
      delete from public.moderation where user_id in (${list}) or reviewer_id in (${list});
      delete from public.products where seller_id in (${list});
      delete from public.stores where owner_id in (${list});
      delete from public.profiles where id in (${list});
    `);
  } catch (e) {
    console.warn(`WARN cleanup database: ${e.message}`);
  }

  for (const c of created) {
    try {
      await deleteUser(c.id);
    } catch (e) {
      console.warn(`WARN cleanup auth ${c.email}: ${e.message}`);
    }
  }
}

console.log(`Project: ${projectRef()}`);
console.log(`Run    : ${suffix}`);
console.log('');

try {
  // --- Accounts -----------------------------------------------------------
  const devUser = await createAccount('dev', 'E2E Developer', baseNpm + 1);
  const studentUser = await createAccount('student', 'E2E Student', baseNpm + 2);
  const sellerUser = await createAccount('seller', 'E2E Seller', baseNpm + 3);
  check(true, 'Akun uji dibuat', '3 akun');

  await setProfile(devUser.id, { role: 'developer', status: 'approved' });
  await setProfile(sellerUser.id, { role: 'seller', status: 'approved' });
  check(true, 'Role awal disiapkan', 'developer + seller');

  const dev = await login(emails.dev, password);
  const student = await login(emails.student, password);
  const seller = await login(emails.seller, password);
  check(true, 'Login ketiga akun');

  // --- Student KTM + developer verification ------------------------------
  let boot = await callFunction(student.access_token, 'bootstrap');
  check(boot.profile.status === 'pending', 'Akun mahasiswa default pending');

  await callFunction(student.access_token, 'upload_ktm', {
    photo: { mime: 'image/png', data: png1x1 },
  });
  boot = await callFunction(student.access_token, 'bootstrap');
  check(boot.profile.status === 'pending', 'KTM terunggah, menunggu verifikasi');

  let devBoot = await callFunction(dev.access_token, 'bootstrap');
  check(
    devBoot.profiles.some((p) => p.id === studentUser.id),
    'Developer melihat permintaan verifikasi',
  );

  const ktm = await callFunction(dev.access_token, 'view_ktm', { id: studentUser.id });
  check(typeof ktm.url === 'string' && ktm.url.startsWith('https://'), 'Signed URL KTM');

  await callFunction(dev.access_token, 'verify', {
    id: studentUser.id,
    next: 'approved',
    reason: 'Verifikasi E2E otomatis.',
  });
  boot = await callFunction(student.access_token, 'bootstrap');
  check(boot.profile.status === 'approved', 'Mahasiswa disetujui developer');

  // --- Seller store + product --------------------------------------------
  let storeMod = await callFunction(seller.access_token, 'store_save', {
    name: 'Toko E2E Otomatis',
    description: 'Toko sementara untuk pengujian end-to-end.',
  });
  if (storeMod.classification !== 'safe') {
    await callFunction(dev.access_token, 'moderate', { id: storeMod.id, next: 'safe' });
  }
  let sellerBoot = await callFunction(seller.access_token, 'bootstrap');
  const store = sellerBoot.stores.find((s) => s.owner_id === sellerUser.id);
  check(store?.moderation === 'safe', 'Toko disetujui');

  let productMod = await callFunction(seller.access_token, 'product_save', {
    name: 'Produk E2E Otomatis',
    description: 'Produk sementara untuk pengujian end-to-end.',
    category: 'Makanan & Minuman',
    price: 15000,
    stock: 5,
  });
  if (productMod.classification !== 'safe') {
    await callFunction(dev.access_token, 'moderate', { id: productMod.id, next: 'safe' });
  }
  sellerBoot = await callFunction(seller.access_token, 'bootstrap');
  const product = sellerBoot.my_products.find((p) => p.name === 'Produk E2E Otomatis');
  check(product?.moderation === 'safe' && product.stock === 5, 'Produk aktif, stok 5');

  // --- Buyer checkout -----------------------------------------------------
  boot = await callFunction(student.access_token, 'bootstrap');
  check(
    boot.products.some((p) => p.id === product.id),
    'Produk terlihat di katalog mahasiswa',
  );

  await callFunction(student.access_token, 'checkout', {
    cart: { [product.id]: 1 },
    pickup: 'Lobi Gedung A UIB',
    payment: 'cod',
    confirmed: true,
  });
  boot = await callFunction(student.access_token, 'bootstrap');
  let order = boot.orders.find(
    (o) => o.seller_id === sellerUser.id && o.items.some((i) => i.product_id === product.id),
  );
  check(order?.status === 'pending' && order.total === 15000, 'Checkout membuat pesanan');

  // --- Seller order lifecycle --------------------------------------------
  for (const next of ['confirmed', 'preparing', 'ready', 'completed']) {
    await callFunction(seller.access_token, 'order_status', { id: order.id, next });
  }
  sellerBoot = await callFunction(seller.access_token, 'bootstrap');
  const sellerOrder = sellerBoot.orders.find((o) => o.id === order.id);
  check(sellerOrder?.status === 'completed', 'Pesanan selesai');

  boot = await callFunction(student.access_token, 'bootstrap');
  const after = boot.products.find((p) => p.id === product.id);
  check(after?.stock === 4, 'Stok berkurang menjadi 4');

  // --- Review -------------------------------------------------------------
  let reviewMod = await callFunction(student.access_token, 'review', {
    target: product.id,
    order: order.id,
    rating: 5,
    body: 'Produk sesuai, transaksi lancar.',
  });
  if (reviewMod.classification !== 'safe') {
    await callFunction(dev.access_token, 'moderate', { id: reviewMod.id, next: 'safe' });
  }
  boot = await callFunction(student.access_token, 'bootstrap');
  check(
    boot.reviews.some((r) => r.product_id === product.id && r.rating === 5),
    'Ulasan tersimpan',
  );

  // --- Message, block, report --------------------------------------------
  const msg = await callFunction(student.access_token, 'message', {
    target: sellerUser.id,
    body: 'Halo, produk masih tersedia?',
  });
  check(msg.classification === 'safe', 'Pesan terkirim');

  sellerBoot = await callFunction(seller.access_token, 'bootstrap');
  check(
    sellerBoot.messages.some(
      (m) => m.sender_id === studentUser.id && m.body.includes('tersedia'),
    ),
    'Pesan diterima seller',
  );

  await callFunction(student.access_token, 'block', { target: sellerUser.id });
  boot = await callFunction(student.access_token, 'bootstrap');
  check(!boot.products.some((p) => p.id === product.id), 'Blokir menyembunyikan produk');

  await callFunction(student.access_token, 'unblock', { target: sellerUser.id });
  boot = await callFunction(student.access_token, 'bootstrap');
  check(boot.products.some((p) => p.id === product.id), 'Buka blokir memunculkan produk');

  await callFunction(student.access_token, 'report', {
    kind: 'product',
    target: product.id,
    reason: 'Uji laporan otomatis.',
  });
  devBoot = await callFunction(dev.access_token, 'bootstrap');
  const report = devBoot.reports.find((r) => r.reason === 'Uji laporan otomatis.');
  check(!!report, 'Laporan masuk ke developer');

  await callFunction(dev.access_token, 'resolve', { id: report.id });
  devBoot = await callFunction(dev.access_token, 'bootstrap');
  check(
    devBoot.reports.find((r) => r.id === report.id)?.status === 'closed',
    'Laporan ditutup',
  );

  // --- Authorization boundaries ------------------------------------------
  await expectError(
    'Mahasiswa tidak bisa verifikasi',
    () =>
      callFunction(student.access_token, 'verify', {
        id: studentUser.id,
        next: 'approved',
        reason: 'x',
      }),
    /developer/i,
  );
  await expectError(
    'Developer tidak bisa checkout',
    () =>
      callFunction(dev.access_token, 'checkout', {
        cart: { [product.id]: 1 },
        pickup: 'Lobi Gedung A UIB',
        payment: 'cod',
        confirmed: true,
      }),
    /tidak dapat memesan/i,
  );
  await expectError(
    'Mahasiswa tidak bisa ubah role',
    () => callFunction(student.access_token, 'set_role', { id: sellerUser.id, next: 'mahasiswa' }),
    /developer/i,
  );
} catch (e) {
  check(false, 'Alur E2E', e.message);
} finally {
  console.log('');
  console.log('Membersihkan akun dan data uji...');
  await cleanup();
}

console.log('');
console.log(failures ? `${failures} langkah gagal.` : 'Semua langkah E2E lulus.');
process.exit(failures ? 1 : 0);
