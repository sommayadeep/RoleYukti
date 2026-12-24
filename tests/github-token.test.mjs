import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { randomBytes } from "node:crypto";
import { unseal } from "../src/lib/token-crypto.ts";
import { readWorkspace, workspaceForCommit } from "../src/lib/store.ts";
import { isGitHubScanBody, isGitHubTokenBody } from "../src/lib/api-validation.ts";

// Exercise the route handlers with a fresh authenticated client per request.
// Only the session boundary, database transport and GitHub HTTP are fixtures.
const sessionModule = `
  export function getAuthenticatedClient(){ return globalThis.testSession(); }
  export function privateJson(body,init={}) {
    const headers=new Headers(init.headers);
    headers.set("Cache-Control","private, no-store");
    return Response.json(body,{...init,headers});
  }`;
const hooks = registerHooks({
  resolve(id,context,next) {
    if (id==="@/lib/supabase/server") return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(sessionModule)};
    if (id==="next/server") return {shortCircuit:true,url:"data:text/javascript,export class NextRequest extends Request {}"};
    if (id.startsWith("@/")) return {shortCircuit:true,url:new URL("../src/"+id.slice(2)+".ts",import.meta.url).href};
    return next(id,context);
  }
});
const tokenRoute=await import("../src/app/api/github/token/route.ts");
const scanRoute=await import("../src/app/api/github/route.ts");
const workspaceRoute=await import("../src/app/api/workspace/route.ts");
const profileRoute=await import("../src/app/api/profile/route.ts");
hooks.deregister();

function fixture(t) {
  process.env.GITHUB_TOKEN_KEY=randomBytes(32).toString("base64");
  const rows=new Map();
  const state={user:"owner",status:200,login:"octo",drop:false,fail:false,requests:[]};
  globalThis.testSession=()=>({userId:state.user,supabase:{
    from(table){assert.equal(table,"career_workspaces");return Object.create(this);},
    select(){return this;},
    eq(k,v){this[k]=v;return this;},
    insert(row){this.user_id=row.user_id;this.row=row;return this;},
    update(row){this.row=row;return this;},
    maybeSingle(){
      assert.equal(this.user_id,state.user);
      if(this.row) {
        if(state.fail)return {error:{message:"write failed"}};
        if(this.updated_at && this.updated_at!==rows.get(state.user)?.updated_at)return {data:null};
        if(!state.drop)rows.set(this.user_id,structuredClone(this.row));
        return {data:{updated_at:this.row.updated_at}};
      }
      return {data:structuredClone(rows.get(this.user_id))};
    }
  }});
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    state.requests.push(url);
    if(url.endsWith("/languages")) state.onIndex?.();
    if(url.endsWith("/user")){
      state.authorization=options.headers.Authorization;
      return Response.json({login:state.login},{status:state.status});
    }
    if(url.includes("/user/repos?"))return Response.json([{id:9,name:"Private",private:true,owner:{login:"octo"},
      description:null,topics:[],language:"Python",stargazers_count:0,updated_at:"today",html_url:"https://github.com/octo/Private"}]);
    if(url.includes("/users/"))return Response.json([]);
    if(url.endsWith("/languages"))return Response.json({Python:2});
    return Response.json({tree:[{path:"app.py",type:"blob"}]});
  });
  async function call(route,method="GET",body,status=200,revision=rows.get(state.user)?.updated_at ?? "0"){
    const request=new Request("http://localhost/api/github/token",{method,headers:{
      "Content-Type":"application/json","X-Workspace-Version":revision,...(state.validator?{"X-GitHub-Version":state.validator}:{})
    },body:JSON.stringify(body)});
    const response=await route[method](request);
    assert.equal(response.status,status);
    const text=await response.text();
    assert.doesNotMatch(text,/fixture-pat|sealed|originalGitHub/);
    return JSON.parse(text);
  }
  return {state,rows,call};
}

