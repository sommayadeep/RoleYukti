import { canonicalSkill } from "../skill-matcher.ts";
import type { GenerationContext, StructuredResumeOutput } from "./types";

export type EvidenceValidationResult = {
  warnings: string[];
  unsupportedSkills: string[];
  fabricatedMetrics: string[];
  missingProjectDescriptions: string[];
  evidenceCoverage: number;
  disqualified: boolean;
  disqualificationReason?: string;
};

const METRIC_PATTERN = /\b\d+(?:\.\d+)?\s*(?:%|ms\b|users\b|RMSE\b|MAE\b|F1\b|AUC\b)/gi;

/**
 * Validates AI-generated resume content against verified candidate profile
 * and repository evidence, flagging unsupported skills, unverified metrics,
 * and duplicate or missing project descriptions.
 */
export function validateResumeAgainstEvidence(
  output: StructuredResumeOutput,
  context: GenerationContext
): EvidenceValidationResult {
  const warnings: string[] = [];
  const unsupportedSkills: string[] = [];
  const fabricatedMetrics: string[] = [];
  const missingProjectDescriptions: string[] = [];

  // Build allowed skill set from candidate profile + shortlisted project verified technologies
  const allowedSkills = new Set<string>();
  for (const s of context.candidate.skills) allowedSkills.add(canonicalSkill(s).toLowerCase());
  for (const s of context.matchedSkills) allowedSkills.add(canonicalSkill(s).toLowerCase());
  for (const p of context.shortlistedProjects) {
    for (const t of p.verifiedTechnologies) allowedSkills.add(canonicalSkill(t).toLowerCase());
  }

  for (const skills of Object.values(output.categorizedSkills)) {
    for (const skill of skills) {
      const canon = canonicalSkill(skill).toLowerCase();
      if (!allowedSkills.has(canon)) {
        unsupportedSkills.push(skill);
      }
    }
  }
  if (unsupportedSkills.length > 0) {
    warnings.push(`Unsupported skills not found in profile or repository evidence: ${[...new Set(unsupportedSkills)].join(", ")}.`);
  }

  // Build allowed evidence text for metric verification
  const evidenceText = [
    context.candidate.summary,
    ...context.candidate.experience,
    ...context.candidate.certifications,
    ...context.shortlistedProjects.flatMap((p) => [
      p.objective,
      ...p.implementedFeatures,
      ...p.evaluationMetrics,
      ...p.documentedResults,
      ...p.evidenceReferences,
    ]),
  ]
    .join("\n")
    .toLowerCase();

  const generatedLines = [
    output.summary,
    ...output.experience,
    ...output.projects.flatMap((p) => p.bullets),
    ...output.achievements,
  ];

  for (const line of generatedLines) {
    const metrics = line.match(METRIC_PATTERN) ?? [];
    for (const metric of metrics) {
      if (!evidenceText.includes(metric.toLowerCase())) {
        fabricatedMetrics.push(metric);
      }
    }
    if (/\b(planned|roadmap|coming soon|future work|todo)\b/i.test(line)) {
      warnings.push("Generated text references planned/future work; verify it is not presented as implemented.");
    }
  }

  if (fabricatedMetrics.length > 0) {
    warnings.push(`Unverified metrics detected: ${[...new Set(fabricatedMetrics)].join(", ")}.`);
  }

  // Check project descriptions & duplicates
  const allBullets = output.projects.flatMap((p) => p.bullets);
  if (new Set(allBullets).size < allBullets.length) {
    warnings.push("Duplicate project bullet points detected.");
  }

  let projectsWithEvidence = 0;
  for (const proj of output.projects) {
    if (!proj.bullets || proj.bullets.length === 0) {
      missingProjectDescriptions.push(proj.name);
      warnings.push(`Project "${proj.name}" is missing evidence-backed bullet descriptions.`);
    }
    if (proj.evidenceReferences && proj.evidenceReferences.length > 0) {
      projectsWithEvidence++;
    }
  }

  const evidenceCoverage =
    output.projects.length > 0 ? Math.round((projectsWithEvidence / output.projects.length) * 100) : 0;

  // Disqualify only if there are multiple demonstrably fabricated metrics or >3 unsupported skills
  const disqualified = fabricatedMetrics.length >= 2 || unsupportedSkills.length >= 4;
  const disqualificationReason = disqualified
    ? `Contains ${fabricatedMetrics.length} unverified metric(s) and ${unsupportedSkills.length} unsupported skill(s).`
    : undefined;

  return {
    warnings: [...new Set(warnings)],
    unsupportedSkills: [...new Set(unsupportedSkills)],
    fabricatedMetrics: [...new Set(fabricatedMetrics)],
    missingProjectDescriptions,
    evidenceCoverage,
    disqualified,
    disqualificationReason,
  };
}
