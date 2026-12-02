import { chromium } from 'playwright-core';

const base = process.env.UBEE_BASE || 'http://localhost:8000/';
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const accounts = {
  student: {
    email: process.env.UBEE_STUDENT_EMAIL,
    password: process.env.UBEE_STUDENT_PASSWORD,
  },
  developer: {
    email: process.env.UBEE_DEV_EMAIL,
    password: process.env.UBEE_DEV_PASSWORD,
  },
};
if (Object.values(accounts).some((a) => !a.email || !a.password)) {
  console.error('Set UBEE_STUDENT_EMAIL/PASSWORD dan UBEE_DEV_EMAIL/PASSWORD.');
  process.exit(1);
}

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(e.message));

async function login(who) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-go="login"]', { timeout: 15000 });
  await page.click('[data-go="login"]');
  await page.fill('#login input[name="email"]', accounts[who].email);
  await page.fill('#login input[name="password"]', accounts[who].password);
  await page.click('#login button[type="submit"]');
  await page.waitForSelector('.sidebar', { timeout: 20000 });
}

async function logout() {
  await page.click('[data-action="logout"]');
  await page.waitForSelector('[data-go="login"]', { timeout: 20000 });
}

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ' — ' + detail : ''}`);
};

try {
  await login('student');
  const studentName = await page.locator('.side-user b').innerText();
  check(studentName === 'Mahasiswa UBee', 'Login mahasiswa', studentName);
  check(await page.locator('.demo').count() === 0, 'Mode live (bukan demo)');
  check(await page.locator('[data-go="admin"]').count() === 0, 'Mahasiswa tanpa panel developer');

  await page.click('[data-go="account"]');
  await page.waitForTimeout(300);
  check(await page.locator('text=Akun saya').count() > 0, 'Halaman akun terbuka');

  // Simulate the Supabase email-confirmation redirect (#access_token=...).
  const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ubee-session')));
  const page2 = await browser.newPage();
  await page2.goto(
    `${base}#access_token=${encodeURIComponent(session.access_token)}&refresh_token=${encodeURIComponent(session.refresh_token)}&token_type=bearer&expires_in=3600`,
    { waitUntil: 'networkidle' },
  );
  await page2.waitForSelector('.sidebar', { timeout: 20000 });
  const hashName = await page2.locator('.side-user b').innerText();
  check(hashName === 'Mahasiswa UBee', 'Auto-login dari hash konfirmasi');
  check(!page2.url().includes('access_token'), 'Hash token dibersihkan');
  await page2.close();

  await logout();
  await login('developer');
  check(await page.locator('[data-go="admin"]').count() > 0, 'Login developer');
  await page.click('[data-go="admin"]');
  await page.waitForTimeout(500);
  check(await page.locator('text=Developer Dashboard').count() > 0, 'Panel developer terbuka');
  await page.click('[data-action="tab"][data-id="accounts"]');
  await page.waitForTimeout(300);
  check(await page.locator('text=Mahasiswa UBee').count() > 0, 'Daftar akun tampil');
} catch (e) {
  check(false, 'Smoke live', e.message);
} finally {
  await browser.close();
}

if (errors.length) {
  console.log('');
  console.log('Console errors:');
  for (const e of errors) console.log('  ' + e);
}
check(errors.length === 0, 'Tidak ada console error');

console.log('');
console.log(failures ? `${failures} pemeriksaan gagal.` : 'Semua pemeriksaan frontend lulus.');
process.exit(failures ? 1 : 0);
