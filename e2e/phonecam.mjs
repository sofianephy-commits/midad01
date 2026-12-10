// Run against a disposable local Midad instance only.
// Covers the phone-camera feature's locally testable surface: cam-link
// permission gating (no RTC configured locally, so minting fails with 503
// after the permission checks), one-time token rejection, and cam-tile
// geometry sync over the room websocket including late-joiner init state.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
const base = process.env.BASE || 'http://localhost:8788';
assert.equal(new URL(base).hostname, 'localhost');
const password = process.env.ADMIN_PASSWORD;
assert.ok(password, 'Set the disposable local admin password');
const call = async (path, method = 'GET', body, token) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};
const admin = (await call('/auth/login', 'POST', { login: 'admin', password })).j.token;
assert.ok(admin);
async function account(name, accountRole) {
  name += Date.now();
  const pw = 'local-test-password1';
  const { j } = await call('/auth/signup', 'POST', { name, password: pw });
  await call('/admin/users/' + j.user.id, 'PATCH', { approved: true, accountRole }, admin);
  return (await call('/auth/login', 'POST', { login: name, password: pw })).j.token;
}
const teacher = await account('CamTeacher ', 'teacher');
const student = await account('CamStudent ', 'student');
const outsider = await account('CamOutsider ', 'student');
const { j: roomJ } = await call('/rooms', 'POST', { name: 'Phone cam demo' }, teacher);
const roomId = roomJ.room.id;
const { j: roomInfo } = await call('/rooms/' + roomId, 'GET', undefined, teacher);
await call('/join/' + roomInfo.room.inviteToken, 'POST', {}, student);

// --- HTTP gating (no RTC locally: minting passes auth checks, then 503)
assert.equal((await call('/rooms/' + roomId + '/cam-link', 'POST', {}, teacher)).status, 503, 'teacher mint reaches rtc check');
assert.equal((await call('/rooms/' + roomId + '/cam-link', 'POST', {}, student)).status, 403, 'student mint forbidden');
assert.equal((await call('/rooms/' + roomId + '/cam-link', 'POST', {}, outsider)).status, 404, 'outsider mint not found');
assert.equal((await call('/rooms/' + roomId + '/cam-link', 'DELETE', undefined, teacher)).status, 200, 'teacher stop ok');
assert.equal((await call('/rooms/' + roomId + '/cam-link', 'DELETE', undefined, student)).status, 403, 'student stop forbidden');
// --- companion endpoints reject unknown tokens
assert.equal((await call('/cam/nope/session', 'POST')).status, 410, 'unknown session token rejected');
assert.equal((await call('/cam/nope/tracks/new', 'POST', {})).status, 410, 'unknown tracks token rejected');
assert.equal((await call('/cam/nope/renegotiate', 'PUT', {})).status, 410, 'unknown renegotiate token rejected');
assert.equal((await call('/cam/nope/close', 'PUT')).status, 200, 'close is idempotent');
// --- companion page renders without login
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], headless: true });
try {
  const camPage = await browser.newPage();
  camPage.on('pageerror', (err) => console.error('campage:', err.message));
  await camPage.goto(base + '/cam/some-invalid-token', { waitUntil: 'networkidle0' });
  await camPage.waitForSelector('.phonecam', { timeout: 8000 });
  assert.ok(await camPage.$('.phonecam-go'), 'companion page shows start button without login');

  // --- cam-tile websocket sync: teacher moves tile, student receives; student send denied
  async function openRoom(token, tag) {
    const p = await (await browser.createBrowserContext()).newPage();
    p.on('pageerror', (err) => console.error(tag, err.message));
    await p.setViewport({ width: 1280, height: 800 });
    await p.evaluateOnNewDocument((token) => {
      localStorage.setItem('lang', 'ar');
      localStorage.setItem('token', token);
      window.socks = [];
      window.camMsgs = [];
      window.deniedMsgs = [];
      window.initMsg = null;
      const NativeSocket = WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(...args) {
          super(...args);
          window.socks.push(this);
          this.addEventListener('message', ({ data }) => {
            const msg = JSON.parse(data);
            if (msg.t === 'cam-tile') window.camMsgs.push(msg.tile);
            if (msg.t === 'denied') window.deniedMsgs.push(msg.what);
            if (msg.t === 'init') window.initMsg = msg;
          });
        }
      };
    }, token);
    await p.goto(base + '/r/' + roomId, { waitUntil: 'networkidle0' });
    await p.waitForSelector('.excalidraw', { timeout: 15000 });
    await p.waitForFunction(() => window.initMsg !== null, { timeout: 8000 });
    return p;
  }
  const tPage = await openRoom(teacher, 'teacher');
  const sPage = await openRoom(student, 'student');

  await tPage.evaluate(() => window.socks[0].send(JSON.stringify({ t: 'cam-tile', tile: { x: 0.1, y: 0.12, w: 0.3, h: 0.35 } })));
  await sPage.waitForFunction(() => window.camMsgs.length > 0, { timeout: 5000 });
  const got = await sPage.evaluate(() => window.camMsgs[0]);
  assert.equal(got.w, 0.3, 'student receives tile width');
  assert.ok(Math.abs(got.x - 0.1) < 1e-6, 'student receives tile x');

  // teacher page also receives the broadcast (authoritative stored tile)
  await tPage.waitForFunction(() => window.camMsgs.length > 0, { timeout: 5000 });

  // late joiner gets the stored tile in init
  const late = await account('CamLate ', 'student');
  await call('/join/' + roomInfo.room.inviteToken, 'POST', {}, late);
  const lPage = await openRoom(late, 'late');
  const initTile = await lPage.evaluate(() => window.initMsg.camTile);
  assert.ok(initTile && Math.abs(initTile.x - 0.1) < 1e-6 && initTile.w === 0.3, 'late joiner init carries tile');

  // student cannot move the tile
  await sPage.evaluate(() => window.socks[0].send(JSON.stringify({ t: 'cam-tile', tile: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } })));
  await sPage.waitForFunction(() => window.deniedMsgs.includes('manage'), { timeout: 5000 });

  // clamping: out-of-range geometry is normalized server-side
  await tPage.evaluate(() => window.socks[0].send(JSON.stringify({ t: 'cam-tile', tile: { x: 5, y: -3, w: 4, h: 0.001 } })));
  await tPage.waitForFunction(() => window.camMsgs.length >= 2, { timeout: 5000 });
  const clamped = (await tPage.evaluate(() => window.camMsgs))[1];
  assert.ok(clamped.w <= 0.9 && clamped.w >= 0.12 && clamped.h >= 0.12, 'geometry clamped');
  assert.ok(clamped.x >= 0 && clamped.y >= 0 && clamped.x + clamped.w <= 1.0001 && clamped.y + clamped.h <= 1.0001, 'geometry inside stage');

  // teacher hides the tile
  await tPage.evaluate(() => window.socks[0].send(JSON.stringify({ t: 'cam-tile', tile: null })));
  await sPage.waitForFunction(() => window.camMsgs.length >= 2 && window.camMsgs[window.camMsgs.length - 1] === null, { timeout: 5000 });

  console.log('phonecam e2e: all assertions passed');
} finally {
  await browser.close();
}
