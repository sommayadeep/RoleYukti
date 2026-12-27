import { createHash } from "node:crypto";
import { buildProjectEvidence } from "../project-evidence.ts";
import { selectResumeProjects } from "../project-selection.ts";
import { categoryFor } from "../skill-matcher.ts";
import type { CareerProfile, Job, Match, Repository } from "../store";
import { tailor } from "../tailor.ts";
import { validateResumeAgainstEvidence } from "./evidence-validator.ts";
import { buildGenerationContext, buildResumePrompt } from "./prompts.ts";
import { GeminiProvider } from "./providers/gemini.ts";
import { GroqProvider } from "./providers/groq.ts";
import { compareAndRecommend, evaluateResume } from "./resume-evaluator.ts";
import type {
  AIProvider,
  DualGenerationResult,
  EvaluatedCandidateResume,
  GenerationStage,
  ProviderResult,
  StructuredResumeOutput,
} from "./types";

const generationCache = new Map<string, DualGenerationResult>();

export function clearGenerationCache(): void {
  generationCache.clear();
}

function computeInputHash(jobId: string, profile: CareerProfile, repos: Repository[]): string {
  const payload = JSON.stringify({
    jobId,
    skills: profile.skills,
    experience: profile.experience,
    repos: repos.map((r) => ({ id: r.id, sha: r.sha, bullets: r.bullets })),
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

function buildDeterministicFallback(
  profile: CareerProfile,
  job: Job,
  match: Match,
  shortlistedRepos: Repository[]
): StructuredResumeOutput {
  const tailored = tailor(profile, job, match.matched.slice(0, 14));
  const selectedProjects = selectResumeProjects(shortlistedRepos, job, 4, true);

  const categorizedSkills: Record<string, string[]> = {};
  for (const skill of tailored.skills) {
    const cat = categoryFor(skill);
    if (!categorizedSkills[cat]) categorizedSkills[cat] = [];
    categorizedSkills[cat].push(skill);
  }

  return {
    summary: tailored.summary || `Candidate for ${job.title} at ${job.company}.`,
    categorizedSkills,
    experience: tailored.experience,
    projects: selectedProjects.map((p) => {
      const repo = shortlistedRepos.find((r) => r.name === p.name);
      const ev = repo ? buildProjectEvidence(repo) : undefined;
      return {
        name: p.name,
        githubUrl: p.url,
        skills: p.skills,
        bullets: p.bullets,
        evidenceReferences: ev?.relevantCodePaths ?? [],
      };
    }),
    achievements: [],
    certifications: [...new Set(profile.certifications)],
    evidenceReferences: shortlistedRepos.flatMap((r) => r.evidence ?? []).slice(0, 10),
    missingRequirements: match.missing,
  };
}

/**
 * Executes dual-model resume generation concurrently (Groq + Gemini),
 * validates outputs against repository evidence, evaluates quality,
 * and falls back to the deterministic engine if both providers fail.
 */
export async function runDualResumeGeneration(options: {
  profile: CareerProfile;
  job: Job;
  match: Match;
  shortlistedRepos: Repository[];
  providers?: AIProvider[];
  bypassCache?: boolean;
}): Promise<DualGenerationResult> {
  const { profile, job, match, shortlistedRepos, bypassCache = false } = options;
  const cacheKey = computeInputHash(job.id, profile, shortlistedRepos);
  if (!bypassCache && generationCache.has(cacheKey)) {
    return generationCache.get(cacheKey)!;
  }

  const stagesCompleted: GenerationStage[] = [
    "preparing_profile",
    "analyzing_evidence",
    "selecting_projects",
  ];

  const context = buildGenerationContext(profile, job, match, shortlistedRepos);
  const prompt = buildResumePrompt(context);

  const aiEnabled = process.env.AI_GENERATION_ENABLED !== "false";
  const providers: AIProvider[] = options.providers ?? [new GroqProvider(), new GeminiProvider()];

  stagesCompleted.push("generating_groq", "generating_gemini");

  const results: ProviderResult[] = aiEnabled
    ? await Promise.all(providers.map((provider) => provider.generate(prompt)))
    : providers.map((provider) => ({
        provider: provider.name,
        model: provider.model,
        status: "disabled" as const,
        error: "AI generation is disabled.",
        latencyMs: 0,
      }));

  stagesCompleted.push("validating_content", "evaluating_resumes");

  const providerStatuses: DualGenerationResult["providerStatuses"] = {
    groq: { status: "disabled", model: "openai/gpt-oss-120b", latencyMs: 0 },
    gemini: { status: "disabled", model: "gemini-3.1-flash-lite", latencyMs: 0 },
  };

  const candidates: EvaluatedCandidateResume[] = [];

  for (const res of results) {
    providerStatuses[res.provider] = {
      status: res.status,
      model: res.model,
      error: res.error,
      latencyMs: res.latencyMs,
    };
    if (res.status === "success" && res.output) {
      const validation = validateResumeAgainstEvidence(res.output, context);
      const evaluation = evaluateResume(res.output, context);
      candidates.push({
        id: crypto.randomUUID(),
        provider: res.provider,
        model: res.model,
        output: res.output,
        evaluation,
        validationWarnings: validation.warnings,
        tokenUsage: res.tokenUsage,
        latencyMs: res.latencyMs,
      });
    }
  }

  let usedFallback = false;
  if (candidates.length === 0) {
    usedFallback = true;
    const fallbackOutput = buildDeterministicFallback(profile, job, match, shortlistedRepos);
    const validation = validateResumeAgainstEvidence(fallbackOutput, context);
    const evaluation = evaluateResume(fallbackOutput, context);
    candidates.push({
      id: crypto.randomUUID(),
      provider: "deterministic",
      model: "roleyukti-deterministic-v1",
      output: fallbackOutput,
      evaluation,
      validationWarnings: validation.warnings,
      latencyMs: 0,
    });
  }

  const { recommended, alternative, explanation } = compareAndRecommend(candidates);
  stagesCompleted.push("preparing_preview");

  const finalResult: DualGenerationResult = {
    generationId: crypto.randomUUID(),
    jobId: job.id,
    recommended,
    alternative,
    recommendationExplanation: explanation,
    providerStatuses,
    usedFallback,
    stagesCompleted,
    createdAt: new Date().toISOString(),
  };

  if (!usedFallback && !bypassCache) {
    generationCache.set(cacheKey, finalResult);
  }
  return finalResult;
}
