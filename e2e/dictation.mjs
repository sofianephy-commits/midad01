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
  assert.equal(await viewer.$('.dictation-toolbar, .dictation-frame'), null);
  // Word-like typing: no frame, outline or shadow around the editor.
  assert.equal(await host.$('.dictation-frame'), null);
  assert.equal(await host.$eval(editor, (e) => getComputedStyle(e).outlineStyle), 'none');
  assert.equal(await host.$eval(editor, (e) => getComputedStyle(e).boxShadow), 'none');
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
  // No language toggle: the toolbar exposes only the mic, always ar-SA.
  assert.equal(await host.$$eval('.dictation-toolbar button', (b) => b.length), 1);
  await host.click(mic);
  assert.equal(await host.evaluate(() => window.mockSpeech.lang), 'ar-SA');
  await emit([['Welcome', true], ['everyone', false]]);
  await seen('مرحباً بكم في درس اليوم! Welcome everyone');
  await host.mouse.click(660, 420);
  await host.waitForSelector(mic, { hidden: true });
  assert.equal(await host.evaluate(() => window.mockSpeech.aborted), true);
  await host.mouse.click(417, 316);
  await host.waitForSelector('.textbox-frame', { timeout: 5000 });
  await host.mouse.click(417, 316);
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

  // Word-style text box frame on the committed text: continuous border and
  // eight circular handles; dragging an edge resizes width and rewraps.
  await host.keyboard.press('Escape');
  await host.waitForSelector(editor, { hidden: true });
  const cnv = await (await host.$('canvas.interactive')).boundingBox();
  const lastText = () => viewer.evaluate(() => window.seen.filter((x) => x.type === 'text').at(-1));
  const tel = await lastText();
  await host.mouse.click(cnv.x + tel.x + tel.width / 2, cnv.y + tel.y + tel.height / 2);
  await host.waitForSelector('.textbox-frame');
  assert.equal(await host.$$eval('.textbox-frame-handle', (h) => h.length), 8);
  assert.equal(await host.$eval('.textbox-frame-handle', (e) => getComputedStyle(e).borderRadius), '50%');
  assert.equal(await host.$('.dictation-frame'), null);
  assert.equal(await host.$('.dictation-frame-handle'), null);
  const fsBefore = tel.fontSize;
  const eb = await (await host.$('.textbox-frame-handle[data-handle="e"]')).boundingBox();
  await host.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
  await host.mouse.down();
  await host.mouse.move(eb.x - 170, eb.y + eb.height / 2, { steps: 8 });
  await host.mouse.up();
  await viewer.waitForFunction((w) => {
    const t = window.seen.filter((x) => x.type === 'text').at(-1);
    return t && t.width < w - 100 && (t.text || '').includes('\n');
  }, { timeout: 5000 }, tel.width);
  assert.equal((await lastText()).fontSize, fsBefore, 'width resize rewraps, font size unchanged');
  // The custom dimensions persist: deselect, wait, reselect — the frame keeps
  // the resized width and the wrapped layout (Excalidraw autoResize is off).
  // Let the drag's final scene update + broadcast settle before recording the
  // resized width (the last pointermove patch can land after mouse.up).
  await new Promise((r) => setTimeout(r, 900));
  const wResized = (await lastText()).width;
  await host.mouse.click(cnv.x + 40, cnv.y + 400);
  await host.waitForSelector('.textbox-frame', { hidden: true });
  await new Promise((r) => setTimeout(r, 800));
  const t2 = await lastText();
  assert.ok(Math.abs(t2.width - wResized) < 2, `deselect keeps resized width (${Math.round(t2.width)} vs ${Math.round(wResized)})`);
  const cnv2 = await (await host.$('canvas.interactive')).boundingBox();
  await host.mouse.click(cnv2.x + t2.x + t2.width / 2, cnv2.y + t2.y + t2.height / 2);
  await host.waitForSelector('.textbox-frame');
  await new Promise((r) => setTimeout(r, 600));
  const t3 = await lastText();
  assert.ok(Math.abs(t3.width - wResized) < 2, `reselect keeps resized width (${Math.round(t3.width)} vs ${Math.round(wResized)})`);
  assert.ok((t3.text || '').includes('\n'), 'reselect keeps the wrapped layout');
  assert.equal(t3.autoResize, false, 'resized box stays manual (autoResize off)');
  // Delete removes the element as a tombstone.
  await host.waitForSelector('.textbox-frame');
  await host.keyboard.press('Delete');
  await viewer.waitForFunction(() => window.seen.filter((x) => x.type === 'text').at(-1)?.isDeleted === true, { timeout: 5000 });
  await host.waitForSelector('.textbox-frame', { hidden: true });
  console.log('Passed: Arabic interim and final, student sync without controls, no frame or outline while typing, stop and edit, mic-only toolbar stays ar-SA, finalize and reopen, results-reset keeps text, Word-style frame select/rewrap-resize/delete');
} finally {
  await browser.close();
}
