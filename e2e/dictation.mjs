// Run against a disposable local Midad instance only.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const base = process.env.BASE || 'http://localhost:8788';
assert.equal(new URL(base).hostname, 'localhost');
const password = process.env.ADMIN_PASSWORD;
assert.ok(password, 'Set the disposable local admin password');
const call = async (path, method = 'GET', body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${path} ${r.status}: ${j.error}`);
  return j;
};
const admin = (await call('/auth/login', 'POST', { login: 'admin', password })).token;
async function account(name, accountRole) {
  name += Date.now();
  const pw = 'local-test-password1';
  const { user } = await call('/auth/signup', 'POST', { name, password: pw });
  await call('/admin/users/' + user.id, 'PATCH', { approved: true, accountRole }, admin);
  return (await call('/auth/login', 'POST', { login: name, password: pw })).token;
}
const teacher = await account('Teacher ', 'teacher');
const student = await account('Student ', 'student');
const { room } = await call('/rooms', 'POST', { name: 'Live dictation demo' }, teacher);
const { inviteToken } = (await call('/rooms/' + room.id, 'GET', undefined, teacher)).room;
await call('/join/' + inviteToken, 'POST', {}, student);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true });
try {
  async function open(token, mock) {
    const p = await (await browser.createBrowserContext()).newPage();
    p.on('pageerror', (err) => console.error(err.message));
    await p.setViewport({ width: 1280, height: 800 });
    await p.evaluateOnNewDocument((token, mock) => {
      localStorage.setItem('token', token);
      localStorage.setItem('lang', 'ar');
      window.seen = [];
      const NativeSocket = WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({ data }) => {
            const msg = JSON.parse(data);
            if (msg.t === 'scene') window.seen.push(...msg.elements);
          });
        }
      };
      if (mock) {
        window.SpeechRecognition = class {
          start() { window.mockSpeech = this; }
          abort() { this.aborted = true; }
        };
      }
    }, token, mock);
    await p.goto(base + '/r/' + room.id);
    await p.waitForSelector('canvas.interactive');
    return p;
  }
  const host = await open(teacher, true);
  const viewer = await open(student, false);
  const editor = 'textarea.excalidraw-wysiwyg';
  const mic = '.dictation-toolbar button:first-child';
  const lang = '.dictation-toolbar button:nth-child(2)';
  const emit = (results) => host.evaluate((results) => {
    const items = results.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }));
    window.mockSpeech.onresult?.({ results: items });
  }, results);
  const seen = (text) => viewer.waitForFunction((text) => window.seen.at(-1)?.text === text, { timeout: 5000 }, text);
  const value = (text) => host.waitForFunction((s, text) => document.querySelector(s)?.value === text, { timeout: 5000 }, editor, text);
  await host.waitForSelector('.top-draw-tools:not(.is-frozen)');
  await host.click('.top-draw-tools button:has(svg.lucide-type)');
  await host.mouse.click(345, 305);
  await host.waitForSelector(mic);
  await host.click(mic);
  assert.equal(await host.evaluate(() => window.mockSpeech.lang), 'ar-SA');
  await emit([['مرحبا', false]]);
  await seen('مرحبا');
  await emit([['مرحبا بكم في درس اليوم', false]]);
  await seen('مرحبا بكم في درس اليوم');
  await value('مرحبا بكم في درس اليوم');
  assert.equal(await viewer.$('.dictation-toolbar, .dictation-editor'), null);
  if (process.env.SCREENSHOTS) {
    await host.mouse.move(700, 440);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await host.screenshot({ path: '/downloads/najh-dictation-teacher.png' });
    await viewer.screenshot({ path: '/downloads/najh-dictation-student.png' });
  }
  await emit([['مرحباً بكم في درس اليوم', true]]);
  await seen('مرحباً بكم في درس اليوم');
  await host.click(mic);
  assert.equal(await host.evaluate(() => window.mockSpeech.aborted), true);
  await emit([['late result', true]]);
  await value('مرحباً بكم في درس اليوم');
  await host.keyboard.press('End');
  await host.keyboard.type('!');
  await seen('مرحباً بكم في درس اليوم!');
  await host.click(lang);
  await host.click(mic);
  assert.equal(await host.evaluate(() => window.mockSpeech.lang), 'en-US');
  await emit([['Welcome', true], ['everyone', false]]);
  await seen('مرحباً بكم في درس اليوم! Welcome everyone');
  await host.mouse.click(660, 420);
  await host.waitForSelector(mic, { hidden: true });
  assert.equal(await host.evaluate(() => window.mockSpeech.aborted), true);
  await host.mouse.click(417, 316);
  await host.keyboard.press('Enter');
  await host.waitForSelector(editor, { timeout: 5000 });
  await value('مرحباً بكم في درس اليوم! Welcome everyone');
  const ids = await viewer.evaluate(() => [...new Set(window.seen.filter((e) => e.type === 'text').map((e) => e.id))]);
  assert.equal(ids.length, 1, 'Dictation updates the existing text element instead of appending duplicates');
  await host.click(mic);
  await host.evaluate(() => window.mockSpeech.onerror({ error: 'not-allowed' }));
  await host.waitForSelector('.dictation-notice');
  assert.equal(await host.$eval(mic, (e) => e.getAttribute('aria-pressed')), 'false');

  // Regression: Chrome resets the SpeechRecognition results list mid-session
  // after a pause. Previously written text must never disappear.
  await host.click(mic);
  await emit([['Now', true]]);
  await value('مرحباً بكم في درس اليوم! Welcome everyone Now');
  await emit([['reset phrase', false]]);
  await value('مرحباً بكم في درس اليوم! Welcome everyone Now reset phrase');
  await seen('مرحباً بكم في درس اليوم! Welcome everyone Now reset phrase');
  await emit([['reset phrase', true]]);
  await value('مرحباً بكم في درس اليوم! Welcome everyone Now reset phrase');
  await host.click(mic);

  // Resizable frame: dragging the edge narrows the width and the text wraps.
  await host.waitForSelector('.dictation-frame-handle');
  const hb = await (await host.$('.dictation-frame-handle')).boundingBox();
  await host.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await host.mouse.down();
  await host.mouse.move(hb.x - 160, hb.y + hb.height / 2, { steps: 6 });
  await host.mouse.up();
  await host.waitForFunction((s) => {
    const v = document.querySelector(s)?.value || '';
    return v.includes('\n') && v.replace(/\n/g, ' ').replace(/  +/g, ' ').startsWith('مرحباً بكم في درس اليوم!');
  }, { timeout: 5000 }, editor);
  await viewer.waitForFunction(() => (window.seen.at(-1)?.text || '').includes('\n'), { timeout: 5000 });
  console.log('Passed: Arabic interim and final, student sync without controls, stop and edit, English resume, finalize and reopen, results-reset keeps text, frame drag wraps');
} finally {
  await browser.close();
}
