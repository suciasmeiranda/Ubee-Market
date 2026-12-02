// Browser flow test: product -> cart -> checkout -> order.
// Creates a temporary seller/product, drives the UI as the student, then cleans up.
// Requires: npm install playwright-core --no-save
// Env: UBEE_STUDENT_EMAIL, UBEE_STUDENT_PASSWORD
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright-core';
import {
  callFunction,
  createConfirmedUser,
  deleteUser,
  login,
  projectRef,
  rest,
  sql,
} from './lib.mjs';

const base = process.env.UBEE_BASE || 'http://localhost:8000/';
const chrome =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const studentEmail = process.env.UBEE_STUDENT_EMAIL;
const studentPassword = process.env.UBEE_STUDENT_PASSWORD;
if (!studentEmail || !studentPassword) {
  console.error('Set UBEE_STUDENT_EMAIL dan UBEE_STUDENT_PASSWORD.');
  process.exit(1);
}

const suffix = Date.now().toString(36);
const sellerEmail = `ui-seller-${suffix}@ubee.test`;
const sellerPassword = `Ubee-${randomBytes(8).toString('base64url')}!7`;
const sellerNpm = String(Number(String(Date.now()).slice(-7)) * 1000 + 7);
const productName = `Produk UI Otomatis ${suffix}`;

let seller = null;
let store = null;
let product = null;
let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

async function cleanup() {
  if (seller) {
    try {
      await sql(`
        delete from public.audit where actor = '${seller.id}' or target = '${seller.id}';
        delete from public.reviews where product_id in (select id from public.products where seller_id = '${seller.id}');
        delete from public.messages where sender_id = '${seller.id}' or recipient_id = '${seller.id}';
        delete from public.blocks where owner = '${seller.id}' or target = '${seller.id}';
        delete from public.orders where seller_id = '${seller.id}';
        delete from public.reports where user_id = '${seller.id}';
        delete from public.moderation where user_id = '${seller.id}';
        delete from public.products where seller_id = '${seller.id}';
        delete from public.stores where owner_id = '${seller.id}';
        delete from public.profiles where id = '${seller.id}';
      `);
    } catch (e) {
      console.warn('WARN cleanup db:', e.message);
    }
    try {
      await deleteUser(seller.id);
    } catch (e) {
      console.warn('WARN cleanup auth:', e.message);
    }
  }
}

try {
  seller = await createConfirmedUser({
    email: sellerEmail,
    password: sellerPassword,
    name: 'Seller UI Otomatis',
    npm: sellerNpm,
    program: 'Manajemen',
  });

  for (let i = 0; i < 20; i++) {
    const rows = await rest(`profiles?select=id&id=eq.${seller.id}`);
    if (rows.length) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await rest(`profiles?id=eq.${seller.id}`, {
    method: 'PATCH',
    body: { role: 'seller', status: 'approved' },
  });

  const sellerSession = await login(sellerEmail, sellerPassword);
  await callFunction(sellerSession.access_token, 'store_save', {
    name: 'Toko UI Otomatis',
    description: 'Toko sementara untuk pengujian UI.',
  });
  let boot = await callFunction(sellerSession.access_token, 'bootstrap');
  store = boot.stores.find((s) => s.owner_id === seller.id);

  await callFunction(sellerSession.access_token, 'product_save', {
    name: productName,
    description: 'Produk sementara untuk pengujian alur UI.',
    category: 'Makanan & Minuman',
    price: 12000,
    stock: 3,
  });
  boot = await callFunction(sellerSession.access_token, 'bootstrap');
  product = boot.my_products.find((p) => p.name === productName);

  // The keyword fallback may flag the store/product; force safe for this UI test.
  await rest(`stores?id=eq.${store.id}`, { method: 'PATCH', body: { moderation: 'safe' } });
  await rest(`products?id=eq.${product.id}`, { method: 'PATCH', body: { moderation: 'safe' } });

  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-go="login"]');
    await page.click('[data-go="login"]');
    await page.fill('#login input[name="email"]', studentEmail);
    await page.fill('#login input[name="password"]', studentPassword);
    await page.click('#login button[type="submit"]');
    await page.waitForSelector('.sidebar', { timeout: 20000 });

    await page.waitForSelector(`text=${productName}`, { timeout: 10000 });
    check(true, 'Produk tampil di beranda');

    await page
      .locator(`.product:has-text("${productName}") button[data-action="add"]`)
      .click();
    await page.waitForTimeout(400);
    const count = await page.locator('.cart-count').innerText();
    check(count.trim() === '1', 'Tambah ke keranjang', count.trim());

    await page.click('[data-go="cart"]');
    await page.waitForSelector('text=Keranjang belanja');
    await page.click('[data-action="checkout"]');
    await page.waitForSelector('#checkout');
    await page.fill('#checkout input[name="pickup"]', 'Lobi Perpustakaan UIB');
    await page.check('#checkout input[type="checkbox"]');
    await page.click('#checkout button[type="submit"]');

    await page.waitForSelector('text=Pesanan saya', { timeout: 20000 });
    check(await page.locator(`text=${productName}`).count() > 0, 'Pesanan dibuat dari UI');
    check(await page.locator('text=Menunggu Konfirmasi').count() > 0, 'Status pesanan pending');
  } finally {
    await browser.close();
  }

  check(errors.length === 0, 'Tidak ada console error', errors.join(' | '));
} catch (e) {
  check(false, 'Alur UI', e.message);
} finally {
  console.log('');
  console.log('Membersihkan data uji UI...');
  await cleanup();
}

console.log('');
console.log(`Project: ${projectRef()}`);
console.log(failures ? `${failures} langkah gagal.` : 'Semua langkah UI lulus.');
process.exit(failures ? 1 : 0);