const input={username:"octo",token:"fixture-pat"};
test("save validates only identity, survives profile edits and new sessions, scans without a PAT, and isolates accounts",async t=>{
  const {state,rows,call}=fixture(t);
  assert.equal((await call(tokenRoute,"PUT",input)).saved,true);
  assert.deepEqual(state.requests,["https://api.github.com/user"]);
  const sealed=rows.get("owner").data.github.sealed;
  assert.equal(unseal(sealed,"owner"),input.token);
  assert.ok(!JSON.stringify(rows.get("owner")).includes(input.token));
  await call(profileRoute,"PUT",{name:"Octo"});
  const snapshot=await readWorkspace(globalThis.testSession().supabase,"owner");
  delete snapshot.data.github;
  assert.equal(workspaceForCommit(snapshot).github.sealed,sealed);
  assert.equal((await call(workspaceRoute)).connection.saved,true);
  state.user="other";
  assert.equal((await call(tokenRoute)).saved,false);
  await call(tokenRoute,"DELETE",undefined,400);
  state.user="owner";
  assert.equal((await call(tokenRoute)).login,"octo");
  const repos=await call(scanRoute,"POST",{username:"octo"});
  assert.equal(repos[0].private,true);
  assert.equal(state.authorization,"Bearer "+input.token);
  const {syncedAt}=await call(tokenRoute);
  assert.ok(syncedAt);
  await call(tokenRoute,"PUT",{...input,token:"fixture-pat-new"});
  assert.equal((await call(tokenRoute)).syncedAt,syncedAt);
  await call(tokenRoute,"POST");
  assert.equal(state.authorization,"Bearer fixture-pat-new");
  await call(tokenRoute,"DELETE");
  assert.equal(rows.get("owner").data.github,undefined);
  assert.deepEqual(rows.get("owner").data.repositories,[]);
});

test("invalid updates, stale revisions, GitHub rejection and rate limits preserve ciphertext",async t=>{
  const {state,rows,call}=fixture(t);
  await call(tokenRoute,"PUT",input);
  const sealed=rows.get("owner").data.github.sealed;
  await call(tokenRoute,"PUT",input,409,"0");
  state.login="mismatch";
  await call(tokenRoute,"PUT",input,502);
  state.status=429;
  await call(tokenRoute,"POST",undefined,429);
  await call(scanRoute,"POST",{username:"octo"},429);
  state.status=401;
  await call(tokenRoute,"PUT",input,401);
  assert.equal((await call(tokenRoute)).needsUpdate,false);
  await call(tokenRoute,"POST");
  assert.equal((await call(tokenRoute)).needsUpdate,true);
  assert.equal(rows.get("owner").data.github.sealed,sealed);
});

test("rejects secret-bearing scans and never reports success on failed writes or missing read-back",async t=>{
  const {state,call}=fixture(t);
  assert.equal(isGitHubScanBody(input),false);
  assert.equal(isGitHubTokenBody({...input,token:"  "}),false);
  assert.equal(isGitHubTokenBody({...input,userId:"other"}),false);
  state.fail=true;
  await call(tokenRoute,"PUT",input,503);
  state.fail=false;
  state.drop=true;
  await call(tokenRoute,"PUT",input,503);
  assert.equal((await call(tokenRoute)).saved,false);
});

test("stale GitHub operations tolerate unrelated writes, but respect token replacement",async t=>{
  const {state,rows,call}=fixture(t);
  await call(tokenRoute,"PUT",input);
  const initial=rows.get("owner").updated_at;
  state.validator=(await workspaceRoute.GET()).headers.get("X-GitHub-Version");
  assert.ok(state.validator);
  await call(profileRoute,"PUT",{name:"Other device"});
  await call(tokenRoute,"POST",undefined,200,initial);
  await call(tokenRoute,"PUT",{...input,token:"fixture-pat-new"});
  await call(tokenRoute,"DELETE",undefined,409,initial);
  assert.equal(unseal(rows.get("owner").data.github.sealed,"owner"),"fixture-pat-new");
  assert.equal(rows.get("owner").data.profile.name,"Other device");
});

test("sync retries its commit once across a profile edit without repeating the scan",async t=>{
  const {state,rows,call}=fixture(t);
  state.user="sync-race";
  await call(tokenRoute,"PUT",input);
  state.onIndex=()=>{
    const row=rows.get(state.user);
    row.data.profile.name="Changed mid-scan";
    row.updated_at=new Date(Date.parse(row.updated_at)+10).toISOString();
  };
  await call(scanRoute,"POST",{username:input.username});
  const {data}=rows.get(state.user);
  assert.equal(data.profile.name,"Changed mid-scan");
  assert.equal(data.repositories[0].private,true);
  assert.equal(state.requests.filter(url=>url.includes("/user/repos?")).length,1);
});

test("a concurrent disconnect cannot be undone by a late scan",async t=>{
  const {state,rows,call}=fixture(t);
  state.user="disconnect-race";
  await call(tokenRoute,"PUT",input);
  state.onIndex=()=>{
    const row=rows.get(state.user);
    delete row.data.github;
    row.updated_at=new Date(Date.parse(row.updated_at)+10).toISOString();
  };
  await call(scanRoute,"POST",{username:input.username},409);
  assert.equal(rows.get(state.user).data.github,undefined);
  assert.deepEqual(rows.get(state.user).data.repositories,[]);
});
