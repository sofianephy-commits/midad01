// Run against a disposable local Midad instance only.
// Verifies room edit/delete controls: teacher edits his own room from the
// dashboard, admin edits any room from the admin panel, and permissions hold.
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
const teacher = await account('Teacher ', 'teacher');
const other = await account('Other ', 'teacher');
const { room } = await must('/rooms', 'POST', { name: 'غرفة الرياضيات' }, teacher);

// API-level permission checks
assert.equal((await call('/rooms/' + room.id, 'PATCH', { name: 'x' }, other)).status, 404, 'non-member teacher cannot patch');
assert.equal((await call('/rooms/' + room.id, 'DELETE', undefined, other)).status, 404, 'non-member teacher cannot delete');
const adminDetail = await must('/admin/rooms/' + room.id, 'GET', undefined, admin);
assert.equal(adminDetail.room.id, room.id, 'admin room detail');
assert.ok('passcode' in adminDetail.room, 'admin detail includes passcode');
assert.equal(adminDetail.room.hasPasscode, false);
const patched = await must('/admin/rooms/' + room.id, 'PATCH', { name: 'اسم من المدير' }, admin);
assert.equal(patched.room.name, 'اسم من المدير', 'admin patch works');
await must('/admin/rooms/' + room.id, 'PATCH', { name: 'غرفة الرياضيات' }, admin);

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
const open = async (token, path) => {
  const p = await (await browser.createBrowserContext()).newPage();
  p.on('pageerror', (err) => console.error('pageerror:', err.message));
  await p.setViewport({ width: 1280, height: 800 });
  await p.evaluateOnNewDocument((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('lang', 'ar');
  }, token);
  await p.goto(base + path);
  return p;
};
const clickText = (p, scope, txt) => p.evaluate((scope, txt) => {
  const els = [...document.querySelectorAll(scope + ' button')];
  const el = els.find((x) => x.textContent.trim().includes(txt));
  el?.click();
  return !!el;
}, scope, txt);

try {
  // ---- teacher edits his own room from the teacher panel
  const tp = await open(teacher, '/teacher');
  await tp.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة الرياضيات'), { timeout: 10000 });
  const cardBtns = () => tp.evaluate(() => [...document.querySelectorAll('.ucard .uhead button')].map((b) => b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent.trim()));
  assert.ok((await cardBtns()).includes('تعديل'), 'teacher card has edit button');
  assert.ok((await cardBtns()).includes('حذف'), 'teacher card has delete button');
  await tp.click('.ucard button[aria-label="تعديل"]');
  await tp.waitForSelector('.room-edit-modal input');
  await tp.waitForFunction(() => document.querySelector('.room-edit-modal input')?.value === 'غرفة الرياضيات', { timeout: 5000 });
  const replace = async (p, sel, text) => {
    await p.evaluate((sel) => {
      const el = document.querySelector(sel);
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, sel);
    await p.click(sel);
    await p.type(sel, text);
  };
  await replace(tp, '.room-edit-modal input', 'غرفة العلوم');
  await tp.type('.room-edit-modal input[placeholder]', '1234');
  await tp.evaluate(() => { const sw = document.querySelector('.room-edit-modal .switches input'); sw.click(); });
  await clickText(tp, '.room-edit-modal', 'حفظ');
  await tp.waitForFunction(() => !document.querySelector('.room-edit-modal'), { timeout: 5000 });
  await tp.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة العلوم'), { timeout: 8000 });
  const detail = await must('/rooms/' + room.id, 'GET', undefined, teacher);
  assert.equal(detail.room.name, 'غرفة العلوم');
  assert.equal(detail.room.hasPasscode, true, 'passcode saved');
  assert.equal(detail.room.passcode, '1234', 'owner sees passcode');
  assert.equal(detail.room.locked, true, 'lock switch saved');
  console.log('Passed: teacher edit button, modal prefill, save name/passcode/lock');

  // ---- admin edits the same room from the admin panel
  const ap = await open(admin, '/admin');
  await ap.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent.includes('غرف المعلمين')), { timeout: 10000 });
  assert.ok(await clickText(ap, 'body', 'غرف المعلمين'), 'rooms tab clicked');
  await ap.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة العلوم'), { timeout: 8000 });
  const adminBtns = () => ap.evaluate(() => [...document.querySelectorAll('.ucard .uhead button')].map((b) => b.textContent.trim()));
  assert.ok((await adminBtns()).some((x) => x.includes('تعديل')), 'admin card has edit button');
  assert.ok((await adminBtns()).some((x) => x.includes('حذف')), 'admin card has delete button');
  assert.ok(await clickText(ap, '.ucard', 'تعديل'), 'admin edit clicked');
  await ap.waitForSelector('.room-edit-modal input');
  await ap.waitForFunction(() => document.querySelector('.room-edit-modal input')?.value === 'غرفة العلوم', { timeout: 5000 });
  const prefCode = await ap.$eval('.room-edit-modal input[placeholder]', (e) => e.value);
  assert.equal(prefCode, '1234', 'admin modal prefills passcode');
  await replace(ap, '.room-edit-modal input', 'غرفة الفيزياء');
  await clickText(ap, '.room-edit-modal', 'حفظ');
  await ap.waitForFunction(() => !document.querySelector('.room-edit-modal'), { timeout: 5000 });
  await ap.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة الفيزياء'), { timeout: 8000 });
  console.log('Passed: admin edit button, modal prefill incl. passcode, save rename');

  await ap.screenshot({ path: '/tmp/roomedit-admin.png' });
  await tp.reload();
  await tp.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة الفيزياء'), { timeout: 10000 });
  await tp.screenshot({ path: '/tmp/roomedit-teacher.png' });
  console.log('Passed: all room edit checks');
} finally {
  await browser.close();
}
