import puppeteer from "puppeteer-core";
const base = process.env.BASE || "http://localhost:8788", AP = process.env.ADMIN_PW, LANG = process.env.LANG_UI || "ar";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => console.log(c ? "PASS" : "FAIL", m);
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
const mk = async () => { const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 400, height: 800, isMobile: true, hasTouch: true }); await p.evaluateOnNewDocument((l) => localStorage.setItem("lang", l), LANG); return p; };
const toasts = (p) => p.evaluate(() => [...document.querySelectorAll(".ui-toast .ui-msg")].map((e) => e.textContent));
const clickText = (p, txt) => p.evaluate((t) => { const e = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(t)); e?.click(); return !!e; }, txt);
const form = async (p, name, pw, submitIdx = 0) => { await p.type("form.card input", name); await p.type("form.card input[type=password]", pw); await p.click("form.card button.primary"); await sleep(900); };
const S = "طالب" + Date.now();
// student signs up
const st = await mk(); await st.goto(base + "/"); await st.waitForSelector("form.card");
await clickText(st, LANG === "ar" ? "إنشاء حساب" : "Sign up"); await sleep(300); await form(st, S, "password123");
console.log("signup ->", await toasts(st)); ok((await toasts(st)).some((x) => /موافقة المدير|admin to approve/.test(x)), "signup shows pending message");
await st.screenshot({ path: "/tmp/ad-signup.png" });
// pending login rejected
await st.type("form.card input", S); await st.type("form.card input[type=password]", "password123"); await st.click("form.card button.primary"); await sleep(900);
console.log("pending login ->", await toasts(st)); ok((await toasts(st)).some((x) => /بانتظار موافقة المدير|waiting for admin approval/.test(x)), "pending login blocked with message");
// admin logs in
const ad = await mk(); await ad.goto(base + "/"); await ad.waitForSelector("form.card"); await form(ad, "admin", AP);
await ad.waitForSelector(".wrap"); await sleep(800);
console.log("admin dash buttons:", await ad.evaluate(() => [...document.querySelectorAll(".top button")].map((x) => x.textContent.trim())));
await ad.screenshot({ path: "/tmp/ad-dash.png" });
await clickText(ad, LANG === "ar" ? "لوحة التحكم" : "Admin panel"); await ad.waitForSelector(".admin"); await sleep(800);
await ad.screenshot({ path: "/tmp/ad-pending.png" });
ok(await ad.evaluate((s) => document.body.innerText.includes(s), S), "pending student listed in panel");
await clickText(ad, LANG === "ar" ? "موافقة" : "Approve"); await sleep(1000);
console.log("approve ->", await toasts(ad));
// student logs in now
await st.evaluate(() => (document.querySelector("form.card input").value = "")); 
await st.reload(); await st.waitForSelector("form.card"); await form(st, S, "password123"); await st.waitForSelector(".wrap", { timeout: 8000 });
ok(await st.evaluate(() => !!document.querySelector(".roomitem, .wrap")), "approved student logged in");
ok(await st.evaluate(() => ![...document.querySelectorAll("button")].some((x) => /لوحة التحكم|Admin panel/.test(x.textContent))), "student has no admin button");
// student creates room so permissions show
await st.type("input.grow", "Math"); await st.keyboard.press("Enter"); await sleep(1500);
// admin members tab
await clickText(ad, LANG === "ar" ? "الأعضاء" : "Members"); await sleep(500);
await ad.evaluate(() => [...document.querySelectorAll(".ucard")].find((c) => c.innerText.includes("طالب"))?.querySelectorAll("button")); 
await ad.evaluate((lbl) => { for (const c of document.querySelectorAll(".ucard")) { if (c.querySelector("b")?.textContent.startsWith("طالب")) [...c.querySelectorAll("button")].find((x) => x.textContent.includes(lbl))?.click(); } }, LANG === "ar" ? "صلاحيات السبورة" : "Board permissions");
await sleep(800); await ad.screenshot({ path: "/tmp/ad-members.png", fullPage: true });
ok(await ad.evaluate(() => document.querySelectorAll(".chip.on").length > 5), "member board permissions shown");
await clickText(ad, LANG === "ar" ? "الصلاحيات حسب الدور" : "Role permissions"); await sleep(500); await ad.screenshot({ path: "/tmp/ad-matrix.png", fullPage: true });
ok(await ad.evaluate(() => document.querySelectorAll("table.matrix tbody tr").length >= 14), "role matrix shown");
// rename via UI
await clickText(ad, LANG === "ar" ? "الأعضاء" : "Members"); await sleep(400);
await ad.evaluate((lbl) => { for (const c of document.querySelectorAll(".ucard")) if (c.querySelector("b")?.textContent.startsWith("طالب")) [...c.querySelectorAll("button")].find((x) => x.textContent.includes(lbl))?.click(); }, LANG === "ar" ? "تغيير الاسم" : "Rename");
await ad.waitForSelector(".ui-dialog input"); await ad.$eval(".ui-dialog input", (e) => (e.value = "")); await ad.type(".ui-dialog input", S + "x"); await ad.keyboard.press("Enter"); await sleep(1000);
ok(await ad.evaluate((s) => document.body.innerText.includes(s + "x"), S), "rename works from panel");
await b.close();
