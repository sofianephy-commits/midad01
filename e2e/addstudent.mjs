// Run against a disposable local Midad instance only.
// Verifies admin direct-enrollment of a registered student into a room.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const base = process.env.BASE || 'http://localhost:8788';
assert.equal(new URL(base).hostname, 'localhost');
const password = process.env.ADMIN_PASSWORD;
assert.ok(password, 'Set the disposable local admin password');
const call = async (path, method = 'GET', body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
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
  return { token: (await must('/auth/login', 'POST', { login: name, password: pw })).token, id: user.id };
}
const teacher = await account('Teacher ', 'teacher');
const student = await account('طالب مجرب ', 'student');
const student2 = await account('طالب ثان ', 'student');
const { room } = await must('/rooms', 'POST', { name: 'غرفة التجربة' }, teacher.token);

// student starts with no rooms
assert.equal((await must('/rooms', 'GET', undefined, student.token)).rooms.length, 0, 'student has no rooms yet');

// API: admin enrolls the student, idempotently
const first = await must(`/admin/rooms/${room.id}/members`, 'POST', { userId: student.id }, admin);
assert.equal(first.added, true, 'first add');
const second = await must(`/admin/rooms/${room.id}/members`, 'POST', { userId: student.id }, admin);
assert.equal(second.added, false, 'idempotent re-add');
assert.equal((await call(`/admin/rooms/${room.id}/members`, 'POST', { userId: 'nope' }, admin)).status, 404, 'unknown user 404');
assert.equal((await call(`/admin/rooms/${room.id}/members`, 'POST', { userId: student.id }, teacher.token)).status, 403, 'teacher cannot use admin route');
assert.equal((await call(`/admin/rooms/${room.id}/members`, 'POST', { userId: student.id })).status, 401, 'anonymous rejected');

// room now appears in the student's list
const studentRooms = (await must('/rooms', 'GET', undefined, student.token)).rooms;
assert.equal(studentRooms.length, 1, 'room appears for student');
assert.equal(studentRooms[0].id, room.id);
console.log('Passed: API enrollment, idempotency, authz, student sees room');

// ---- teacher route: enroll into his OWN room only
const student3 = await account('طالب ثالث ', 'student');
const other = await account('معلم آخر ', 'teacher');
assert.equal((await must(`/rooms/${room.id}/members`, 'POST', { userId: student3.id }, teacher.token)).added, true, 'teacher adds student to own room');
assert.equal((await must(`/rooms/${room.id}/members`, 'POST', { userId: student3.id }, teacher.token)).added, false, 'teacher route idempotent');
assert.equal((await call(`/rooms/${room.id}/members`, 'POST', { userId: student3.id }, other.token)).status, 404, 'other teacher cannot add to this room');
assert.equal((await call(`/rooms/${room.id}/members`, 'POST', { userId: student3.id }, student.token)).status, 403, 'student member cannot add');
assert.equal((await call(`/rooms/${room.id}/members`, 'POST', { userId: student3.id }, student2.token)).status, 404, 'non-member student gets 404');
assert.equal((await call(`/rooms/${room.id}/members`, 'POST', { userId: teacher.id }, teacher.token)).status, 400, 'teacher target rejected');
assert.equal((await call(`/rooms/${room.id}/members`, 'POST', { userId: student3.id })).status, 401, 'anonymous rejected');
const dir = await must('/students', 'GET', undefined, teacher.token);
assert.ok(dir.users.some((u) => u.id === student3.id), 'teacher student directory lists the student');
assert.equal((await call('/students', 'GET', undefined, student2.token)).status, 403, 'students cannot read the directory');
assert.equal((await call('/students', 'GET')).status, 401, 'anonymous directory rejected');
assert.equal((await must('/rooms', 'GET', undefined, student3.token)).rooms.length, 1, 'teacher-added student sees room');
console.log('Passed: teacher-route enrollment, scoping, directory authz');

