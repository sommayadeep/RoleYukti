import test from "node:test";
import assert from "node:assert/strict";
import { calculateMatch, extractRequirements, recognizedSkills } from "../src/lib/match.ts";
import { selectResumeProjects } from "../src/lib/project-selection.ts";
import { samePosting } from "../src/lib/posting.ts";
import { buildResumeLatex } from "../src/lib/resume-latex.ts";
import { isApplicationWriteBody, isJobCreateBody } from "../src/lib/api-validation.ts";

const profile = {skills:["API Development","JS"], summary:"", experience:[], projects:[], education:"", certifications:[], links:{}, name:"Example", location:"A&B"};
const repository = {name:"Sample",description:"Full-stack booking services",url:"https://github.com/example/demo",languages:["JavaScript"],topics:[],bullets:[]};
function role(title, description) {
  return {id:"example", title, description, company:"Example", location:"Remote", workType:"Internship", ...extractRequirements(description)};
}

test("Namma Yatri style mobility role keeps mandatory gap and credits project evidence", () => {
  const job = role("SDE internship","Build scalable services for mobility. Redis required.");
  const result = calculateMatch(profile,[repository],job);
  assert.ok(result.score > 0 && result.score < 100);
  assert.equal(result.confidence,"Low");
  assert.deepEqual(result.missing,["Redis"]);
  assert.equal(result.eligibilityFlags.length,1);
  assert.ok(result.transferable.includes("Transactions"));
  assert.deepEqual(result,calculateMatch(profile,[repository],job));
});
test("Salesforce style internship resolves aliases without inventing REST", () => {
  const result = calculateMatch(profile,[repository],role("Software engineer intern","JavaScript and RESTful APIs required. Postgres preferred."));
  assert.deepEqual(result.matched,["JavaScript"]);
  assert.ok(result.reasons.some(reason => reason.includes("REST APIs unverified")));
  assert.equal(result.categoryScores.find(c=>c.label.startsWith("Experience")).score,null);
});
test("boundaries and aliases", () => {
  const skills=recognizedSkills("JS TS ReactJS NodeJS Mongo ML NLP LLM RAG DSA OOP CSS C++");
  for (const skill of ["Java","C"]) assert.ok(!skills.includes(skill));
  for (const skill of ["JavaScript","TypeScript","React","Node.js","MongoDB","Machine Learning","Natural Language Processing","Large Language Models","Retrieval-Augmented Generation"]) assert.ok(skills.includes(skill));
});
test("specialists exclude planned AI and irrelevant projects", () => {
  const ml={...repository,name:"Study",description:"",bullets:["Trained models with PyTorch"]};
  const chain={...repository,name:"Ledger",description:"",languages:["Solidity"]};
  const repos=[{...repository,description:"Planned PyTorch support"},ml,chain];
  assert.deepEqual(selectResumeProjects(repos,role("ML intern","PyTorch")).map(p=>p.name),["Study"]);
  assert.deepEqual(selectResumeProjects(repos,role("Blockchain intern","Solidity")).map(p=>p.name),["Ledger"]);
  assert.deepEqual(selectResumeProjects(repos,role("Accountant","Tax preparation")),[]);
  assert.equal(calculateMatch(profile,[],role("Unknown","")).score,null);
});
test("posting fingerprints retain distinct requisitions",()=>{
  const a={...role("Engineer","Build APIs"),applyUrl:"https://example.org/jobs?id=1"};
  assert.ok(samePosting(a,{...a,description:"build  APIs.",applyUrl:a.applyUrl+"&utm_source=x"}));
  assert.ok(!samePosting(a,{...a,applyUrl:"https://example.org/jobs?id=2"}));
});
test("validation and TeX escaping",()=>{
  assert.ok(!isJobCreateBody({description:""}));
  assert.ok(isApplicationWriteBody({jobId:"x",status:"Withdrawn"}));
  assert.ok(!isApplicationWriteBody({jobId:"x",status:"Invalid"}));
  const source=buildResumeLatex({...profile,profile});
  assert.ok(source.includes("A\\&B"));
  assert.ok(!source.includes("resumeSection{Experience}"));
});

