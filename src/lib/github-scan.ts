import { inspectFile, priority } from "./source-evidence.ts";
import type { Finding } from "./evidence";
import type { Repository } from "./store";

const GITHUB_API_BASE = "https://api.github.com";

type GitHubRepository = {
  permissions?: {pull?:boolean};
  private?: boolean;
  visibility?: string;
  size?: number;
  id: number;
  name: string;
  owner: { login: string };
  description: string | null;
  language: string | null;
  topics: string[];
  stargazers_count: number;
  updated_at: string;
  default_branch?: string;
  html_url: string;
};

export class GitHubScanError extends Error {
  readonly status: 401 | 404 | 429 | 502;
  constructor(message: string, status: 401 | 404 | 429 | 502 = 502) {
    super(message);
    this.status = status;
    this.name = "GitHubScanError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGitHubRepository(value: unknown): value is GitHubRepository {
  if (!isRecord(value) || !isRecord(value.owner)) return false;
  return Number.isSafeInteger(value.id) &&
    typeof value.name === "string" &&
    typeof value.owner.login === "string" &&
    (value.description === null || typeof value.description === "string") &&
    (value.language === null || typeof value.language === "string") &&
    Array.isArray(value.topics) &&
    value.topics.every((topic) => typeof topic === "string") &&
    Number.isSafeInteger(value.stargazers_count) &&
    typeof value.updated_at === "string" &&
    typeof value.html_url === "string";
}

function githubError(response: Response) {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const retryAfter = response.headers.get("retry-after");
  if (response.status === 429 ||
    (response.status === 403 && (remaining === "0" || retryAfter !== null))) {
    const reset = Number(response.headers.get("x-ratelimit-reset"));
    const retryTime = retryAfter
      ? ` Retry after ${retryAfter} seconds.`
      : Number.isFinite(reset) && reset > 0
        ? ` Retry after ${new Date(reset * 1000).toISOString()}.`
        : "";
    return new GitHubScanError(`GitHub API rate limit reached.${retryTime}`, 429);
  }
  if (response.status === 401) {
    return new GitHubScanError("GitHub rejected the access token. It may be invalid, expired or revoked. Replace it.", 401);
  }
  if (response.status === 403) {
    return new GitHubScanError(
      "GitHub denied the request. Check read access to Metadata and Contents, organization approval and SSO."
    );
  }
  if (response.status === 409) return new GitHubScanError("Empty repository. Insufficient project evidence.");
  if (response.status === 404) {
    return new GitHubScanError("GitHub user or repository was not found. Check read permissions.",404);
  }
  return new GitHubScanError("GitHub could not complete the repository scan.");
}

async function fetchGitHubJson(url: string, headers: HeadersInit): Promise<unknown> {
  let response: Response;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(5000), redirect: "error" });
      } catch (error) {
        if (attempt>=2) throw error;
        await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt));
        continue;
      }
      if (response.status < 500 || attempt >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt));
    }
  } catch {
    throw new GitHubScanError("Could not reach GitHub. Your previous repository data was preserved.");
  }
  if (!response.ok) throw githubError(response);
  try {
    const reader=response.body?.getReader();
    if(!reader) throw new Error("No response");
    const chunks:Uint8Array[]=[];
    let total=0;
    const max=url.includes("/contents/")?100000:6000000;
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.length;
      if(total>max){await reader.cancel();throw new Error("Response too large")}
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new GitHubScanError("GitHub returned an unreadable response. Your previous repository data was preserved.");
  }
}

export async function verifyAccount(username: string, token: string) {
  const account = await fetchGitHubJson("https://api.github.com/user", {Authorization: "Bearer " + token});
  if (!isRecord(account) || typeof account.login !== "string" ||
      account.login.toLowerCase() !== username.toLowerCase()) {
    throw new GitHubScanError("The token belongs to a different GitHub username.");
  }
}

