import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { readWorkspaceForMutation, commitWorkspace, versionedJson } from "@/lib/workspace-version";
import { GitHubScanError, verifyAccount } from "@/lib/github-scan";
import { unseal } from "@/lib/token-crypto";
import { syncRepositories } from "@/lib/project-privacy";

async function connection(request: Request, remove: boolean) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const result = await readWorkspaceForMutation(request,auth.supabase,auth.userId);
  if (!result.ok) return result.response;
  const {data} = result.workspace;
  if (!data.github?.sealed) return privateJson({error:"No saved connection."},{status:400});
  let expired = false;
  if (!remove) {
    try {
      await verifyAccount(data.github.login,unseal(data.github.sealed,auth.userId));
      return privateJson({ok:true});
    } catch (error) {
      if (!(error instanceof GitHubScanError && error.status === 401))
        return privateJson({error:error instanceof GitHubScanError ? error.message : "Unable to unlock connection."},{status:502});
      expired = true;
    }
  }
  delete data.github;
  syncRepositories(data,data.repositories.filter(r=>!r.private));
  const saved = await commitWorkspace(auth.supabase,auth.userId,result.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson({expired},saved.revision);
}

export function DELETE(request: Request) { return connection(request,true); }
export function POST(request: Request) { return connection(request,false); }
