import { validSharing, reviewProjects } from "@/lib/project-privacy";
import { checkAccess } from "@/lib/github-access";
import {isRevision} from "@/lib/revisions";
import type {ResumeProject} from "@/lib/resume-latex";
import { tailor, reviewClaims } from "@/lib/tailor";
import { isDeepStrictEqual } from "node:util";
import { NextRequest } from "next/server";
import { readData } from "@/lib/store";
import { reanalyseJob, calculateMatch } from "@/lib/match";
import { selectResumeProjects } from "@/lib/project-selection";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { isResumeCreateBody, readJsonBody } from "@/lib/api-validation";
import { commitWorkspace, readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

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
  const match = calculateMatch(data.profile, data.repositories.filter(r=>!r.private), job);
  data.matches[jobId] = match;
  const { repositoryIds, skills } = parsed.value;
  const repositories = repositoryIds ? data.repositories.filter(repo => repositoryIds.includes(repo.id)) : data.repositories;
  const projects = selectResumeProjects(repositories, job, 4, Boolean(repositoryIds));
  const denied = await checkAccess(auth,versioned.workspace,projects);
  if (denied) return denied;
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
      ...tailor(data.profile, job, skills ?? match.matched.slice(0,14)),
      analysis: match,
      education: data.profile.education,
      projects,
      certifications: [...new Set(data.profile.certifications)],
      matchedRequirements: match?.matched ?? [],
      missingRequirements: match?.missing ?? [],
      unsupportedClaims: [] as string[],
    },
    createdAt: new Date().toISOString(),
  };
  resume.content.unsupportedClaims=reviewClaims(resume.content);
  const previous = data.resumeVersions.find(item => !item.archived && item.jobId === jobId &&
    isDeepStrictEqual(item.content, resume.content));
  if (previous) return versionedJson(previous, versioned.workspace.revision);
  data.resumeVersions.unshift(resume);
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson(resume, saved.revision);
}

export async function PATCH(request:NextRequest){
  const auth=await getAuthenticatedClient();
  if("response" in auth) return auth.response;
  const parsed=await readJsonBody(request,isRevision,"version changes");
  if(!parsed.ok) return privateJson({error:parsed.error},{status:parsed.status});
  const result=await readWorkspaceForMutation(request,auth.supabase,auth.userId);
  if(!result.ok) return result.response;
  const edit=parsed.value;
  const list=result.workspace.data.resumeVersions;
  const original=list.find(item=>item.id===edit.id);
  if(!original) return privateJson({error:"Version not found"},{status:404});
  const now=new Date().toISOString();
  if("archived" in edit){
    original.archived=edit.archived;
    original.updatedAt=now;
  } else {
    const projects=original.content.projects as ResumeProject[];
    if(!Array.isArray(projects) || projects.length!==edit.bullets.length) return privateJson({error:"Project list changed"},{status:409});
    const repos = result.workspace.data.repositories;
    if (!reviewProjects(projects,repos))
      return privateJson({error:"Permissions changed. Generate a new version."},{status:409});
    for (const [i,project] of projects.entries()) {
      if (!project.private) continue;
      const sharing = repos.find(r=>r.id===project.repositoryId)?.sharing;
      const title = (edit.privateTitles?.[i] ?? project.name).trim();
      const description = edit.bullets[i].join(" ").trim();
      if (!title || !sharing || (!sharing.details && description) || !validSharing({...sharing,title,description}))
        return privateJson({error:"Review the private title and description. Enable details first and omit sensitive text and links."},{status:400});
    }
    const content={...original.content,title:edit.title.trim(),summary:edit.summary,experience:edit.experience,
      order:edit.order,projects:projects.map((project,index)=>({...project,
        name:project.private ? (edit.privateTitles?.[index] ?? project.name).trim() : project.name,
        description:"",bullets:edit.bullets[index]}))};
    const revised={...content,unsupportedClaims:reviewClaims(content as unknown as import("@/lib/resume-latex").ResumeContent)};
    if(list.some(item=>!item.archived && item.jobId===original.jobId && isDeepStrictEqual(item.content,revised))){
      return versionedJson({duplicate:true},result.workspace.revision);
    }
    list.unshift({id:crypto.randomUUID(),jobId:original.jobId,content:revised,createdAt:now,updatedAt:now,parentId:original.id,originalJobId:original.originalJobId});
  }
  const saved=await commitWorkspace(auth.supabase,auth.userId,result.workspace);
  if(!saved.ok) return saved.response;
  return versionedJson({ok:true},saved.revision);
}
