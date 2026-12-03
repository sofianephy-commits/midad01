import puppeteer from "puppeteer-core";
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",args:["--no-sandbox"],headless:"new"});
const p=await b.newPage();await p.setViewport({width:400,height:700,isMobile:true});
await p.evaluateOnNewDocument(()=>localStorage.setItem("lang","en"));
await p.goto("http://localhost:8788/");await p.waitForSelector("form.card");
await p.type("input[autocomplete=current-password]","secret1234567890abcdefghijklmnop");await p.click(".eye");
const r=await p.evaluate(()=>{const i=document.querySelector(".pw input").getBoundingClientRect(),e=document.querySelector(".eye").getBoundingClientRect();return {inL:i.left,inR:i.right,eyeL:e.left,eyeR:e.right,pl:getComputedStyle(document.querySelector(".pw input")).paddingRight}});console.log(JSON.stringify(r));
await p.screenshot({path:"/downloads/eye-en.png"});await b.close();
