import { connectionStatus } from "@/lib/github-connection";
import { reanalyseJob, calculateMatch } from "@/lib/match";
import { getAuthenticatedClient } from "@/lib/supabase/server";
import { githubRevision, versionedJson } from "@/lib/workspace-version";
import { readWorkspace } from "@/lib/store";

export async function GET() {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;

  const workspace = await readWorkspace(auth.supabase, auth.userId);
  const { data } = workspace;
  const jobs = data.jobs.map(reanalyseJob);
  const matches = Object.fromEntries(jobs.map((job) => [
    job.id,
    {...calculateMatch(data.profile, data.repositories, job),
      resumeSkills:calculateMatch(data.profile,data.repositories.filter(r=>!r.private),job).matched},
  ]));
  const resumes = data.resumeVersions;
  return versionedJson({
    connection: connectionStatus(data.github,auth.userId),
    profile: data.profile,
    repositories: data.repositories,
    jobs,
    matches,
    applications: data.applications,
    resumes,
  }, workspace.revision, {headers:{"X-GitHub-Version":githubRevision(data)}});
}
