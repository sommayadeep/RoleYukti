import { checkAccess } from "@/lib/github-access";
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

/**
 * POST /api/resume/generate
 * Runs concurrent Groq + Gemini resume generation, evaluates both, and persists versions.
 */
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
  if (repositoryIds && selectedProjects.length !== repositoryIds.length)
    return privateJson({error:"Check project permissions and evidence."},{status:400});
  const denied = await checkAccess(auth,versioned.workspace,selectedProjects);
  if (denied) return denied;
  const publicIds = new Set(selectedProjects.filter(p=>!p.private).map(p=>p.repositoryId));
  const shortlistedRepos = candidateRepos.filter(r=>!r.private && publicIds.has(r.id));

  const generation = await runDualResumeGeneration({
    profile: data.profile,
    job,
    match:calculateMatch(data.profile,shortlistedRepos,job),
    bypassCache:true,
    shortlistedRepos,
  });

  // Merge locally after provider calls. Keep the ranked order and immutable IDs.
  function mergeProjects(version: ResumeVersion) {
    const generated = version.content.projects as ResumeProject[];
    version.content.projects = selectedProjects.map(p => {
      const draft = generated.find(g=>g.url===p.url && g.name===p.name);
      return p.private || !draft ? p : {...draft,repositoryId:p.repositoryId};
    });
    return version;
  }
  const createdVersions: ResumeVersion[] = [];
  if (generation.alternative) {
    const altVersion = mergeProjects(toResumeVersion(generation.alternative, generation.generationId, job, match, data));
    data.resumeVersions.unshift(altVersion);
    createdVersions.push(altVersion);
  }
  const recVersion = mergeProjects(toResumeVersion(generation.recommended, generation.generationId, job, match, data));
  data.resumeVersions.unshift(recVersion);
  createdVersions.push(recVersion);

  for (const candidate of [generation.recommended,generation.alternative]) {
    if (!candidate) continue;
    const version = createdVersions.find(v=>v.id===candidate.id)!;
    candidate.output.projects = (version.content.projects as ResumeProject[]).map(p=>({
      name:p.name,githubUrl:p.url,skills:p.skills ?? [],bullets:p.bullets ?? [],evidenceReferences:p.evidence ?? []
    }));
  }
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
