import type { SupabaseClient } from "@supabase/supabase-js";
import type { Workspace } from "./store";
import type { ResumeProject } from "./resume-latex";
import { verifyPrivateRepo, GitHubScanError } from "./github-scan";
import { syncRepositories } from "./project-privacy";
import { unseal } from "./token-crypto";
import { commitWorkspace } from "./workspace-version";
import { privateJson } from "./supabase/server";

export async function checkAccess(auth:{userId:string;supabase:SupabaseClient}, workspace:Workspace, projects:ResumeProject[]) {
  const {data} = workspace;
  const restricted = projects.filter(p=>p.private);
  if (!restricted.length) return;
  const revoked = new Set<number>();
  try {
    const token = unseal(data.github?.sealed ?? "",auth.userId);
    await Promise.all(restricted.map(async project=>{
      const repo = data.repositories.find(r=>r.private && r.id===project.repositoryId);
      if (!repo) throw new Error();
      try {
        if (!await verifyPrivateRepo(repo,token)) revoked.add(repo.id);
      } catch(error) {
        if (!(error instanceof GitHubScanError && error.status===404)) throw error;
        revoked.add(repo.id);
      }
    }));
  } catch(error) {
    if (!(error instanceof GitHubScanError && error.status===401))
      return privateJson({error:"Cannot verify private project access. Check the connection and retry."},{status:503});
    if (data.github) data.github.rejected = true;
    for (const r of data.repositories) if (r.private) revoked.add(r.id);
  }
  if (revoked.size) {
    syncRepositories(data,data.repositories.filter(r=>!revoked.has(r.id)));
    const saved = await commitWorkspace(auth.supabase,auth.userId,workspace);
    if (!saved.ok) return saved.response;
    return privateJson({error:"Repository access changed. Refresh and rescan before continuing."},{status:403});
  }
}
