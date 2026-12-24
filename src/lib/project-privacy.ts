import type { Data, Repository } from "./store";
import type { ResumeProject } from "./resume-latex";

export type Sharing = {
  enabled: boolean;
  automatic: boolean;
  details: boolean;
  link: boolean;
  title: string;
  description: string;
};

export function validSharing(value: unknown): value is Sharing {
  if (!value || typeof value !== "object") return false;
  const p = value as Sharing;
  return Object.keys(p).length === 6 &&
    [p.enabled,p.automatic,p.details,p.link].every(v => typeof v === "boolean") &&
    typeof p.title === "string" && p.title.length <= 100 &&
    typeof p.description === "string" && p.description.length <= 500 &&
    !/https?:|github\.com|www\.|@|[{}<>\\]|github_pat_|gh[pousr]_|sk-[a-z0-9]{12,}|AKIA[A-Z0-9]{16}|bearer\s|[a-z0-9+/=_-]{40,}|password|api[_ -]?key|secret|private key/i.test(p.title + " " + p.description);
}

export function eligible(repo: Repository, manual = false) {
  if (!repo.private) return repo.sharing?.enabled !== false;
  return repo.sharing?.enabled === true && (manual || repo.sharing.automatic === true);
}

export function projectTitle(repo: Repository) {
  return repo.private ? repo.sharing?.title.trim() || "Private project" : repo.name;
}

export function reviewProjects(projects: ResumeProject[], repos: Repository[]) {
  for (const p of projects) {
    const repo = repos.find(r => p.repositoryId !== undefined ? r.id === p.repositoryId : r.url === p.url);
    if (p.private || repo?.private) {
      if (!p.private || !repo?.private || !eligible(repo,true) ||
          p.permission !== repo.permission || !p.permission ||
          p.url !== (repo.sharing?.link ? repo.url : "")) return false;
    } else if (repo && !eligible(repo,true)) return false;
  }
  return true;
}

export function syncRepositories(data: Data, repos: Repository[]) {
  const revoked = data.repositories.filter(old => {
    const current = repos.find(r => r.id === old.id);
    return old.private ? !current?.private : current?.private;
  });
  if (revoked.length) {
    for (const version of data.resumeVersions) {
      const projects = version.content.projects as ResumeProject[] | undefined;
      if (!projects) continue;
      const remaining = projects.filter(p => !revoked.some(r =>
        p.repositoryId === r.id || p.url === r.url));
      if (projects.length !== remaining.length) {
        version.content.projects = remaining;
        version.content.unsupportedClaims = ["Access changed. Review the remaining projects."];
      }
      delete version.content.analysis;
    }
  }
  data.matches = {};
  data.repositories = repos;
}
