import type { ProjectEvidenceRecord, Repository } from "./store";

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /you\s+are\s+now\s+/gi,
  /system\s*:\s*/gi,
  /<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\|user\|>|<\|assistant\|>/gi,
  /\[INST\]|\[\/INST\]/gi,
];

/**
 * Neutralizes prompt-injection patterns in untrusted GitHub repository text
 * (READMEs, descriptions, comments) before it is included in any AI prompt.
 */
export function sanitizeUntrustedRepoText(input: string, maxLength = 2000): string {
  let cleaned = input.replace(/\0/g, "").trim();
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[filtered]");
  }
  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength) + "…";
  }
  return cleaned;
}

/**
 * Builds a structured ProjectEvidenceRecord from a Repository's scanned
 * findings, evidence lines, and metadata. Safe to run on legacy repositories
 * that were scanned before this structure existed.
 */
export function buildProjectEvidence(repo: Repository): ProjectEvidenceRecord {
  if (repo.projectEvidence && repo.projectEvidence.commitSha === (repo.sha ?? "")) {
    return repo.projectEvidence;
  }

  const findings = repo.findings ?? [];
  const implementedFindings = findings.filter((f) => f.source === "implementation" || f.source === "test");
  const documentedFindings = findings.filter((f) => f.source === "documentation" || f.source === "dependency");
  const plannedFindings = findings.filter((f) => f.source === "planned");

  const implementedSkills = [...new Set(implementedFindings.map((f) => f.skill))];
  const documentedSkills = [...new Set(documentedFindings.map((f) => f.skill))];
  const plannedSkills = [...new Set(plannedFindings.map((f) => f.skill))];

  const rawText = [
    repo.description ?? "",
    ...(repo.bullets ?? []),
    ...(repo.evidence ?? []),
  ].join("\n");

  const sanitizedDesc = sanitizeUntrustedRepoText(repo.description ?? "", 400);
  const mockedOrSimulated: string[] = [];
  if (/\b(mock|mocked|simulated|simulation|dummy|stub|placeholder)\b/i.test(rawText)) {
    mockedOrSimulated.push("Contains simulated or mocked components; do not claim production deployment.");
  }

  const metrics = rawText.match(/\b\d+(?:\.\d+)?\s*(?:%|ms|s|x|RMSE|MAE|F1|AUC|accuracy|precision|recall)\b/gi) ?? [];
  const relevantCodePaths = [...new Set(findings.map((f) => f.path).filter(Boolean))].slice(0, 12);

  const verifiedTechnologies = [
    ...new Set([
      ...implementedSkills,
      ...(repo.languages ?? []),
      ...(repo.language ? [repo.language] : []),
    ]),
  ].filter(Boolean);

  const implementationStatus: ProjectEvidenceRecord["implementationStatus"] =
    implementedFindings.length > 0
      ? "implemented"
      : (repo.bullets?.length ?? 0) > 0 || documentedFindings.length > 0
        ? "prototype"
        : plannedFindings.length > 0
          ? "planned"
          : "documented";

  const implementedFeatures = [
    ...(repo.bullets ?? []).map((b) => sanitizeUntrustedRepoText(b, 240)),
    ...implementedSkills.map((s) => `Implemented ${s}`),
  ].slice(0, 8);

  return {
    repositoryId: repo.id,
    name: repo.name,
    githubUrl: repo.url,
    commitSha: repo.sha ?? "",
    objective: sanitizedDesc || `Repository ${repo.name}`,
    problemSolved: sanitizedDesc,
    implementedFeatures,
    documentedFeatures: documentedSkills.map((s) => `Documented ${s}`).slice(0, 8),
    plannedFeatures: [
      ...(repo.pending ?? []),
      ...plannedSkills.map((s) => `Planned: ${s}`),
    ].slice(0, 8),
    mockedOrSimulated,
    unverifiedClaims: [],
    verifiedTechnologies,
    architecture: repo.topics ?? [],
    algorithms: [],
    evaluationMetrics: [...new Set(metrics)].slice(0, 8),
    documentedResults: [...new Set(metrics)].slice(0, 8),
    relevantCodePaths,
    implementationStatus,
    evidenceReferences: (repo.evidence ?? []).slice(0, 8).map((e) => sanitizeUntrustedRepoText(e, 200)),
    lastScannedAt: repo.analysedAt ?? repo.updatedAt ?? new Date().toISOString(),
  };
}
