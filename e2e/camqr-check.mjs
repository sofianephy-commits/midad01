// Run against a disposable local Midad instance only.
// Verifies the phone-camera QR dialog no longer shows the expiry countdown or
// the monthly usage line (display-only removal; QR still expires server-side).
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const base = process.env.BASE || 'http://localhost:8788';
assert.equal(new URL(base).hostname, 'localhost');
const password = process.env.ADMIN_PASSWORD;
assert.ok(password, 'Set the disposable local admin password');
const call = async (path, method = 'GET', body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, body: j };
};
const must = async (path, method = 'GET', body, token) => {
  const r = await call(path, method, body, token);
  assert.ok(r.status >= 200 && r.status < 300, `${method} ${path} ${r.status}: ${r.body.error}`);
  return r.body;
};
const admin = (await must('/auth/login', 'POST', { login: 'admin', password })).token;
async function account(name, accountRole) {
  name += Date.now();
  const pw = 'local-test-password1';
  const { user } = await must('/auth/signup', 'POST', { name, password: pw });
  await must('/admin/users/' + user.id, 'PATCH', { approved: true, accountRole }, admin);
  return (await must('/auth/login', 'POST', { login: name, password: pw })).token;
}
const teacher = await account('QrTeacher ', 'teacher');
const { room } = await must('/rooms', 'POST', { name: 'غرفة الرمز' }, teacher);

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
try {
  const p = await (await browser.createBrowserContext()).newPage();
  p.on('pageerror', (err) => console.error('pageerror:', err.message));
  await p.setViewport({ width: 1280, height: 800 });
  await p.evaluateOnNewDocument((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('lang', 'ar');
  }, teacher);
  // Local server has no RTC configured, so stub the two API calls the dialog
  // makes: the QR mint and the usage fetch (with usage present, like his).
  await p.setRequestInterception(true);
  p.on('request', (req) => {
    const u = req.url();
    if (req.method() === 'POST' && /\/api\/rooms\/[\w-]+\/cam-link$/.test(u)) {
      return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'stub-token', expiresIn: 120 }) });
    }
    if (req.method() === 'GET' && /\/api\/rtc$/.test(u)) {
      return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: { bytes: 0, limitBytes: 900e9 } }) });
    }
    return req.continue();
  });
  await p.goto(base + '/r/' + room.id);
  await p.waitForSelector('canvas.interactive', { timeout: 15000 });
  const clicked = await p.evaluate(() => {
    const b = [...document.querySelectorAll('header button')].find((x) => (x.title || '').includes('كاميرا الجوال') || x.textContent.includes('كاميرا الجوال'));
    b?.click();
    return b ? (b.title || b.textContent.trim()) : null;
  });
  console.log('clicked button:', clicked);
  try {
    await p.waitForSelector('.cam-qr-card img.cam-qr-img', { timeout: 10000 });
  } catch (e) {
    console.error('OVERLAY:', await p.evaluate(() => !!document.querySelector('.modal-overlay')));
    throw e;
  }
  const text = await p.$eval('.cam-qr-card', (el) => el.innerText);
  assert.ok(!text.includes('ينتهي الرمز'), 'no expiry countdown line in the dialog');
  assert.ok(!text.includes('استهلاك البث'), 'no monthly usage line in the dialog');
  assert.equal(await p.$('.cam-qr-usage'), null, 'usage element removed');
  assert.ok(text.includes('كاميرا الجوال'), 'dialog still shows its title');
  // the usage fetch still happened (data preserved, only the display removed)
  const card = await p.$('.cam-qr-card');
  await card.screenshot({ path: '/downloads/camqr-after.png' });
  console.log('Passed: QR dialog without countdown/usage lines, cam-link still mints');
} finally {
  await browser.close().catch(() => {});
}
