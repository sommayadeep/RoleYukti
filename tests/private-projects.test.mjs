import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {selectResumeProjects} from "../src/lib/project-selection.ts";
import {reviewProjects, syncRepositories, validSharing} from "../src/lib/project-privacy.ts";
import {buildResumeLatex} from "../src/lib/resume-latex.ts";
import {scanGitHubRepositories,verifyPrivateRepo} from "../src/lib/github-scan.ts";
import {seal,unseal,previewReceipt} from "../src/lib/token-crypto.ts";
import {readWorkspace,writeWorkspace} from "../src/lib/store.ts";
import {calculateMatch} from "../src/lib/match.ts";

const job={title:"Backend engineer",description:"Python and FastAPI required",requirements:["Python","FastAPI"],mandatory:["FastAPI"],preferred:[]};
const sharing={enabled:true,automatic:true,link:false,details:true,title:"Web service",description:""};
const repo={id:2,private:true,permission:"first",name:"Confidential",url:"https://github.com/org/Confidential",
  description:"Confidential customer",bullets:[],languages:["Python"],topics:[],sharing,
  findings:[{path:"Confidential/main.py",source:"implementation",skill:"FastAPI"}]};
const other={...repo,private:false,id:1,name:"Public",url:"https://github.com/org/Public",description:"",findings:[],sharing:undefined};
const profile={name:"Example",links:{},location:"",summary:"",skills:[],experience:[],education:"",certifications:[],projects:[]};

test("opt-in, automatic ranking, manual replacement and exclusion use immutable ids",()=>{
  const manual={...repo,sharing:{...sharing,automatic:false}};
  for(const sharing of [undefined,{...repo.sharing,enabled:false}]){
    const disabled={...repo,sharing};
    assert.deepEqual(selectResumeProjects([disabled],job,4,true),[]);
    assert.deepEqual(calculateMatch(profile,[disabled],job),calculateMatch(profile,[],job));
  }
  assert.deepEqual(selectResumeProjects([manual],job),[]);
  assert.equal(selectResumeProjects([manual],job,1,true)[0].repositoryId,2);
  assert.equal(selectResumeProjects([other,repo],job,1)[0].repositoryId,2);
  assert.equal(selectResumeProjects([other],job,1,true)[0].repositoryId,1);
  assert.equal(selectResumeProjects([repo],job)[0].relevancePoints,selectResumeProjects([{...repo,private:false}],job)[0].relevancePoints);
});

test("project projection, approval changes, link opt-in and revocation",()=>{
  const projects=selectResumeProjects([repo],job);
  assert.doesNotMatch(JSON.stringify(projects),/Confidential|github\.com/);
  assert.equal(reviewProjects(projects,[repo]),true);
  assert.equal(reviewProjects(projects,[]),false);
  assert.equal(reviewProjects(projects,[{...repo,permission:"changed"}]),false);
  const linked=selectResumeProjects([{...repo,sharing:{...sharing,link:true,details:false}}],job);
  assert.equal(linked[0].url,repo.url);
  assert.deepEqual(linked[0].skills,[]);
  assert.deepEqual(linked[0].bullets,[]);
  assert.match(buildResumeLatex({...profile,profile,projects:linked}),/github.com/);
  assert.equal(validSharing({...sharing,title:repo.url}),false);
  assert.equal(validSharing({...sharing,description:"github_pat_example"}),false);
  assert.equal(selectResumeProjects([{...repo,sharing:{...sharing,description:"An approved description."}}],job)[0].bullets[0],"An approved description.");
  const data={repositories:[repo],resumeVersions:[{content:{projects}}],matches:{x:1}};
  syncRepositories(data,[]);
  assert.doesNotMatch(JSON.stringify(data),/Web service|Confidential/);
});

test("private PDF and LaTeX contain approved evidence without paths, names or hidden links",async()=>{
  const tex=buildResumeLatex({...profile,profile,projects:selectResumeProjects([repo],job)});
  assert.doesNotMatch(tex,/Confidential|github\.com/);
  const {TexEngine,unpackTarGz}=await import("glyphtex-engine");
  const resolve=createRequire(import.meta.url).resolve;
  const engine=await TexEngine.load(await readFile(resolve("glyphtex-engine/wasm")));
  engine.addFiles(await unpackTarGz(await readFile(resolve("glyphtex-engine/bundle"))));
  engine.addFile("private.tex",tex);
  assert.notEqual(engine.compile({entry:"private.tex",paper:"a4",shellEscape:false,haltOnError:true}).status,"failed");
  const {PDFParse}=await import("pdf-parse");
  const pdf=new PDFParse({data:Buffer.from(engine.pdf("private"))});
  try {
    const {text}=await pdf.getText();
    assert.match(text,/Web service/);
    assert.match(text,/FastAPI/);
    assert.doesNotMatch(text,/Confidential|github\.com/);
  } finally {await pdf.destroy();}
});

