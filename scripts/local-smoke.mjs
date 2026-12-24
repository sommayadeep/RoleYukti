// Only run against a build created with the loopback settings below.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import {seal} from "../src/lib/token-crypto.ts";
import {sections} from "../src/lib/revisions.ts";
const base='http://127.0.0.1:42179';
const rows=new Map();
const fixture=createServer(async(req,res)=>{
 const url=new URL(req.url,base);
 const user=req.headers.authorization?.split(" ")[1];
 res.setHeader("Content-Type","application/json");
 const send=value=>res.end(JSON.stringify(value));
 if(!["alpha","beta"].includes(user)){res.statusCode=401;return send({message:"expired"})}
 if(url.pathname==="/auth/v1/user")return send({id:user,email:user+"@example.org"});
 if(url.pathname==="/rest/v1/rpc/patch_career_workspace"){res.statusCode=404;return send({code:"PGRST202"})}
 if(url.pathname!=="/rest/v1/career_workspaces"){res.statusCode=404;return send({})}
 const chunks=[];
 for await(const chunk of req)chunks.push(chunk);
 const body=JSON.parse(Buffer.concat(chunks).toString()||"{}");
 const id=body.user_id??url.searchParams.get("user_id")?.slice(3);
 assert.equal(id,user);
 if(req.method==="POST")rows.set(id,body);
 if(req.method==="PATCH"){
   if(rows.get(id)?.updated_at!==url.searchParams.get("updated_at")?.slice(3))return send([]);
   rows.set(id,{...rows.get(id),...body});
 }
 const row=rows.get(id);
 return send(req.headers.accept?.includes("object+json")?row??null:row?[row]:[]);
});
function cookie(user){
 const session={access_token:user,refresh_token:"fixture",expires_at:Math.floor(Date.now()/1000)+3600,token_type:"bearer",user:{id:user,email:user+"@example.org"}};
 return "base64-"+Buffer.from(JSON.stringify(session)).toString("base64url");
}
fixture.listen(42180,"127.0.0.1");await once(fixture,"listening");
process.env.GITHUB_TOKEN_KEY=randomBytes(32).toString("base64");
const startApp=()=>spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","42179"],{stdio:"inherit",env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:42180",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"synthetic-test",ROLEYUKTI_DB_LIMITS:"false"}});
let app=startApp();
try{
 await new Promise(resolve=>setTimeout(resolve,1200));
 assert.equal(app.exitCode,null);
 const versions={alpha:"0",beta:"0"};
 async function request(path,body,method=body?"POST":"GET",status=200,user="alpha",version=versions[user]){
   const headers={"X-Workspace-Version":version??"0","Content-Type":"application/json"};
   if(user)headers.cookie="sb-127-auth-token="+cookie(user);
   const start=performance.now();
   const res=await fetch(base+"/api/"+path,{headers,method,body:body?JSON.stringify(body):undefined});
   if(status===200) console.log(path,method,(performance.now()-start).toFixed(1),"ms to headers");
   if(res.status!==status)throw new Error(path+" "+res.status+" expected "+status+" "+(await res.text()).slice(0,160));
   assert.match(res.headers.get("cache-control")??"",/no-store/);
   versions[user]=res.headers.get("x-workspace-version")??versions[user];
   return res.headers.get("content-type")?.includes("json")?res.json():res.arrayBuffer();
 }
 for(const path of ["workspace","jobs","github","profile","applications","resume","resume/export","profile/upload"]){
   await request(path,null,path.includes("/")?"POST":"GET",401,"");
 }
 await request("workspace",null,"GET",401,"expired");
 for(const method of ["GET","PUT","POST","DELETE"]) await request("github/token",null,method,401,"");
 await request("profile",{name:"Taylor Sample",skills:["Python"]},"PUT");
 const sealed=seal("synthetic-token","alpha");
 rows.get("alpha").data.github={login:"octo",sealed};
 assert.deepEqual(await request("github/token"),{login:"octo",saved:true,needsUpdate:false});
 assert.equal((await request("github/token",null,"GET",200,"beta")).saved,false);
 app.kill();
 await once(app,"exit");
 app=startApp();
 await new Promise(resolve=>setTimeout(resolve,1200));
 assert.equal(app.exitCode,null);
 assert.deepEqual(await request("github/token"),{login:"octo",saved:true,needsUpdate:false});
 const opportunity={title:"Backend engineer",company:"Example",description:"Python required for building services."};
 const {job}=await request("jobs",opportunity);
 assert.equal((await request("jobs",opportunity)).job.id,job.id);
 await request("jobs",opportunity,"POST",409,"alpha","0");
 const resume=await request("resume",{jobId:job.id});
 assert.equal((await request("resume",{jobId:job.id})).id,resume.id);
 await request("applications",{jobId:job.id,status:"Applied",resumeVersion:resume.id});
 await request("resume",{id:resume.id,title:"Edited",summary:"Manually reviewed",experience:[],bullets:[],order:sections},"PATCH");
 const workspace=await request("workspace");
 assert.equal(workspace.connection.saved,true);
 assert.equal(rows.get("alpha").data.github.sealed,sealed);
 assert.ok(!JSON.stringify(workspace).includes(sealed));
 assert.equal(workspace.resumes.length,2);
 assert.equal(workspace.resumes[0].content.summary,"Manually reviewed");
 assert.equal(workspace.resumes[1].content.summary,resume.content.summary);
 assert.equal(workspace.applications.length,1);
 for(const [resource,id] of [["jobs",job.id],["resume",resume.id]]){
   for(const archived of [true,false])await request(resource,{id,archived},"PATCH");
 }
 await request("resume",{jobId:job.id},"POST",404,"beta");
 await request("resume/export",{resumeId:resume.id,format:"pdf"},"POST",404,"beta");
 assert.equal((await request("workspace",null,"GET",200,"beta")).jobs.length,0);
 const pdf=await request("resume/export",{resumeId:resume.id,format:"preview"});
 assert.equal(Buffer.from(pdf).subarray(0,4).toString(),"%PDF");
 const form=new FormData();
 form.set("file",new File([pdf],"test.pdf",{type:"application/pdf"}));
 const upload=async()=>fetch(base+"/api/profile/upload",{method:"POST",body:form,headers:{
   cookie:"sb-127-auth-token="+cookie("alpha"),"X-Workspace-Version":versions.alpha
 }});
 const review=await upload();
 assert.equal(review.status,200);
 assert.ok((await review.json()).changes.some(change=>change.field==="name"));
 form.set("file",new File(["PK-invalid"],"broken.docx"));
 assert.equal((await upload()).status,415);
 assert.equal((await request("workspace")).profile.name,"Taylor Sample");
 console.log("Local API checks passed");
 if(process.env.CHECK_BROWSER){
  rows.get("alpha").data.github.syncedAt=new Date().toISOString();
  rows.get("alpha").data.repositories=Array.from({length:36},(_,i)=>({
    id:i+1,owner:"octo",name:i===2?"Detailed-Project-Name-For-Testing-Responsive-Layouts":"Project-"+(i+1),
    url:"https://github.com/octo/project-"+i,language:"TypeScript",languages:["TypeScript"],topics:[],
    description:"",bullets:[],private:i===1,partial:i===3
  }));
  const {checkBrowser}=await import("./browser-smoke.mjs");
  await checkBrowser(base,cookie("alpha"));
 }
}finally{
 app.kill();fixture.close();
}
