import { NextRequest } from "next/server";
import { readData } from "@/lib/store";
import { isApplicationWriteBody, readJsonBody } from "@/lib/api-validation";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { commitWorkspace, readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

export async function GET() {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const data = await readData(auth.supabase, auth.userId);
  return privateJson(data.applications);
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, isApplicationWriteBody, "application details");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;
  const body = parsed.value;
  const data = versioned.workspace.data;
  if (!data.jobs.some((job) => job.id === body.jobId)) {
    return privateJson({ error: "Job not found" }, { status: 404 });
  }
  const existing = data.applications.find((application) => application.jobId === body.jobId && (!body.applicationId || application.id===body.applicationId));
  if(body.applicationId && !existing) return privateJson({error:"Application not found"},{status:404});
  if (existing) {
    existing.status = body.status;
    if (Object.hasOwn(body, "appliedAt")) existing.appliedAt = body.appliedAt ?? null;
    if (Object.hasOwn(body, "followUpAt")) existing.followUpAt = body.followUpAt ?? null;
    if (Object.hasOwn(body, "notes")) existing.notes = body.notes ?? "";
    if (Object.hasOwn(body, "resumeVersion")) {
      if (body.resumeVersion && !data.resumeVersions.some((resume) =>
        resume.id === body.resumeVersion && resume.jobId === body.jobId && resume.originalJobId===existing.originalJobId
      )) {
        return privateJson({ error: "Resume version not found for this opportunity" }, { status: 404 });
      }
      existing.resumeVersion = body.resumeVersion ?? null;
    }
  } else {
    if (body.resumeVersion && !data.resumeVersions.some((resume) =>
      resume.id === body.resumeVersion && resume.jobId === body.jobId && !resume.originalJobId
    )) {
      return privateJson({ error: "Resume version not found for this opportunity" }, { status: 404 });
    }
    data.applications.unshift({
      id: crypto.randomUUID(),
      jobId: body.jobId,
      status: body.status,
      appliedAt: body.appliedAt ?? null,
      followUpAt: body.followUpAt ?? null,
      notes: body.notes ?? "",
      resumeVersion: body.resumeVersion ?? null,
      createdAt: new Date().toISOString(),
    });
  }
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson(data.applications, saved.revision);
}