test("repository evidence, incremental sync and partial failure", async (t) => {
  const {scanGitHubRepositories}=await import("../src/lib/github-scan.ts");
  const repo={id:1,name:"demo",owner:{login:"example"},description:null,language:"Go",topics:[],stargazers_count:0,updated_at:"2026-01-01",html_url:repository.url};
  const fetcher=t.mock.method(globalThis,"fetch",async url => Response.json(
    url.includes("/users/") ? [repo] : url.endsWith("languages") ? {Go:10} :
      {tree:[{type:"blob",path:"api/main.go"},{type:"blob",path:"Dockerfile"}]}));
  const [first]=await scanGitHubRepositories("example",undefined,new Map());
  assert.deepEqual(first.evidence,["API routes","Docker configuration"]);
  await scanGitHubRepositories("example",undefined,new Map([[1,first]]));
  assert.equal(fetcher.mock.callCount(),4);
  fetcher.mock.mockImplementation(async url=>url.includes("/users/") ? Response.json([repo]) : new Response(null,{status:429}));
  const [partial]=await scanGitHubRepositories("example",undefined,new Map());
  assert.ok(partial.partial);
  fetcher.mock.mockImplementation(async ()=>new Response(null,{status:429}));
  await assert.rejects(scanGitHubRepositories("example",undefined,new Map()),{status:429});
});

test("synthetic resume compiles to a selectable PDF",async()=>{
  const {TexEngine,unpackTarGz}=await import("glyphtex-engine");
  const {readFile}=await import("node:fs/promises");
  const {createRequire}=await import("node:module");
  const resolve=createRequire(import.meta.url).resolve;
  const engine=await TexEngine.load(await readFile(resolve("glyphtex-engine/wasm")));
  engine.addFiles(await unpackTarGz(await readFile(resolve("glyphtex-engine/bundle"))));
  engine.addFile("sample.tex",buildResumeLatex({...profile,profile}));
  const result=engine.compile({entry:"sample.tex",paper:"a4",haltOnError:true,shellEscape:false,deterministic:true});
  assert.notEqual(result.status,"failed",JSON.stringify(result.diagnostics));
  const {PDFParse}=await import("pdf-parse");
  const parser=new PDFParse({data:Buffer.from(engine.pdf("sample"))});
  try {
    const output=await parser.getText();
    assert.match(output.text,/Example/);
    assert.equal(output.total,1);
  } finally {await parser.destroy();}
});

test("workspace queries scope reads and reject stale writes",async()=>{
  const {readWorkspace,writeWorkspace,WorkspaceConflictError}=await import("../src/lib/store.ts");
  const filters=[];
  const db={
    from(table){assert.equal(table,"career_workspaces");return this;},
    select(){return this;},
    update(){return this;},
    eq(key,value){filters.push([key,value]);return this;},
    maybeSingle(){return {data:null,error:null};}
  };
  const empty=await readWorkspace(db,"owner");
  assert.deepEqual(empty.data.jobs,[]);
  const version="2026-01-01T00:00:00Z";
  await assert.rejects(writeWorkspace(db,"owner",empty.data,version),WorkspaceConflictError);
  assert.deepEqual(filters,[["user_id","owner"],["user_id","owner"],["updated_at",version]]);
});
test("qualification headings apply to following bullets",()=>{
  const job=role("Engineer","Required skills:\n- JS\n- PostgreSQL\nPreferred:\n- Redis");
  assert.deepEqual(job.mandatory,["JavaScript","PostgreSQL"]);
  assert.deepEqual(job.preferred,["Redis"]);
});

test("earlier copies remain accessible without combining separate postings",async()=>{
  const {groupPostings}=await import("../src/lib/posting.ts");
  const a={...role("Engineer","Build APIs"),applyUrl:"https://example.org/jobs?id=1"};
  assert.deepEqual(groupPostings([a,{...a,id:"2"},{...a,id:"3",applyUrl:"https://example.org/jobs?id=2"}]).map(group=>group.length),[2,1]);
});
