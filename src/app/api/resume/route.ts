import { isDeepStrictEqual } from "node:util";
import { NextRequest } from "next/server";
import { readData } from "@/lib/store";
import { reanalyseJob, calculateMatch } from "@/lib/match";
import { selectResumeProjects } from "@/lib/project-selection";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { isResumeCreateBody, readJsonBody } from "@/lib/api-validation";
import { commitWorkspace, readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

function splitCertificationItems(items: string[]) {
  return items
    .flatMap((item) => item
      .replace(/\s+(?=Google The Big Code\b)/i, "\n")
      .replace(/\s+(?=\d+(?:st|nd|rd|th) place\b)/i, "\n")
      .split(/\n/))
    .map((item) => item.trim())
    .filter((item, index, all) =>
      item && !all.some((other, otherIndex) =>
        index !== otherIndex && item.length > other.length && item.toLowerCase().includes(other.toLowerCase())
      )
    );
}

export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const jobId = request.nextUrl.searchParams.get("jobId");
  const data = await readData(auth.supabase, auth.userId);
  const versions = jobId
    ? data.resumeVersions.filter((resume) => resume.jobId === jobId)
    : data.resumeVersions;
  return privateJson(versions);
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, isResumeCreateBody, "resume request");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;
  const { jobId } = parsed.value;
  const data = versioned.workspace.data;
  const savedJob = data.jobs.find((item) => item.id === jobId);
  if (!savedJob) return privateJson({ error: "Job not found" }, { status: 404 });
  const job = reanalyseJob(savedJob);
  const match = calculateMatch(data.profile, data.repositories, job);
  data.matches[jobId] = match;
  const { repositoryIds, skills } = parsed.value;
  const repositories = repositoryIds ? data.repositories.filter(repo => repositoryIds.includes(repo.id)) : data.repositories;
  const projects = selectResumeProjects(repositories, job, 4, Boolean(repositoryIds));
  const allowed = new Set([...match.matched, ...data.profile.skills]);
  if ((repositoryIds && projects.length !== repositoryIds.length) || skills?.some(skill => !allowed.has(skill))) {
    return privateJson({ error: "Choose indexed projects with evidence and saved skills." }, { status: 400 });
  }

  const resume = {
    id: crypto.randomUUID(),
    jobId,
    content: {
      profile: data.profile,
      title: `${job.title} · ${job.company}`,
      summary: data.profile.summary,
      skills: skills ? [...new Set(skills)] : match.matched.slice(0, 14),
      analysis: match,
      experience: data.profile.experience,
      education: data.profile.education,
      projects,
      certifications: splitCertificationItems(data.profile.certifications),
      matchedRequirements: match?.matched ?? [],
      missingRequirements: match?.missing ?? [],
      unsupportedClaims: [] as string[],
    },
    createdAt: new Date().toISOString(),
  };
  const previous = data.resumeVersions.find(item => item.jobId === jobId &&
    isDeepStrictEqual(item.content, resume.content));
  if (previous) return versionedJson(previous, versioned.workspace.revision);
  data.resumeVersions.unshift(resume);
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson(resume, saved.revision);
}
