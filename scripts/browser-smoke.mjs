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
const timeout=setTimeout(()=>browser.kill(),20000);
try{
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 await call("Network.setCookie",{name:"sb-127-auth-token",value:session,url:base},sessionId);
 for(const width of [390,768,1440]){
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
     assert.ok(await evaluate("document.body.innerText.includes('GitHub connected — Token saved')"));
     const mask="document.querySelector('.github-token input[readonly]')?.value";
     assert.equal(await evaluate(mask),"••••••••••••");
     await evaluate("document.querySelector('.github-token button').click()");
     await new Promise(resolve=>setTimeout(resolve,70));
     assert.ok(await evaluate("document.querySelector('.github-token').innerText.includes('Save token')"));
     assert.equal(await evaluate("document.querySelector('input[type=password]').value.length"),0);
     await evaluate("document.querySelector('.github-token button:last-child').click()");
     await new Promise(resolve=>setTimeout(resolve,70));
     assert.equal(await evaluate(mask),"••••••••••••");
   }
   console.log(info);
   assert.equal(info[1],info[2],info[0]);
 }
 }
}finally{clearTimeout(timeout);browser.kill();}

}
