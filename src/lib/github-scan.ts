import type { Repository } from "./store";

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
  readonly status: 429 | 502;
  constructor(message: string, status: 429 | 502 = 502) {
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
    return await response.json();
  } catch {
    throw new GitHubScanError("GitHub returned an unreadable response. Your previous repository data was preserved.");
  }
}

async function fetchRepositories(username: string, headers: HeadersInit) {
  const repositories: GitHubRepository[] = [];
  for (let page = 1; ; page++) {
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
  previous: Map<number, Repository>
): Promise<Repository[]> {
  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    ...(token?.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
  };
  const githubRepositories = await fetchRepositories(username, headers);
  const deadline = Date.now() + 18000;
  let limited = false;
  return mapWithLimit(githubRepositories, 4, async repo => {
    const cached = previous.get(repo.id);
    if (cached?.analysedAt && !cached.partial && cached.updatedAt === repo.updated_at && cached.url === repo.html_url) return cached;
    let languages: string[] = [];
    let partial = false;
    const evidence: string[] = [];
    try {
      if (limited || Date.now() > deadline) throw new GitHubScanError("Rescan to finish indexing.");
      languages = await fetchLanguages(repo, headers);
      const base = [repo.owner.login, repo.name].map(encodeURIComponent).join("/");
      const tree = await fetchGitHubJson(
        `https://api.github.com/repos/${base}/git/trees/${encodeURIComponent(repo.default_branch || "HEAD")}?recursive=1`, headers);
      if (!isRecord(tree) || !Array.isArray(tree.tree)) throw new GitHubScanError("Missing tree");
      partial = Boolean(tree.truncated);
      for (const file of tree.tree) {
        if (!isRecord(file) || file.type !== "blob" || typeof file.path !== "string") continue;
        const path = file.path;
        if (/(^|\/)(node_modules|vendor|dist)\//.test(path)) continue;
        if (/(^|\/)(api|routes)\/.*\.(ts|js|py|go)$/i.test(path)) evidence.push("API routes");
        if (/\.(test|spec)\.|(^|\/)tests?\//i.test(path)) evidence.push("Tests");
        if (/schema\.prisma$|migrations\/.*\.sql$/i.test(path)) evidence.push("Database schema");
        if (/(^|\/)Dockerfile$|docker-compose\.ya?ml$/i.test(path)) evidence.push("Docker configuration");
        if (/^\.github\/workflows\//.test(path)) evidence.push("Automation workflows");
        if (/^readme\./i.test(path)) evidence.push("README");
        if (/(^|\/)(package\.json|requirements\.txt|pyproject\.toml|pom\.xml|build\.gradle|Cargo\.toml|go\.mod)$/.test(path)) evidence.push(path.split("/").pop()!);
      }
    } catch (error) {
      if (error instanceof GitHubScanError && error.status === 429) limited = true;
      partial = true;
      if (!languages.length && cached) return { ...cached, partial };
    }
    return {
    analysedAt: new Date().toISOString(),
    evidence: [...new Set(evidence)],
    partial,
    id: repo.id,
    name: repo.name,
    description: repo.description ?? "",
    language: repo.language,
    languages,
    topics: repo.topics,
    stars: repo.stargazers_count,
    updatedAt: repo.updated_at,
    url: repo.html_url,
    bullets: cached?.bullets ?? [],
    };
  });
}
