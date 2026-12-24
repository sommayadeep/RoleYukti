import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from "node:os";
import assert from "node:assert/strict";
export async function checkBrowser(base,session){
const browser=spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--user-data-dir='+mkdtempSync(tmpdir()+"/ry-headless-"),'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const pending=new Map(); let id=0, buffer='';
browser.stdio[4].on('data',data=>{
 const messages=(buffer+data.toString()).split('\0');
 buffer=messages.pop();
 for(const line of messages){const msg=JSON.parse(line);pending.get(msg.id)?.(msg.result)}
});
const call=(method,params={},sessionId)=>new Promise(resolve=>{
 pending.set(++id,resolve);
 browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
});
const timeout=setTimeout(()=>browser.kill(),80000);
try{
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 await call("Network.setCookie",{name:"sb-127-auth-token",value:session,url:base},sessionId);
 for(const width of [320,375,390,430,768,1024,1440]){
 await call('Emulation.setDeviceMetricsOverride',{width,height:860,deviceScaleFactor:1,mobile:width<600},sessionId);
 await call('Page.navigate',{url:base},sessionId);
 await new Promise(resolve=>setTimeout(resolve,1200));
 const evaluate=async expression=>(await call("Runtime.evaluate",{expression,returnByValue:true},sessionId)).result.value;
 const tabs=await evaluate("document.querySelectorAll('nav button').length");
 console.log("Browser",width,tabs,"tabs");
 assert.equal(tabs,6);
 for(let i=0;i<tabs;i++){
   await evaluate("document.querySelectorAll('nav button')["+i+"].click()");
   await new Promise(resolve=>setTimeout(resolve,170));
   const info=await evaluate("[document.querySelector('h1').textContent,innerWidth,document.documentElement.scrollWidth]");
   if(info[0]==="GitHub Intelligence"){
     await new Promise(resolve=>setTimeout(resolve,350));
     if(process.env.CAPTURE_DIR){
       const png=await call("Page.captureScreenshot",{format:"png"},sessionId);
       (await import("node:fs")).writeFileSync(process.env.CAPTURE_DIR+"/github"+width+".png",Buffer.from(png.data,"base64"));
     }
     const click=async selector=>{
       await evaluate("document.querySelector("+JSON.stringify(selector)+").click()");
       await new Promise(resolve=>setTimeout(resolve,80));
     };
     assert.equal(await evaluate("document.querySelector('.gh-status').textContent"),"Connected");
     assert.ok(await evaluate("!document.querySelector('.gh-sheet')"));
     assert.ok(await evaluate("document.querySelector('.project-row').getBoundingClientRect().top < 650"));
     await click(".repo-footer button:first-child");
     assert.equal(await evaluate("document.querySelectorAll('.project-row').length"),36);
     await click(".gh-tabs button:nth-child(2)");
     assert.equal(await evaluate("document.querySelectorAll('.project-row svg.lucide-lock-keyhole').length"),0);
     await click(".gh-tabs button:last-child");
     assert.equal(await evaluate("document.querySelectorAll('.project-row').length"),1);
     await click(".project-row summary");
     assert.equal(await evaluate("document.documentElement.scrollWidth"),width);
     await click(".gh-tabs button:first-child");
     await click(".repo-heading button:first-of-type");
     await call("Input.insertText",{text:"Detailed-Project"},sessionId);
     await new Promise(resolve=>setTimeout(resolve,120));
     assert.equal(await evaluate("document.querySelectorAll('.project-row').length"),1);
     await click(".repo-heading button:first-of-type");
     await click(".repo-heading button:last-child");
     await evaluate("(()=>{const select=document.querySelector('.gh-list select');select.value='Incomplete';select.dispatchEvent(new Event('change',{bubbles:true}))})()");
     await new Promise(resolve=>setTimeout(resolve,100));
     assert.equal(await evaluate("document.querySelectorAll('.project-row').length"),1);
     await click(".gh-account button");
     assert.ok(await evaluate("document.querySelector('.gh-sheet').open"));
     assert.equal(await evaluate("document.documentElement.scrollWidth"),width);
     if(process.env.CAPTURE_DIR) {
       const png=await call("Page.captureScreenshot",{format:"png"},sessionId);
       (await import("node:fs")).writeFileSync(process.env.CAPTURE_DIR+"/settings"+width+".png",Buffer.from(png.data,"base64"));
     }
     const mask="document.querySelector('.github-token input[readonly]')?.value";
     assert.equal(await evaluate(mask),"••••••••••••");
     await evaluate("document.querySelector('.github-token button').click()");
     await new Promise(resolve=>setTimeout(resolve,70));
     assert.ok(await evaluate("document.querySelector('.github-token').innerText.includes('Save token')"));
     assert.equal(await evaluate("document.documentElement.scrollWidth"),width);
     assert.equal(await evaluate("document.querySelector('input[type=password]').value.length"),0);
     await evaluate("document.querySelector('.github-token button:last-child').click()");
     await new Promise(resolve=>setTimeout(resolve,70));
     assert.equal(await evaluate(mask),"••••••••••••");
     await click(".gh-sheet .repo-heading button");
     await evaluate("window.scrollTo(0,document.body.scrollHeight)");
     await new Promise(resolve=>setTimeout(resolve,160));
     if(width<=600) assert.ok(await evaluate("document.querySelector('.gh-manage').getBoundingClientRect().bottom <= document.querySelector('.sidebar').getBoundingClientRect().top"));
     await click(".gh-manage");
     assert.ok(await evaluate("document.querySelector('.gh-sheet').open"));
     await click(".gh-sheet .repo-heading button");
   }
   console.log(info);
   assert.equal(info[1],info[2],info[0]);
 }
 }
}finally{clearTimeout(timeout);browser.kill();}

}
