import { selectResumeProjects } from "./project-selection.ts";
import type { CareerProfile, Job, Match, Repository } from "./store";
import { isPreferredSkillMention, matchesSkill, competencies, completedText } from "./skill-matcher.ts";

const knownSkills = [
  "C","Kotlin","Swift","Android","iOS","Flutter","Embedded Systems","Cybersecurity","Selenium","Terraform","DevOps","Spark","Kafka","SQLite","Express","Vue","Angular","Spring Boot","Blockchain","Web3","Smart Contracts","Natural Language Processing","Large Language Models","Retrieval-Augmented Generation","CI/CD","Data Structures and Algorithms","Object-Oriented Programming","API Development",
  "Python","JavaScript","TypeScript","React","Next.js","Node.js","Java","C++","C#","Go","Rust",
  "SQL","PostgreSQL","MongoDB","Redis","Docker","Kubernetes","AWS","Azure","GCP","Git",
  "Machine Learning","TensorFlow","PyTorch","Scikit-learn","Pandas","NumPy","REST APIs","GraphQL",
  "HTML","CSS","Tailwind","FastAPI","Django","Flask","Spring","Solidity","Hardhat","Linux"
];

const educationLevels = [
  {
    name: "Doctorate",
    jobAliases: ["doctorate", "doctoral degree", "PhD", "Ph.D."],
    profileAliases: ["doctorate", "doctoral degree", "PhD", "Ph.D."],
  },
  {
    name: "Master's degree",
    jobAliases: ["master's degree", "masters degree", "master's", "masters", "M.S. degree", "MS degree", "M.Sc. degree", "MSc degree", "MBA", "M.Tech degree", "MTech degree"],
    profileAliases: ["master's degree", "masters degree", "master's", "masters", "M.S.", "MS", "M.Sc.", "MSc", "MBA", "M.Tech", "MTech"],
  },
  {
    name: "Bachelor's degree",
    jobAliases: ["bachelor's degree", "bachelors degree", "bachelor's", "bachelors", "B.S. degree", "BS degree", "B.Sc. degree", "BSc degree", "B.A. degree", "BA degree", "B.Tech degree", "BTech degree", "B.E. degree", "BE degree"],
    profileAliases: ["bachelor's degree", "bachelors degree", "bachelor's", "bachelors", "B.S.", "BS", "B.Sc.", "BSc", "B.A.", "BA", "B.Tech", "BTech", "B.E.", "BE"],
  },
  {
    name: "Associate degree",
    jobAliases: ["associate degree", "associate's degree", "associates degree"],
    profileAliases: ["associate degree", "associate's degree", "associates degree", "A.A.", "AA", "A.S.", "AS"],
  },
];

function hasAnySkill(text: string, aliases: string[]) {
  return aliases.some((alias) => matchesSkill(text, alias));
}

function scoreCoverage(requirements: string[], evidence: (requirement: string) => boolean) {
  return requirements.length
    ? Math.round((requirements.filter(evidence).length / requirements.length) * 100)
    : null;
}

function repositoryEvidence(repository: Repository) {
  return [
    ...(repository.evidence ?? []),
    repository.language,
    ...repository.languages,
    ...repository.bullets.map(completedText),
  ].filter(Boolean).join(" ");
}

export function recognizedSkills(text: string) {
  return knownSkills.filter((skill) => matchesSkill(text, skill));
}

export function extractRequirements(text: string) {
  const found = recognizedSkills(text);
  let heading = "";
  const lines = text.split(/\n|;|\.(?![a-zA-Z0-9])/).map((line) => {
    const trimmed = line.trim();
    if (/^(required|mandatory|minimum|preferred|bonus|nice to have)( skills| qualifications| requirements)?:?$/i.test(trimmed)) {
      heading = trimmed;
      return "";
    }
    if (/^[^:]{1,60}:$/.test(trimmed)) heading = "";
    return heading + " " + trimmed;
  }).filter(line => line.trim());
  const mandatoryLines = lines.filter((line) =>
    /(required|must|mandatory|minimum|proficien|strong\b.*\bskills?|good knowledge|expertise in)/i.test(line)
  );
  const mandatory = Array.from(new Set(
    mandatoryLines.flatMap((line) =>
      found.filter((skill) => matchesSkill(line, skill) && !isPreferredSkillMention(line, skill))
    )
  ));
  const preferred = found.filter((skill) =>
    !mandatory.includes(skill) && lines.some((line) => matchesSkill(line, skill) && isPreferredSkillMention(line, skill))
  );
  return { requirements: found, mandatory, preferred };
}

export function reanalyseJob(job: Job): Job {
  return { ...job, ...extractRequirements(job.description) };
}

