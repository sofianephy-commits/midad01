// Run against a disposable local Midad instance only.
// Verifies the crowded-toolbar fix: the participants-count button is gone from
// the teacher's board header, students still have it, and the side المشاركون
// panel keeps the participant info. Captures a teacher-header screenshot.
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
const teacher = await account('ToolbarTeacher ', 'teacher');
const student = await account('ToolbarStudent ', 'student');
const { room } = await must('/rooms', 'POST', { name: 'غرفة الشريط' }, teacher);
const { inviteToken } = (await must('/rooms/' + room.id, 'GET', undefined, teacher)).room;
await must('/join/' + inviteToken, 'POST', {}, student);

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

try {
  const tp = await open(teacher, '/r/' + room.id);
  try {
    await tp.waitForSelector('canvas.interactive', { timeout: 15000 });
  } catch (e) {
    console.error('URL:', tp.url());
    console.error('BODY:', (await tp.evaluate(() => document.body.innerText)).slice(0, 300));
    throw e;
  }
  await tp.waitForSelector('aside.side:not(.closed)', { timeout: 15000 });
  const sp = await open(student, '/r/' + room.id);
  try {
    await sp.waitForSelector('canvas.interactive', { timeout: 15000 });
  } catch (e) {
    console.error('STUDENT URL:', sp.url());
    console.error('STUDENT BODY:', (await sp.evaluate(() => document.body.innerText)).slice(0, 300));
    throw e;
  }

  const headerHasParticipantsBtn = (p) => p.evaluate(() =>
    [...document.querySelectorAll('header button')].some((b) => b.title === 'المشاركون'));
  assert.equal(await headerHasParticipantsBtn(tp), false, 'teacher header has no participants button');
  assert.equal(await headerHasParticipantsBtn(sp), true, 'student header still has the participants button');

  // side panel still shows participants info with the live count
  const panel = await tp.evaluate(() => {
    const tab = [...document.querySelectorAll('aside.side .side-tabs button')].find((b) => b.textContent.includes('المشاركون'));
    return tab ? tab.textContent.trim() : null;
  });
  assert.ok(panel && /المشاركون\s*\(\d+\)/.test(panel), 'side panel keeps participants tab with count: ' + panel);

  const header = await tp.$('header');
  await header.screenshot({ path: '/downloads/toolbar-teacher.png' });
  console.log('Passed: teacher toolbar without participants button, student keeps it, side panel intact');
} finally {
  await browser.close();
}