async function fetchRepositories(username: string, headers: HeadersInit, authenticated = false) {
  const repositories: GitHubRepository[] = [];
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ per_page: "100", page: String(page), sort: "updated" });
    if (authenticated) {
      query.set("visibility","all");
      query.set("affiliation","owner,collaborator,organization_member");
    }
    const response = await fetchGitHubJson(
      authenticated ? "https://api.github.com/user/repos?" + query : `https://api.github.com/users/${encodeURIComponent(username)}/repos?${query}`,
      headers
    );
    if (!Array.isArray(response) || !response.every(isGitHubRepository)) {
      throw new GitHubScanError("GitHub returned invalid repository data. Your previous repository data was preserved.");
    }
    for (const repo of response) {
      const restricted = repo.private === true || (!!repo.visibility && repo.visibility !== "public");
      if (authenticated && typeof repo.private !== "boolean" && !repo.visibility) throw new GitHubScanError("Missing repository visibility.");
      if (restricted && repo.permissions?.pull === false) continue;
      if (authenticated || !restricted) repositories.push({...repo, private: restricted});
    }
    if (response.length < 100) return repositories;
  }
}

async function fetchLanguages(repository: GitHubRepository, headers: HeadersInit) {
  const owner = encodeURIComponent(repository.owner.login);
  const name = encodeURIComponent(repository.name);
  const response = await fetchGitHubJson(
    `https://api.github.com/repos/${owner}/${name}/languages`,
    headers
  );
  if (!isRecord(response) ||
    !Object.values(response).every((count) => typeof count === "number" && Number.isFinite(count) && count >= 0)) {
    throw new GitHubScanError("GitHub returned invalid language data. Your previous repository data was preserved.");
  }
  return Object.keys(response);
}

async function mapWithLimit<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let failure: unknown;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (failure === undefined) {
      const index = nextIndex++;
      if (index >= items.length) return;
      try {
        results[index] = await mapper(items[index]);
      } catch (error) {
        failure = error;
      }
    }
  });
  await Promise.all(workers);
  if (failure !== undefined) throw failure;
  return results;
}

