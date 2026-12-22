import { NextRequest } from "next/server";
import { runDualResumeGeneration } from "@/lib/ai/orchestrator";
import type { EvaluatedCandidateResume } from "@/lib/ai/types";
import { isResumeCreateBody, readJsonBody } from "@/lib/api-validation";
import { calculateMatch, reanalyseJob } from "@/lib/match";
import { selectResumeProjects } from "@/lib/project-selection";
import { requestStatus } from "@/lib/request-limit";
import type { ResumeProject } from "@/lib/resume-latex";
import type { Data, Job, Match, ResumeVersion } from "@/lib/store";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { commitWorkspace, readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

function toResumeVersion(
  candidate: EvaluatedCandidateResume,
  generationId: string,
  job: Job,
  match: Match,
  data: Data
): ResumeVersion {
  const skills = Object.values(candidate.output.categorizedSkills).flat();
  const projects: ResumeProject[] = candidate.output.projects.map((p) => ({
    name: p.name,
    url: p.githubUrl,
    skills: p.skills,
    description: "",
    bullets: p.bullets,
    evidence: p.evidenceReferences,
  }));

  return {
    id: candidate.id,
    jobId: job.id,
    provider: candidate.provider,
    model: candidate.model,
    generationId,
    evaluation: candidate.evaluation as unknown as Record<string, unknown>,
    content: {
      profile: data.profile,
      title: `${job.title} · ${job.company}`,
      skills,
      categorizedSkills: candidate.output.categorizedSkills,
      summary: candidate.output.summary,
      experience: candidate.output.experience,
      analysis: match,
      education: data.profile.education,
      projects,
      achievements: candidate.output.achievements,
      certifications: candidate.output.certifications.length
        ? candidate.output.certifications
        : [...new Set(data.profile.certifications)],
      matchedRequirements: candidate.evaluation.matchedRequirements,
      missingRequirements: candidate.evaluation.missingRequirements,
      unsupportedClaims: candidate.validationWarnings,
    },
    createdAt: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;

  const limitStatus = await requestStatus(auth.supabase, auth.userId, "export");
  if (limitStatus !== 200) {
    return privateJson(
      { error: limitStatus === 429 ? "Request limit reached. Retry in one minute." : "Request limits unavailable." },
      { status: limitStatus }
    );
  }

  const parsed = await readJsonBody(request, isResumeCreateBody, "AI resume generation request");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });

  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;

  const { jobId, repositoryIds } = parsed.value;
  const data = versioned.workspace.data;
  const savedJob = data.jobs.find((item) => item.id === jobId);
  if (!savedJob) return privateJson({ error: "Job not found" }, { status: 404 });

  const job = reanalyseJob(savedJob);
  const match = calculateMatch(data.profile, data.repositories, job);
  data.matches[jobId] = match;

  const candidateRepos = repositoryIds
    ? data.repositories.filter((repo) => repositoryIds.includes(repo.id))
    : data.repositories;

  const selectedProjects = selectResumeProjects(candidateRepos, job, 4, Boolean(repositoryIds));
  const selectedNames = new Set(selectedProjects.map((p) => p.name));
  const shortlistedRepos = candidateRepos.filter((r) => selectedNames.has(r.name));

  const generation = await runDualResumeGeneration({
    profile: data.profile,
    job,
    match,
    shortlistedRepos,
  });

  const createdVersions: ResumeVersion[] = [];
  if (generation.alternative) {
    const altVersion = toResumeVersion(generation.alternative, generation.generationId, job, match, data);
    data.resumeVersions.unshift(altVersion);
    createdVersions.push(altVersion);
  }
  const recVersion = toResumeVersion(generation.recommended, generation.generationId, job, match, data);
  data.resumeVersions.unshift(recVersion);
  createdVersions.push(recVersion);

  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;

  return versionedJson(
    {
      generation,
      versions: createdVersions,
      recommendedVersionId: recVersion.id,
      alternativeVersionId: generation.alternative?.id,
    },
    saved.revision
  );
}
