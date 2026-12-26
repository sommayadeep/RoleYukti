import { eligible, projectTitle } from "./project-privacy.ts";
import { evidenceFor } from "./evidence.ts";
import type { Job, Repository } from "./store";

import { matchesSkill, competencies } from "./skill-matcher.ts";

type Candidate = {
  repo: Repository;
  bullets: string[];
  score: number;
  coverage: string[];
  incremental?:string[];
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

/** Selects up to 5 verified repository skills, prioritizing job-matched skills. */
function projectSkills(repo: Repository, job: Job) {
  const skills=[...evidenceFor(repo).skills];
  const priorities = new Set([...job.mandatory, ...job.requirements, ...job.preferred].map((s) => s.toLowerCase()));
  return skills.sort((a, b) => Number(priorities.has(b.toLowerCase())) - Number(priorities.has(a.toLowerCase()))).slice(0, 5);
}

function getProjectBullets(repo: Repository) {
  const saved = repo.private ? [] : evidenceFor(repo).bullets;
  if (saved.length) return saved.slice(0, 3);
  const evidence=evidenceFor(repo);
  const implemented=evidence.records.filter(item=>item.source==="implementation");
  if(implemented.length){
    const framework=implemented.find(item=>["Express","FastAPI","Flask"].includes(item.skill));
    if(framework && implemented.some(item=>item.skill==="API Development" && item.path===framework.path)){
      return [`Implements HTTP endpoints using ${framework.skill}.`];
    }
    return [...new Set(implemented.map(item=>item.skill))].slice(0,2).map(skill=>`Uses ${skill} in the project source.`);
  }
  if(evidence.skills.length) return repo.private
    ? ["Uses " + new Intl.ListFormat("en").format(evidence.skills.slice(0,3)) + "."] : [];
  if(evidence.description) {
    const scope=evidence.description.match(/\b(flight management|cpu scheduling|e-commerce|car rental|fleet management|checkout|web dashboard|booking|order management|inventory management|forecasting|web application)\b/i);
    return scope ? ["Project focus · "+scope[0].toLowerCase()] : [];
  }
  return undefined;
}

// Related domains count toward project relevance only, never skill verification.
const projectDomains = [
  { weight: 12, pattern: /\b(mobility|transportation|transit|ride hailing|ridesharing|fleet|car rental|flight management|flight tracking|route planning)\b/g },
  { weight: 10, pattern: /\b(agentic ai|multi-agent|orchestration|rag|retrieval augmented|llm|large language model|generative ai|genai|reinforcement learning|deep learning|neural network|transformer|embeddings?|vector database|machine learning|ml|ai)\b/g },
  { weight: 9, pattern: /\b(feature selection|data leakage|cross-validation|model evaluation|applied ml|ml research|experimental design|ablation|reproducible experiments?|hyperparameter|benchmark|predictive maintenance|remaining useful life|rul|time series|forecasting|scikit-learn|pytorch|tensorflow)\b/g },
  { weight: 9, pattern: /\b(cybersecurity|intrusion detection|threat detection|anomaly detection|vulnerability|malware|siem|zero trust|encryption|penetration testing|security)\b/g },
  { weight: 8, pattern: /\b(blockchain|web3|solidity|smart contracts?|ethereum|defi|distributed ledger)\b/g },
  { weight: 7, pattern: /\b(cloud|kubernetes|docker|terraform|ci\/cd|devops|aws|gcp|azure|prometheus|grafana|infrastructure as code)\b/g },
  { weight: 4, pattern: /\b(backend|back end|full stack|apis?|fastapi|microservices?|server side|node\.js|postgresql|database|prisma|authentication|checkout|payments?|razorpay|supabase)\b/g },
  { weight: 4, pattern: /\b(frontend|front end|react|next\.js|ui|ux|design system|tailwind|accessibility|state management)\b/g },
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
  const bullets = getProjectBullets(repo);
  if (!bullets) return undefined;
  const evidence=evidenceFor(repo);
  const searchText=evidence.text;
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

  const demonstrated = evidence.contextSignals;
  const overlap = competencies(jobText).filter(item => demonstrated.includes(item));
  const score = (evidence.records.some(item=>item.source==="implementation") && skillScore ? 4 : 0) + overlap.length * 3 + tradingScore + forecastingScore + skillScore + domainHits * 2 + contextScore(jobText, evidence.context);
  if (!score && !manual) return undefined;
  if(!manual && !evidence.skills.length && !bullets.length) return undefined;
  return { repo, bullets, score, coverage: [...overlap, ...skills.filter(skill => matchesSkill(searchText, skill))] };
}

export function selectResumeProjects(repositories: Repository[], selectionJob: Job, limit = 4, manual = false) {
  const candidates: Candidate[] = repositories
    .filter((repo) => repo.url && eligible(repo,manual))
    .map((repo) => scoreRepository(repo, selectionJob, manual))
    .filter((candidate): candidate is Candidate => candidate !== undefined);

  const chosen: Candidate[] = [];
  const covered = new Set<string>();
  const priority = (candidate: Candidate) => candidate.score +
    Number(candidate.repo.evidence?.includes("README") ?? false) +
    Number(candidate.repo.findings?.some(item=>item.source==="test") ?? false) -
    (/\b(tutorial|clone|starter template)\b/i.test(candidate.repo.description)?4:0) +
    (chosen.length ? candidate.coverage.filter(signal => !covered.has(signal)).length * 4 : 0);
  while (candidates.length && chosen.length < limit) {
    candidates.sort((left, right) => priority(right) - priority(left) ||
      left.repo.name.localeCompare(right.repo.name) || left.repo.url.localeCompare(right.repo.url));
    const next = candidates.shift()!;
    if(!manual && chosen.some(item=>item.repo.url===next.repo.url ||
      (item.repo.description===next.repo.description && item.coverage.join()===next.coverage.join() &&
       item.bullets.join()===next.bullets.join()))) continue;
    next.incremental=next.coverage.filter(signal=>!covered.has(signal));
    const jobText = [selectionJob.title,selectionJob.description].join(" ").toLowerCase();
    const relevantDomain = projectDomains.some(({pattern}) =>
      jobText.match(pattern) && next.repo.description.toLowerCase().match(pattern));
    if(!manual && !relevantDomain && next.coverage.length && next.coverage.some(skill=>selectionJob.requirements.includes(skill)) && !next.incremental.length &&
      chosen.some(item=>item.coverage.length && item.coverage.every(signal=>next.coverage.includes(signal))) &&
      !projectDomains.some(({pattern})=>next.repo.description.toLowerCase().match(pattern) &&
        !chosen.some(item=>item.repo.description.toLowerCase().match(pattern)))) continue;
    chosen.push(next);
    for (const signal of next.coverage) covered.add(signal);
  }
  return chosen.map(({ repo, bullets, score, coverage, incremental }) => ({
      repositoryId: repo.id,
      ...(repo.private ? { private: true, permission: repo.permission } : {}),
      incremental: repo.private ? [] : incremental,
      coverage: repo.private ? [] : coverage,
      relevancePoints: score,
      evidence: repo.private ? [] : evidenceFor(repo).records.filter(item=>item.strength==="direct").map(item=>item.skill+" · "+item.explanation),
      name: projectTitle(repo),
      description: "",
      skills: repo.private && !repo.sharing?.details ? [] : projectSkills(repo, selectionJob),
      bullets: !repo.private ? bullets : !repo.sharing?.details ? [] :
        repo.sharing.description.trim() ? [repo.sharing.description.trim()] :
        evidenceFor(repo).skills.length ? bullets : [],
      url: repo.private && !repo.sharing?.link ? "" : repo.url,
      linkLabel: "GitHub",
    }));
}