function database(rows){
  return {from(){return this;},select(){return this;},eq(k,v){if(k==="user_id")this.id=v;return this;},
    insert(row){rows.set(row.user_id,structuredClone(row));this.id=row.user_id;return this;},
    update(row){this.row=row;return this;},
    maybeSingle(){if(this.row)rows.set(this.id,structuredClone(this.row));return {data:rows.get(this.id)};}};
}
test("per-user preferences and encrypted tokens survive new sessions, replacement and deletion",async()=>{
  process.env.GITHUB_TOKEN_KEY=randomBytes(32).toString("base64");
  const rows=new Map();
  const token="mock-personal-credential";
  const sealed=seal(token,"alice");
  assert.notEqual(sealed,seal(token,"alice"));
  assert.throws(()=>unseal(sealed,"bob"));
  const data={repositories:[repo],github:{sealed}};
  await writeWorkspace(database(rows),"alice",data,null);
  assert.ok(!JSON.stringify(rows.get("alice")).includes(token));
  assert.deepEqual((await readWorkspace(database(rows),"bob")).data.repositories,[]);
  let workspace=await readWorkspace(database(rows),"alice");
  assert.deepEqual(workspace.data.repositories[0].sharing,sharing);
  assert.equal(unseal(workspace.data.github.sealed,"alice"),token);
  workspace.data.github.sealed=seal("replacement","alice");
  await writeWorkspace(database(rows),"alice",workspace.data,workspace.revision);
  workspace=await readWorkspace(database(rows),"alice");
  assert.equal(unseal(workspace.data.github.sealed,"alice"),"replacement");
  delete workspace.data.github;
  syncRepositories(workspace.data,[]);
  await writeWorkspace(database(rows),"alice",workspace.data,workspace.revision);
  assert.equal((await readWorkspace(database(rows),"alice")).data.github,undefined);
});

const item={...repo,owner:{login:"org"},html_url:repo.url,updated_at:"now",language:"Python",stargazers_count:0};
for(const token of ["github_pat_mock","ghp_mock"])test(token+" discovery verifies identity, unions public pages and preserves preferences",async t=>{
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    if(url.includes("/users/"))return Response.json([{...item,id:1,private:false}]);
    assert.equal(options.headers.Authorization,"Bearer "+token);
    if(url.endsWith("/user"))return Response.json({login:"user"});
    if(url.includes("/user/repos?")){
      assert.match(url,/visibility=all/);
      return Response.json(url.includes("page=2&")?[item,{...item,id:3,permissions:{pull:false}}]:Array(100).fill(item));
    }
    if(url.includes("/repositories/"))return Response.json(item);
    if(url.includes("/languages"))return Response.json({Python:2});
    return Response.json({tree:[{type:"blob",path:"app.py"}]});
  });
  await assert.rejects(scanGitHubRepositories("other",token,new Map()),/different GitHub/);
  const result=await scanGitHubRepositories("user",token,new Map([[2,repo]]));
  assert.deepEqual(result.map(r=>r.id),[1,2]);
  assert.deepEqual(result[1].sharing,sharing);
  assert.equal(result[1].partial,false);
  assert.equal(await verifyPrivateRepo(result[1],token),true);
});

test("invalid credentials and rate limits never fall back to public scans",async t=>{
  let status=401;
  t.mock.method(globalThis,"fetch",async()=>new Response("",{status,headers:{"Retry-After":"55"}}));
  await assert.rejects(scanGitHubRepositories("user","mock",new Map()),/expired/);
  status=429;
  await assert.rejects(scanGitHubRepositories("user","mock",new Map()),/55 seconds/);
});

test("32 public repositories plus one authorized empty private repository, then targeted retry",async t=>{
  const owned=Array.from({length:32},(_,i)=>({...item,private:false,id:i+10,name:"demo"+i,html_url:"https://github.com/user/demo"+i}));
  let empty=true;
  let trees=0;
  t.mock.method(globalThis,"fetch",async url=>{
    if(url.endsWith("/user"))return Response.json({login:"user"});
    if(url.includes("/users/"))return Response.json(owned);
    if(url.includes("/user/repos?"))return Response.json([owned[1],{...item,name:"Testing",language:null}]);
    if(url.endsWith("/languages"))return Response.json({});
    trees++;
    if(empty && url.includes("/org/Testing/"))return new Response(null,{status:409});
    return Response.json({tree:[{type:"blob",path:"src/main.py"}]});
  });
  const first=await scanGitHubRepositories("user","mock",new Map());
  assert.equal(first.length,33);
  const restricted=first.filter(r=>r.private);
  assert.equal(restricted.length,1);
  assert.equal(restricted[0].name,"Testing");
  assert.match(restricted[0].indexError,/Empty/);
  empty=false;
  trees=0;
  const second=await scanGitHubRepositories("user","mock",new Map(first.map(r=>[r.id,r])),2);
  assert.equal(trees,1);
  assert.equal(second.filter(r=>r.partial).length,0);
});

test("visibility changes reset consent and remove private fields without deleting unrelated projects",async t=>{
  t.mock.method(globalThis,"fetch",async url=>{
    if(url.includes("/users/"))return Response.json([{...item,private:false}]);
    if(url.endsWith("/languages"))return Response.json({Python:1});
    return Response.json({tree:[{type:"blob",path:"src/main.py"}]});
  });
  const repos=await scanGitHubRepositories("user",undefined,new Map([[2,repo]]));
  assert.equal(repos[0].sharing,undefined);
  const projects=selectResumeProjects([repo,other],job,4,true);
  const data={repositories:[repo],resumeVersions:[{content:{projects}}]};
  syncRepositories(data,repos);
  assert.deepEqual(data.resumeVersions[0].content.projects.map(p=>p.name),["Public"]);
});

test("a private export receipt is bound to user, resume and rendered source",()=>{
  process.env.GITHUB_TOKEN_KEY=randomBytes(32).toString("base64");
  const receipt=previewReceipt("alice","1","approved");
  assert.equal(receipt,previewReceipt("alice","1","approved"));
  assert.notEqual(receipt,previewReceipt("bob","1","approved"));
  assert.notEqual(receipt,previewReceipt("alice","2","approved"));
  assert.notEqual(receipt,previewReceipt("alice","1","changed"));
});
