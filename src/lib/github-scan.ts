import { inspectFile, priority } from "./source-evidence.ts";
import type { Finding } from "./evidence";
import type { Repository } from "./store";

const GITHUB_API_BASE = "https://api.github.com";

type GitHubRepository = {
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

export async function verifyAccount(token: string, expectedUsername?: string): Promise<{ login: string }> {
  const res = await fetch(`${GITHUB_API_BASE}/user`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.trim()}`,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (res.status === 401) throw new GitHubScanError("Invalid, expired, or revoked GitHub personal access token.", 401);
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) {
    throw new GitHubScanError("GitHub API rate limit reached while verifying token.", 429);
  }
  if (!res.ok) throw new GitHubScanError(`GitHub returned HTTP ${res.status} while verifying token.`, 502);
  const data = (await res.json()) as { login?: unknown };
  if (typeof data.login !== "string" || !data.login.trim()) {
    throw new GitHubScanError("GitHub did not return a valid account login.", 502);
  }
  if (expectedUsername && data.login.toLowerCase() !== expectedUsername.toLowerCase()) {
    throw new GitHubScanError(`Token belongs to @${data.login}, which does not match @${expectedUsername}.`, 401);
  }
  return { login: data.login };
}

export async function verifyPrivateRepo(repo: Repository, token: string): Promise<boolean> {
  if (!token.trim()) return false;
  const owner = repo.owner ?? repo.url.split("/")[3] ?? "";
  if (!owner || !repo.name) return false;
  const res = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.trim()}`,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (res.status === 401) throw new GitHubScanError("GitHub token rejected.", 401);
  if (res.status === 404 || res.status === 403) return false;
  return res.ok;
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
    return new GitHubScanError("GitHub rejected the access token. Check it and try again.");
  }
  if (response.status === 403) {
    return new GitHubScanError(
      "GitHub denied the request. If you have reached an API rate limit, add a token or retry later."
    );
  }
  if (response.status === 404) {
    return new GitHubScanError("GitHub user or repository was not found.");
  }
  return new GitHubScanError("GitHub could not complete the repository scan.");
}

async function fetchGitHubJson(url: string, headers: HeadersInit): Promise<unknown> {
  let response: Response;
  try {
    for (let attempt = 0; ; attempt++) {
      response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(5000), redirect: "error" });
      if (response.status < 500 || attempt >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt));
    }
  } catch {
    throw new GitHubScanError("Could not reach GitHub. Your previous repository data was preserved.");
  }
  if (!response.ok) throw githubError(response);
  try {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No response");
    const chunks: Uint8Array[] = [];
    let total = 0;
    const max = url.includes("/contents/") ? 100000 : 6000000;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) { await reader.cancel(); throw new Error("Response too large") }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new GitHubScanError("GitHub returned an unreadable response. Your previous repository data was preserved.");
  }
}