// remove him again for a clean UI pass
const { rooms: beforeUi } = await must('/rooms', 'GET', undefined, student.token);
assert.ok(beforeUi.length === 1);

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
try {
  const p = await (await browser.createBrowserContext()).newPage();
  p.on('pageerror', (err) => console.error('pageerror:', err.message));
  await p.setViewport({ width: 1280, height: 800 });
  await p.evaluateOnNewDocument((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('lang', 'ar');
  }, admin);
  await p.goto(base + '/admin');
  await p.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent.includes('غرف المعلمين')), { timeout: 10000 });
  await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('غرف المعلمين'))?.click());
  await p.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة التجربة'), { timeout: 10000 });

  // the card has an add-student button
  const hasBtn = await p.evaluate(() => [...document.querySelectorAll('.ucard .uhead button')].some((b) => b.textContent.includes('إضافة طالب')));
  assert.ok(hasBtn, 'room card has add-student button');

  await p.evaluate(() => [...document.querySelectorAll('.ucard .uhead button')].find((b) => b.textContent.includes('إضافة طالب'))?.click());
  await p.waitForSelector('.add-student-list');

  // the already-enrolled student shows as joined
  await p.waitForFunction(() => [...document.querySelectorAll('.add-student-row')].some((r) => r.textContent.includes('طالب مجرب') && r.textContent.includes('منضم')), { timeout: 5000 });

  // the other student is added from the UI
  await p.evaluate(() => [...document.querySelectorAll('.add-student-row')].find((r) => r.textContent.includes('طالب ثان'))?.querySelector('button')?.click());
  await p.waitForFunction(() => [...document.querySelectorAll('.add-student-row')].some((r) => r.textContent.includes('طالب ثان') && r.textContent.includes('منضم')), { timeout: 5000 });
  const s2rooms = (await must('/rooms', 'GET', undefined, student2.token)).rooms;
  assert.equal(s2rooms.length, 1, 'UI-added student sees room');
  assert.equal(s2rooms[0].id, room.id);
  console.log('Passed: UI add click enrolls student');

  // search filter narrows the list
  await p.type('.modal-card .search-box input', 'لا يوجد');
  await p.waitForFunction(() => document.querySelectorAll('.add-student-row').length === 0, { timeout: 5000 });
  await p.evaluate(() => {
    const el = document.querySelector('.modal-card .search-box input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await p.waitForFunction(() => document.querySelectorAll('.add-student-row').length > 0, { timeout: 5000 });
  console.log('Passed: modal lists students, joined state, search filter');

  await p.screenshot({ path: '/tmp/addstudent-modal.png' });

  // ---- teacher panel: same picker on his own room card
  const tp = await (await browser.createBrowserContext()).newPage();
  tp.on('pageerror', (err) => console.error('pageerror:', err.message));
  await tp.setViewport({ width: 1280, height: 800 });
  const student4 = await account('طالب رابع ', 'student');
  await tp.evaluateOnNewDocument((token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('lang', 'ar');
  }, teacher.token);
  await tp.goto(base + '/teacher');
  await tp.waitForFunction(() => [...document.querySelectorAll('.ucard b')].some((b) => b.textContent === 'غرفة التجربة'), { timeout: 10000 });
  await tp.click('.ucard button[aria-label="إضافة طالب"]');
  await tp.waitForSelector('.add-student-list', { timeout: 10000 });
  await tp.waitForFunction(() => [...document.querySelectorAll('.add-student-row')].some((r) => r.textContent.includes('طالب ثالث') && r.textContent.includes('منضم')), { timeout: 5000 });
  await tp.evaluate(() => [...document.querySelectorAll('.add-student-row')].find((r) => r.textContent.includes('طالب رابع'))?.querySelector('button')?.click());
  await tp.waitForFunction(() => [...document.querySelectorAll('.add-student-row')].some((r) => r.textContent.includes('طالب رابع') && r.textContent.includes('منضم')), { timeout: 5000 });
  const s4rooms = (await must('/rooms', 'GET', undefined, student4.token)).rooms;
  assert.equal(s4rooms.length, 1, 'teacher-panel-added student sees room');
  assert.equal(s4rooms[0].id, room.id);
  await tp.screenshot({ path: '/tmp/addstudent-teacher.png' });
  console.log('Passed: teacher panel add-student picker');
} finally {
  await browser.close().catch(() => {});
}
console.log('Passed: all add-student checks');
