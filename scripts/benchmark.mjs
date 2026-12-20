import {calculateMatch,extractRequirements} from "../src/lib/match.ts";
import {selectResumeProjects} from "../src/lib/project-selection.ts";
import {buildResumeLatex} from "../src/lib/resume-latex.ts";
import {scanGitHubRepositories} from "../src/lib/github-scan.ts";
import {TexEngine,unpackTarGz} from "glyphtex-engine";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {PDFParse} from "pdf-parse";
const profile={name:"Sample",location:"",links:{},skills:["Python","API Development"],summary:"",education:"",experience:[],projects:[],certifications:[]};
const description="Python and FastAPI required. Build scalable services. Redis preferred.";
const job={id:"sample",title:"Backend engineer",company:"Example",description,...extractRequirements(description)};
const rows=Array.from({length:12},(_,id)=>({id,owner:{login:"sample"},name:"demo"+id,description:"Backend service",language:"Python",topics:[],stargazers_count:0,updated_at:"2026-01-01",html_url:"https://github.com/sample/demo"+id}));
globalThis.fetch=async url=>Response.json(url.includes('/users/')?rows:url.endsWith('languages')?{Python:100}:{sha:'a'.repeat(40),tree:[]});
async function measure(label,n,fn){
 const start=performance.now();let last;
 for(let i=0;i<n;i++) last=await fn();
 console.log(label,((performance.now()-start)/n).toFixed(2),'ms');return last;
}
const repos=await measure("mock scan",1,()=>scanGitHubRepositories("sample",undefined,new Map()));
await measure("cached mock scan",5,()=>scanGitHubRepositories("sample",undefined,new Map(repos.map(r=>[r.id,r]))));
const analyse=()=>calculateMatch(profile,repos,{...job,...extractRequirements(description)});
await measure("analysis",50,analyse);
await measure("workspace 10 analyses",5,()=>Array.from({length:10},analyse));
const tex=await measure("match + rank + TeX",20,()=>buildResumeLatex({...profile,profile,skills:analyse().matched,projects:selectResumeProjects(repos,job)}));
const resolve=createRequire(import.meta.url).resolve;
const engine=await TexEngine.load(await readFile(resolve('glyphtex-engine/wasm')));
engine.addFiles(await unpackTarGz(await readFile(resolve('glyphtex-engine/bundle'))));
await measure('PDF compile + preview',3,async()=>{
 engine.clearOutputs();engine.addFile("bench.tex",tex);
 engine.compile({entry:"bench.tex",paper:"a4",haltOnError:true,shellEscape:false,deterministic:true});
 const parser=new PDFParse({data:Buffer.from(engine.pdf('bench'))});
 try{await parser.getScreenshot({desiredWidth:1600,imageBuffer:true,imageDataUrl:false})}finally{await parser.destroy()}
});