async function fetchRepositories(username: string, headers: HeadersInit) {
  const repositories: GitHubRepository[] = [];
  for (let page = 1; ; page++) {
    if (page > 10) throw new GitHubScanError("Portfolio exceeds the scan limit. Previous data retained.");
    const query = new URLSearchParams({ per_page: "100", page: String(page), sort: "updated" });
    const response = await fetchGitHubJson(
      `https://api.github.com/users/${encodeURIComponent(username)}/repos?${query}`,
      headers
    );
    if (!Array.isArray(response) || !response.every(isGitHubRepository)) {
      throw new GitHubScanError("GitHub returned invalid repository data. Your previous repository data was preserved.");
    }
    repositories.push(...response);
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
  _retryOrOptions?: unknown
): Promise<Repository[]> {
  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    ...(token?.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
  };
  const githubRepositories = await fetchRepositories(username, headers);
  const deadline = Date.now() + 18000;
  let limited = false;
  let requests = token ? 100 : 48;
  async function get(url: string) {
    if (limited || requests-- <= 0 || Date.now() > deadline) throw new GitHubScanError("Scan budget reached");
    try { return await fetchGitHubJson(url, headers); }
    catch (error) {
      if (error instanceof GitHubScanError && error.status === 429) limited = true;
      throw error;
    }
  }
  const order = new Map(githubRepositories.map((repo, index) => [repo.id, index]));
  // Resume interrupted scans before checking unchanged commits.
  const queue = [...githubRepositories].sort((a, b) =>
    Number(Boolean(previous.get(b.id)?.partial)) - Number(Boolean(previous.get(a.id)?.partial)));
  const results = await mapWithLimit(queue, 4, async repo => {
    const old = previous.get(repo.id);
    const base = "https://api.github.com/repos/" + [repo.owner.login, repo.name].map(encodeURIComponent).join("/");
    const branch = encodeURIComponent(repo.default_branch || "HEAD");
    let sha = "";
    let languages: string[] = [];
    let findings: Finding[] = [];
    let pending: string[] = [];
    let partial = false;
    let truncated = false;
    const evidence = new Set<string>();
    try {
      if (repo.default_branch) {
        const ref = await get(base + "/git/ref/heads/" + branch);
        if (!isRecord(ref) || !isRecord(ref.object) || typeof ref.object.sha !== "string" || !/^[a-f0-9]{40}$/i.test(ref.object.sha)) throw new GitHubScanError("Missing commit");
        sha = ref.object.sha;
      }
      const unchanged = old?.analysedAt && (sha ? old.sha === sha : old.updatedAt === repo.updated_at);
      if (unchanged && !old.partial) return { ...old, url: repo.html_url, name: repo.name, description: repo.description ?? "", topics: repo.topics, stars: repo.stargazers_count, updatedAt: repo.updated_at };
      if (unchanged && old.pending?.length) {
        pending = [...old.pending];
        languages = old.languages;
        findings = [...(old.findings ?? [])];
        old.evidence?.forEach(marker => evidence.add(marker));
        truncated = evidence.has("Truncated tree");
      } else {
        if (limited || requests-- <= 0 || Date.now() > deadline) throw new GitHubScanError("Scan budget reached");
        languages = await fetchLanguages(repo, headers);
        const tree = await get(base + "/git/trees/" + (sha || branch) + "?recursive=1");
        if (!isRecord(tree) || !Array.isArray(tree.tree)) throw new GitHubScanError("Missing tree");
        truncated = Boolean(tree.truncated) || tree.tree.length > 12000;
        if (truncated) evidence.add("Truncated tree");
        const files: { path: string; rank: number }[] = [];
        for (const item of tree.tree.slice(0, 12000)) {
          if (!isRecord(item) || item.type !== "blob" || typeof item.path !== "string" || item.path.length > 180 || item.mode === "120000") continue;
          const path = item.path;
          const rank = priority(path);
          if (!rank) continue;
          if (/(^|\/)(api|routes)\//i.test(path)) evidence.add("API routes");
          if (/Dockerfile$/i.test(path)) evidence.add("Docker configuration");
          if (/README\.md$/i.test(path)) evidence.add("README");
          if (typeof item.size === "number" && item.size > 0 && item.size <= 48000 && !path.split("/").includes("..")) files.push({ path, rank });
        }
        files.sort((a, b) => b.rank - a.rank);
        const sample = new Map<number, string>();
        for (const file of files) if (!sample.has(file.rank)) sample.set(file.rank, file.path);
        pending = [...new Set([...sample.values(), ...files.map(file => file.path)])].slice(0, 6);
      }
      while (pending.length) {
        const path = pending[0];
        const file = await get(base + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + "?ref=" + (sha || branch));
        if (!isRecord(file) || file.encoding !== "base64" || typeof file.content !== "string" || file.content.length > 68000) throw new GitHubScanError("Invalid file response");
        findings.push(...inspectFile(path, Buffer.from(file.content, "base64").toString("utf8")));
        pending.shift();
      }
      partial = truncated;
    } catch (error) {
      if (error instanceof GitHubScanError && error.status === 429) limited = true;
      if (old && !pending.length) return { ...old, partial: true };
      partial = true;
    }
    return {
      sha, findings, pending, partial, analysedAt: new Date().toISOString(), evidence: [...evidence],
      id: repo.id, name: repo.name, description: repo.description ?? "", language: repo.language, languages,
      topics: repo.topics, stars: repo.stargazers_count, updatedAt: repo.updated_at, url: repo.html_url,
      bullets: old?.bullets ?? [],
    };
  });
  return results.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}