export async function scanGitHubRepositories(
  username: string,
  token: string | undefined,
  previous: Map<number, Repository>,
  retry?: number | "incomplete"
): Promise<Repository[]> {
  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    ...(token?.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
  };
  if (token) await verifyAccount(username,token);
  const accessible = token ? await fetchRepositories(username,headers,true) : [];
  const owned = await fetchRepositories(username,{Accept:"application/vnd.github+json"});
  const githubRepositories = [...new Map([...owned,...accessible].map(repo => [repo.id,repo])).values()];
  const deadline = Date.now() + 18000;
  let limited: GitHubScanError | undefined;
  let requests = token ? 360 : 48;
  async function get(url:string){
    if(limited) throw limited;
    if(requests--<=0 || Date.now()>deadline) throw new GitHubScanError("Scan budget reached");
    try { return await fetchGitHubJson(url,headers); }
    catch(error){
      if(error instanceof GitHubScanError && error.status===429) limited=error;
      throw error;
    }
  }
  const order = new Map(githubRepositories.map((repo,index)=>[repo.id,index]));
  // Resume interrupted scans before checking unchanged commits.
  const queue=[...githubRepositories].sort((a,b)=>
    Number(Boolean(previous.get(b.id)?.partial))-Number(Boolean(previous.get(a.id)?.partial)));
  const results=await mapWithLimit(queue,4,async repo=>{
    const cached = previous.get(repo.id);
    const old = Boolean(cached?.private) === repo.private ? cached : undefined;
    const metadata = {
      owner: repo.owner.login, private: repo.private, defaultBranch: repo.default_branch,
      sharing: old?.sharing, permission: old?.permission,
      url: repo.html_url, name: repo.name, description: repo.description ?? "",
      topics: repo.topics, stars: repo.stargazers_count, updatedAt: repo.updated_at
    };
    if (retry && old && !(retry === "incomplete" ? old.partial : retry === repo.id))
      return {...old,...metadata, updatedAt:old.updatedAt};
    let indexError: string | undefined;
    const base="https://api.github.com/repos/"+[repo.owner.login,repo.name].map(encodeURIComponent).join("/");
    const branch=encodeURIComponent(repo.default_branch || "HEAD");
    let sha="";
    let languages:string[]=[];
    let findings:Finding[]=[];
    let pending:string[]=[];
    let partial=false;
    let truncated=false;
    const evidence=new Set<string>();
    try {
      if (repo.size === 0 && !repo.language && !repo.default_branch) throw new GitHubScanError("Empty repository. Insufficient project evidence.");
      if(repo.default_branch){
        const ref=await get(base+"/git/ref/heads/"+branch);
        if(!isRecord(ref) || !isRecord(ref.object) || typeof ref.object.sha!=="string" || !/^[a-f0-9]{40}$/i.test(ref.object.sha)) throw new GitHubScanError("Missing commit");
        sha=ref.object.sha;
      }
      const unchanged=old?.analysedAt && (sha ? old.sha===sha : old.updatedAt===repo.updated_at);
      if(unchanged && !old.partial) return {...old,...metadata};
      if(unchanged && old.pending?.length){
        pending=[...old.pending];
        languages=old.languages;
        findings=[...(old.findings ?? [])];
        old.evidence?.forEach(marker=>evidence.add(marker));
        truncated=evidence.has("Truncated tree");
      } else {
        if(limited) throw limited;
        if(requests--<=0 || Date.now()>deadline) throw new GitHubScanError("Scan budget reached");
        languages=await fetchLanguages(repo,headers);
        const tree=await get(base+"/git/trees/"+(sha || branch)+"?recursive=1");
        if(!isRecord(tree) || !Array.isArray(tree.tree)) throw new GitHubScanError("Missing tree");
        if (!tree.tree.length) throw new GitHubScanError("Empty repository. Insufficient project evidence.");
        truncated=Boolean(tree.truncated) || tree.tree.length>12000;
        if(truncated) evidence.add("Truncated tree");
        const files:{path:string;rank:number}[]=[];
        for(const item of tree.tree.slice(0,12000)){
          if(!isRecord(item) || item.type!=="blob" || typeof item.path!=="string" || item.path.length>180 || item.mode==="120000") continue;
          const path=item.path;
          const rank=priority(path);
          if(!rank) continue;
          if(/(^|\/)(api|routes)\//i.test(path)) evidence.add("API routes");
          if(/Dockerfile$/i.test(path)) evidence.add("Docker configuration");
          if(/README\.md$/i.test(path)) evidence.add("README");
          if(typeof item.size==="number" && item.size>0 && item.size<=48000 && !path.split("/").includes("..")) files.push({path,rank});
        }
        files.sort((a,b)=>b.rank-a.rank);
        const sample=new Map<number,string>();
        for(const file of files) if(!sample.has(file.rank)) sample.set(file.rank,file.path);
        pending=[...new Set([...sample.values(),...files.map(file=>file.path)])].slice(0,6);
      }
      while(pending.length){
        const path=pending[0];
        if (!priority(path)) { pending.shift(); continue; }
        const file=await get(base+"/contents/"+path.split("/").map(encodeURIComponent).join("/")+"?ref="+(sha || branch));
        if(!isRecord(file) || file.encoding!=="base64" || typeof file.content!=="string" || file.content.length>68000) throw new GitHubScanError("Invalid file response");
        findings.push(...inspectFile(path,Buffer.from(file.content,"base64").toString("utf8")));
        pending.shift();
      }
      partial=truncated;
      if (truncated) indexError="Tree too large. Only a sample was indexed.";
    }catch(error){
      if(error instanceof GitHubScanError && error.status===429) limited=error;
      if (error instanceof GitHubScanError && error.status === 401) throw error;
      indexError = error instanceof GitHubScanError ? error.message : "Unable to parse project evidence.";
      if (repo.size===0 && error instanceof GitHubScanError && error.status===404) indexError="No default branch found. Check for an empty repository or missing Contents permission.";
      if(old && !pending.length && !repo.private) return {...old,...metadata,partial:true,indexError};
      partial=true;
    }
    return {
      sha,findings,pending,partial,analysedAt:new Date().toISOString(),evidence:[...evidence],
      ...metadata, indexError, id:repo.id,language:repo.language,languages,
      bullets:old?.bullets ?? [],
    };
  });
  return results.sort((a,b)=>order.get(a.id)!-order.get(b.id)!);
}

// Check immutable identities again before using private evidence or downloading a snapshot.
export async function verifyPrivateRepo(repo: Repository, token: string) {
  const current = await fetchGitHubJson("https://api.github.com/repositories/"+repo.id,
    {Authorization:"Bearer "+token});
  return isGitHubRepository(current) && current.id === repo.id &&
    (current.private === true || current.visibility === "internal") &&
    current.html_url === repo.url && current.permissions?.pull !== false;
}
