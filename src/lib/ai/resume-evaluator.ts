import { matchesSkill } from "../skill-matcher.ts";
import { validateResumeAgainstEvidence } from "./evidence-validator.ts";
import type {
  EvaluatedCandidateResume,
  EvaluationDimension,
  GenerationContext,
  ResumeEvaluation,
  StructuredResumeOutput,
} from "./types";

const FILLER_PHRASES = /\b(passionate|hardworking|team player|synergy|go-getter|results-driven|detail-oriented|leveraged cutting-edge)\b/gi;

/**
 * Deterministically evaluates a structured AI-generated resume across 6 weighted
 * dimensions (JD alignment, project relevance, factual accuracy, skill coverage,
 * writing quality, and ATS readability) on a 0-100 scale.
 */
export function evaluateResume(
  output: StructuredResumeOutput,
  context: GenerationContext
): ResumeEvaluation {
  const validation = validateResumeAgainstEvidence(output, context);

  const fullText = [
    output.summary,
    ...Object.values(output.categorizedSkills).flat(),
    ...output.experience,
    ...output.projects.flatMap((p) => [p.name, ...p.skills, ...p.bullets]),
    ...output.achievements,
  ].join("\n");

  // 1. Job description alignment (25%)
  const allReqs = [...new Set([...context.mandatoryRequirements, ...context.preferredRequirements])];
  const matchedRequirements = allReqs.filter((req) => matchesSkill(fullText, req));
  const missingRequirements = allReqs.filter((req) => !matchesSkill(fullText, req));
  const jdAlignmentScore = allReqs.length > 0
    ? Math.round((matchedRequirements.length / allReqs.length) * 100)
    : 75;

  // 2. Project relevance (25%)
  const shortlistedNames = new Set(context.shortlistedProjects.map((p) => p.name.toLowerCase()));
  const relevantProjectsCount = output.projects.filter((p) => shortlistedNames.has(p.name.toLowerCase())).length;
  const bulletsQuality = output.projects.filter((p) => p.bullets.length >= 2).length;
  const projectRelevanceScore = output.projects.length > 0
    ? Math.round(((relevantProjectsCount / Math.max(1, output.projects.length)) * 60) + ((bulletsQuality / output.projects.length) * 40))
    : 0;

  // 3. Factual accuracy and evidence coverage (25%)
  const penalty = validation.unsupportedSkills.length * 10 + validation.fabricatedMetrics.length * 20 + validation.missingProjectDescriptions.length * 15;
  const factualScore = Math.max(0, Math.min(100, Math.round(validation.evidenceCoverage * 0.6 + 40 - penalty)));

  // 4. Demonstrated skill coverage (15%)
  const listedSkills = Object.values(output.categorizedSkills).flat();
  const matchedListed = listedSkills.filter((s) => context.matchedSkills.some((m) => m.toLowerCase() === s.toLowerCase()));
  const skillCoverageScore = context.matchedSkills.length > 0
    ? Math.min(100, Math.round((matchedListed.length / Math.min(context.matchedSkills.length, 10)) * 100))
    : 70;

  // 5. Professional writing quality (5%) — transparent measurable checks
  const fillerMatches = fullText.match(FILLER_PHRASES) ?? [];
  const allBullets = output.projects.flatMap((p) => p.bullets);
  const duplicateBullets = allBullets.length - new Set(allBullets).size;
  const avgBulletLen = allBullets.length > 0
    ? allBullets.reduce((sum, b) => sum + b.length, 0) / allBullets.length
    : 0;
  const bulletLenOk = avgBulletLen >= 45 && avgBulletLen <= 220 ? 100 : 70;
  const writingScore = Math.max(0, Math.min(100, bulletLenOk - fillerMatches.length * 15 - duplicateBullets * 20));

  // 6. ATS readability (5%)
  const formattingWarnings: string[] = [];
  if (!output.summary.trim()) formattingWarnings.push("Missing professional summary.");
  if (Object.keys(output.categorizedSkills).length === 0) formattingWarnings.push("Missing categorized skills.");
  if (output.projects.length === 0) formattingWarnings.push("No projects included.");
  const atsScore = Math.max(0, 100 - formattingWarnings.length * 25);

  const dimensions: EvaluationDimension[] = [
    { name: "Job description alignment", weight: 0.25, score: jdAlignmentScore, notes: `${matchedRequirements.length}/${allReqs.length} requirements addressed.` },
    { name: "Project relevance", weight: 0.25, score: projectRelevanceScore, notes: `${relevantProjectsCount}/${output.projects.length} shortlisted projects with detailed bullets.` },
    { name: "Factual accuracy & evidence", weight: 0.25, score: factualScore, notes: `${validation.evidenceCoverage}% project evidence coverage.` },
    { name: "Demonstrated skill coverage", weight: 0.15, score: skillCoverageScore, notes: `${matchedListed.length} matched skills highlighted.` },
    { name: "Professional writing quality", weight: 0.05, score: writingScore, notes: `${fillerMatches.length} filler phrases, ${duplicateBullets} duplicate bullets.` },
    { name: "ATS readability", weight: 0.05, score: atsScore, notes: `${formattingWarnings.length} formatting warnings.` },
  ];

  const overallScore = validation.disqualified
    ? 0
    : Math.round(dimensions.reduce((sum, d) => sum + d.score * d.weight, 0));

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  if (jdAlignmentScore >= 75) strengths.push("Strong alignment with target job requirements.");
  else weaknesses.push("Could address more target job requirements.");
  if (factualScore >= 80) strengths.push("Well-grounded in verified repository and profile evidence.");
  else weaknesses.push("Contains unverified claims or limited evidence references.");
  if (projectRelevanceScore >= 80) strengths.push("Selected projects are highly relevant with clear technical bullets.");

  return {
    overallScore,
    dimensions,
    matchedRequirements,
    missingRequirements,
    unsupportedClaims: [...validation.unsupportedSkills, ...validation.fabricatedMetrics],
    evidenceCoverage: validation.evidenceCoverage,
    repeatedKeywords: [],
    redundantStatements: duplicateBullets > 0 ? ["Contains duplicate project bullets."] : [],
    projectRelevanceExplanations: output.projects.map((p) => `${p.name}: ${p.bullets.length} evidence-backed bullets.`),
    formattingWarnings,
    disqualified: validation.disqualified,
    disqualificationReason: validation.disqualificationReason,
    strengths,
    weaknesses,
  };
}

export function compareAndRecommend(
  candidates: EvaluatedCandidateResume[]
): { recommended: EvaluatedCandidateResume; alternative?: EvaluatedCandidateResume; explanation: string } {
  const sorted = [...candidates].sort((a, b) => {
    if (a.evaluation.disqualified !== b.evaluation.disqualified) {
      return a.evaluation.disqualified ? 1 : -1;
    }
    return b.evaluation.overallScore - a.evaluation.overallScore;
  });

  const recommended = sorted[0];
  const alternative = sorted[1];

  const explanation = alternative
    ? `Recommended ${recommended.provider} (${recommended.model}) with an internal quality score of ${recommended.evaluation.overallScore}/100 vs ${alternative.provider} (${alternative.model}) at ${alternative.evaluation.overallScore}/100.`
    : `Selected ${recommended.provider} (${recommended.model}) with an internal quality score of ${recommended.evaluation.overallScore}/100.`;

  return { recommended, alternative, explanation };
}
