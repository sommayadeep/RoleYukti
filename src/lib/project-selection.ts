import type { Job, Repository } from "./store";

import { completedText, matchesSkill, competencies } from "./skill-matcher.ts";

type Candidate = {
  repo: Repository;
  bullets: string[];
  score: number;
  coverage: string[];
};

const tradingSignals = [
  "electronic trading", "trading", "fintech", "fix protocol", "order routing",
  "futures", "equities", "options", "foreign exchange", "market microstructure",
  "transaction cost analysis", "vwap", "twap", "pov",
];
const forecastingProjectTerms = ["remaining useful life", "rul", "turbofan", "time-series", "time series", "forecast"];

const stopWords = new Set([
  "about", "across", "after", "also", "and", "are", "built", "client", "for", "from",
  "have", "into", "its", "job", "more", "project", "projects", "role", "that", "the",
  "their", "this", "using", "with", "work", "working", "years",
]);
const genericJobTerms = new Set(["engineer", "engineering", "developer", "development", "software", "senior", "junior", "intern", "internship", "sde", "swe"]);
function words(value: string) {
  return value.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g)?.filter((word) => word.length > 2 && !stopWords.has(word)) ?? [];
}

function requirementHit(text: string, skill: string) {
  const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-zA-Z0-9])${escaped}([^a-zA-Z0-9]|$)`, "i").test(text);
}

const stackTerms = [
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "Rust", "SQL",
  "Next.js", "React", "FastAPI", "Node.js", "Express", "Django", "Flask", "Spring",
  "PostgreSQL", "SQLite", "MongoDB", "Redis", "Prisma", "Supabase", "Docker",
  "Kubernetes", "AWS", "Tailwind", "Leaflet", "Razorpay", "Swing", "JDBC",
  "GraphQL", "REST APIs", "PyTorch", "TensorFlow", "Scikit-learn",
];

// Use only this project's evidence. A job requirement or profile skill alone
// does not establish that the technology was used in this repository.
function projectSkills(repo: Repository, job: Job) {
  const text = [repo.description, ...repo.bullets].join(" ");
  const languages = [...new Set([repo.language, ...repo.languages].filter((v): v is string => Boolean(v)))];
  const detected = stackTerms.filter((term) => requirementHit(text, term));
  if (/\bC(?![+#])\b/.test(text)) detected.push("C");
  const skills = [...new Set([...detected, ...languages])];
  const priorities = new Set([...job.mandatory, ...job.requirements, ...job.preferred].map((s) => s.toLowerCase()));
  return skills.sort((a, b) => Number(priorities.has(b.toLowerCase())) - Number(priorities.has(a.toLowerCase()))).slice(0, 5);
}

function getProjectBullets(repo: Repository) {
  const saved = repo.bullets.map((line) => line.trim()).filter(Boolean);
  if (saved.length) return saved.slice(0, 3);
  const description = repo.description.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").trim();
  if (description) return description.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).slice(0, 2);

  // Sparse GitHub records can still document a stack without implying features.
  const languages = [...new Set([repo.language, ...repo.languages].filter(Boolean))];
  if (languages.length) return [];
  if (repo.topics.length) return [`Topics: ${repo.topics.slice(0, 5).join(", ")}`];
  return undefined;
}

// Related domains count toward project relevance only, never skill verification.
const projectDomains = [
  { weight: 12, pattern: /\b(mobility|transportation|transit|ride hailing|ridesharing|fleet|car rental|flight management|flight tracking|route planning)\b/g },
  { weight: 4, pattern: /\b(backend|back end|full stack|apis?|fastapi|microservices?|server side|node\.js|postgresql|database|prisma|authentication|checkout|payments?|razorpay|supabase)\b/g },
  { weight: 7, pattern: /\b(systems programming|operating systems? simulator|kernel|cpu scheduling|memory (allocation|management)|concurrency|synchronization|distributed systems?|infrastructure|multithreading|paging)\b/g },
  { weight: 4, pattern: /\b(real time|live tracking|websockets?|streaming|position updates)\b/g },
];

function contextScore(jobText: string, evidence: string) {
  const normalize = (text: string) => text.toLowerCase().replace(/[-_]+/g, " ");
  const role = normalize(jobText);
  const project = normalize(evidence);
  const softwareRole = /\b(sde|swe|software (engineer|developer|development)|backend engineer)\b/.test(role);
  let score = 0;
  for (const { pattern, weight } of projectDomains) {
    const signals = new Set(project.match(pattern));
    if (!signals.size) continue;
    // A specific domain match outranks generic stack overlap. Cap the bonus
    // for distinct supporting details so long descriptions cannot dominate.
    const depth = Math.min(4, signals.size - 1);
    if (role.match(pattern)) score += weight + depth * 2;
    else if (softwareRole) score += 1 + depth;
  }
  return score;
}

function scoreRepository(repo: Repository, job: Job, manual: boolean) {
  repo = { ...repo, description: completedText(repo.description), bullets: repo.bullets.map(completedText).filter(Boolean) };
  const bullets = getProjectBullets(repo);
  if (!bullets) return undefined;
  const searchText = [
    repo.description, repo.language, ...repo.languages, ...(repo.evidence ?? []), ...repo.bullets,
  ].filter(Boolean).join(" ");
  const skills = Array.from(new Set([
    ...job.requirements,
    ...job.mandatory,
    ...job.preferred,
  ].filter(Boolean)));
  const mandatoryHits = job.mandatory.filter((skill) => matchesSkill(searchText, skill)).length;
  const requiredHits = job.requirements
    .filter((skill) => !job.mandatory.includes(skill) && !job.preferred.includes(skill))
    .filter((skill) => matchesSkill(searchText, skill)).length;
  const preferredHits = job.preferred.filter((skill) => matchesSkill(searchText, skill)).length;
  const skillScore = mandatoryHits * 26 + requiredHits * 8 + preferredHits * 4;
  const jobText = [job.title, job.description, ...skills].join(" ");
  const tradingScore = tradingSignals.filter((signal) =>
    requirementHit(jobText, signal) && requirementHit(searchText, signal)
  ).length * 20;
  const forecastingScore = /time[- ]series forecasting|forecasting/i.test(jobText) &&
    forecastingProjectTerms.some((term) => requirementHit(searchText, term)) ? 10 : 0;
  const titleTerms = new Set(words(job.title).filter((word) => !genericJobTerms.has(word)));
  const domainHits = new Set(words(searchText).filter((word) => titleTerms.has(word))).size;

  const demonstrated = competencies(searchText);
  const overlap = competencies(jobText).filter(item => demonstrated.includes(item));
  const score = overlap.length * 3 + tradingScore + forecastingScore + skillScore + domainHits * 2 + contextScore(jobText, searchText);
  if (!score && !manual) return undefined;
  return { repo, bullets, score, coverage: [...overlap, ...skills.filter(skill => matchesSkill(searchText, skill))] };
}

export function selectResumeProjects(repositories: Repository[], selectionJob: Job, limit = 4, manual = false) {
  const candidates: Candidate[] = repositories
    .filter((repo) => repo.url)
    .map((repo) => scoreRepository(repo, selectionJob, manual))
    .filter((candidate): candidate is Candidate => candidate !== undefined);

  const chosen: Candidate[] = [];
  const covered = new Set<string>();
  const priority = (candidate: Candidate) => candidate.score +
    (chosen.length ? candidate.coverage.filter(signal => !covered.has(signal)).length * 4 : 0);
  while (candidates.length && chosen.length < limit) {
    candidates.sort((left, right) => priority(right) - priority(left) ||
      left.repo.name.localeCompare(right.repo.name) || left.repo.url.localeCompare(right.repo.url));
    const next = candidates.shift()!;
    chosen.push(next);
    for (const signal of next.coverage) covered.add(signal);
  }
  return chosen.map(({ repo, bullets, score, coverage }) => ({
      coverage,
      relevancePoints: score,
      evidence: repo.evidence ?? [],
      name: repo.name,
      description: repo.description,
      skills: projectSkills(repo, selectionJob),
      bullets,
      url: repo.url,
      linkLabel: "GitHub",
    }));
}