export function calculateMatch(profile: CareerProfile, repositories: Repository[], job: Job): Match {
  const requirements = job.requirements;
  const role = job.title + " " + job.description;
  const inferred = competencies(role);
  const required = requirements.filter(skill => !job.preferred.includes(skill));
  const profileEvidence = [
    ...profile.skills,
    completedText(profile.summary),
    ...profile.projects.map(completedText),
    ...profile.certifications,
  ].filter(Boolean).join(" ");
  const experienceEvidence = profile.experience.filter(Boolean).join(" ");
  const repositoryEvidenceByRepo = repositories.map(repositoryEvidence);

  const matched = requirements.filter((requirement) =>
    matchesSkill(profileEvidence, requirement) ||
    matchesSkill(experienceEvidence, requirement) ||
    repositoryEvidenceByRepo.some((evidence) => matchesSkill(evidence, requirement))
  );
  const missing = requirements.filter((requirement) => !matched.includes(requirement));
  const sources = [profileEvidence, experienceEvidence, ...repositoryEvidenceByRepo];
  const available = sources.some(source => source.trim());
  const projectTexts = repositories.map((repo, i) => repositoryEvidenceByRepo[i] + " " + completedText(repo.description));
  const projectSignals = projectTexts.map(competencies);
  const signals = new Set([...competencies(profileEvidence + " " + experienceEvidence), ...projectSignals.flat()]);
  const transferable = inferred.filter(item => signals.has(item));
  const technicalScore = available ? scoreCoverage(required, skill => matched.includes(skill)) : null;
  const projectScore = projectTexts.some(text => text.trim())
    ? scoreCoverage([...required, ...inferred], item => inferred.includes(item)
      ? projectSignals.some(list => list.includes(item))
      : repositoryEvidenceByRepo.some(text => matchesSkill(text, item))) : null;
  const internship = /\bintern(ship)?\b/i.test(role);
  const experienceScore = experienceEvidence.trim() && (!internship || /years? of experience/i.test(role))
    ? scoreCoverage([...required, ...inferred], item =>
        matchesSkill(experienceEvidence, item) || competencies(experienceEvidence).includes(item)) : null;
  const domains = [/\b(mobility|transportation|fleet|car rental|flight tracking)\b/i, /\b(fintech|trading|finance)\b/i,
    /\b(healthcare|medical)\b/i, /\b(web3|blockchain|solidity)\b/i];
  const domainScores = domains.filter(pattern => pattern.test(role));
  const reasons = requirements.map(skill => {
    const index = sources.findIndex(source => matchesSkill(source, skill));
    if (index < 0) return skill === "REST APIs" && sources.some(source => matchesSkill(source, "API Development"))
      ? "REST APIs unverified. API Development is related but does not establish REST."
      : skill + " — no direct evidence";
    const source = index === 0 ? "profile" : index === 1 ? "experience" : repositories[index - 2].name;
    return skill + " — " + source + (sources[index].toLowerCase().includes(skill.toLowerCase()) ? "" : " (alias)");
  });
  const educationRequirements = educationLevels.filter((level) =>
    hasAnySkill(job.description, level.jobAliases)
  );
  const educationText = profile.education.trim();
  const educationScore = educationRequirements.length && educationText
    ? scoreCoverage(educationRequirements.map((level) => level.name), (name) => {
      const level = educationRequirements.find((item) => item.name === name);
      return level ? hasAnySkill(educationText, level.profileAliases) : false;
    })
    : null;
  const categoryScores = [
    { label: "Technical skills", score: technicalScore, weight: 0.30 },
    { label: "Relevant projects", score: projectScore, weight: 0.30 },
    { label: "Competencies", score: available || projectScore !== null ? scoreCoverage(inferred, item => signals.has(item)) : null, weight: 0.15 },
    { label: "Experience", score: experienceScore, weight: 0.10 },
    { label: "Preferred skills", score: available ? scoreCoverage(job.preferred, skill => matched.includes(skill)) : null, weight: 0.05 },
    { label: "Education", score: educationScore, weight: 0.05 },
    { label: "Domain", score: domainScores.length && (available || projectScore !== null)
      ? Math.round(100 * domainScores.filter(pattern => pattern.test([...sources, ...projectTexts].join(" "))).length / domainScores.length) : null, weight: 0.05 },
  ];
  const assessedCategories = categoryScores.filter(
    (category): category is typeof category & { score: number } => category.score !== null
  );
  const assessedWeight = assessedCategories.reduce((total, category) => total + category.weight, 0);
  const score = assessedWeight
    ? Math.round(assessedCategories.reduce(
      (total, category) => total + category.score * category.weight,
      0
    ) / assessedWeight)
    : null;

  const relevantProjects = selectResumeProjects(repositories, job).map((project) => project.name);
  const eligibilityFlags = job.mandatory
    .filter((requirement) => missing.includes(requirement))
    .map((requirement) => `Mandatory requirement not found or not verified: ${requirement}`);

  return {
    engine: "2.0",
    confidence: !available || requirements.length < 3 ? "Low" : "Moderate",
    inferred, transferable, reasons,
    jobId: job.id,
    score,
    categoryScores: categoryScores.map(({ label, score: categoryScore, weight }) => ({
      label: label + (categoryScore === null ? "" : " · " + Math.round(weight * 100 / assessedWeight) + "% weight"),
      score: categoryScore,
    })),
    matched,
    missing,
    relevantProjects,
    eligibilityFlags,
  };
}
