import puppeteer from "puppeteer-core";
const b=await puppeteer.launch({executablePath:"/usr/bin/google-chrome",args:["--no-sandbox"],headless:"new"});
const p=await b.newPage();await p.setViewport({width:400,height:700,isMobile:true});
await p.goto("http://localhost:8788/");await p.waitForSelector("form.card");
await p.type("input[autocomplete=current-password]","secret123");
const t1=await p.$eval(".pw input",e=>e.type);await p.click(".eye");
const t2=await p.$eval(".pw input",e=>e.type);console.log(t1,t2);
await p.screenshot({path:"/downloads/eye.png"});await b.close();
