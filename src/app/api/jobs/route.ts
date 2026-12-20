import {isJobChange} from "@/lib/revisions";
import { samePosting, mergePosting, restorePosting } from "@/lib/posting";
import { NextRequest } from "next/server";
import { readData } from "@/lib/store";
import { reanalyseJob, calculateMatch, extractRequirements } from "@/lib/match";
import { isJobCreateBody, readJsonBody } from "@/lib/api-validation";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { commitWorkspace, readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

export async function GET() {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const data = await readData(auth.supabase, auth.userId);
  const jobs = data.jobs.map(reanalyseJob);
  const matches = Object.fromEntries(jobs.map((job) => [
    job.id,
    calculateMatch(data.profile, data.repositories, job),
  ]));
  return privateJson({ jobs, matches });
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, isJobCreateBody, "job details");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;
  const body = parsed.value;
  const description = body.description;
  const extracted = extractRequirements(description);
  const job = {
    id: crypto.randomUUID(),
    title: body.title?.trim() || "Untitled role",
    company: body.company?.trim() || "Unknown company",
    location: body.location?.trim() || "Not specified",
    workType: body.workType?.trim() || "Not specified",
    description,
    requirements: extracted.requirements,
    mandatory: extracted.mandatory,
    preferred: extracted.preferred,
    optional: extracted.optional,
    applyUrl: body.applyUrl?.trim() || "",
    createdAt: new Date().toISOString(),
  };
  const data = versioned.workspace.data;
  const prior = data.jobs.find((item) => !item.mergedInto && samePosting(item, job));
  if (prior) {
    Object.assign(prior, extracted, {archived:false});
    if (!prior.applyUrl) prior.applyUrl = job.applyUrl;
    Object.assign(job, prior);
  } else data.jobs.unshift(job);
  data.matches[job.id] = calculateMatch(data.profile, data.repositories, job);
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson({ job, match: data.matches[job.id] }, saved.revision);
}

export async function PATCH(request:NextRequest){
  const auth=await getAuthenticatedClient();
  if("response" in auth) return auth.response;
  const parsed=await readJsonBody(request,isJobChange,"archive request");
  if(!parsed.ok) return privateJson({error:parsed.error},{status:parsed.status});
  const result=await readWorkspaceForMutation(request,auth.supabase,auth.userId);
  if(!result.ok) return result.response;
  const job=result.workspace.data.jobs.find(item=>item.id===parsed.value.id);
  if(!job) return privateJson({error:"Opportunity not found"},{status:404});
  const change=parsed.value;
  const data=result.workspace.data;
  if("archived" in change){
    if(change.archived) job.archived=true;
    else restorePosting(data,job);
  } else {
    const target=data.jobs.find(item=>item.id===change.mergeInto);
    if(!target || !mergePosting(data,job,target)) return privateJson({error:"Select matching copies of the same posting."},{status:400});
  }
  const saved=await commitWorkspace(auth.supabase,auth.userId,result.workspace);
  if(!saved.ok) return saved.response;
  return versionedJson({ok:true},saved.revision);
}
