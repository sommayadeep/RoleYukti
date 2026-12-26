import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { readWorkspaceForMutation, commitWorkspace, versionedJson } from "@/lib/workspace-version";
import { GitHubScanError, verifyAccount } from "@/lib/github-scan";
import { isGitHubTokenBody, readJsonBody } from "@/lib/api-validation";
import { seal, unseal } from "@/lib/token-crypto";
import { syncRepositories } from "@/lib/project-privacy";
import { readData } from "@/lib/store";
import { connectionStatus } from "@/lib/github-connection";

/**
 * GET /api/github/token
 * Returns GitHub connection metadata only (never returns plaintext or encrypted tokens).
 */
export async function GET() {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const {github} = await readData(auth.supabase,auth.userId);
  return privateJson(connectionStatus(github,auth.userId));
}

export async function PUT(request: Request) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const {supabase,userId} = auth;
  const parsed = await readJsonBody(request,isGitHubTokenBody,"GitHub username and token");
  if (!parsed.ok) return privateJson({error:parsed.error},{status:parsed.status});
  const result = await readWorkspaceForMutation(request,supabase,userId,"github");
  if (!result.ok) return result.response;
  const {data} = result.workspace;
  const {username,token} = parsed.value;
  if (data.github?.sealed && data.github.login.toLowerCase() !== username.toLowerCase()) {
    return privateJson({error:"Remove the current connection before changing GitHub accounts."},{status:400});
  }

  let sealed: string;
  try {
    await verifyAccount(username,token);
    sealed = seal(token,userId);
  } catch (error) {
    if (error instanceof GitHubScanError) return privateJson({error:error.message},{status:error.status});
    return privateJson({error:"Cannot encrypt the token. Check the server GITHUB_TOKEN_KEY."},{status:503});
  }

  const syncedAt = data.github?.login.toLowerCase() === username.toLowerCase() ? data.github.syncedAt : undefined;
  data.github = {login:username,sealed,syncedAt};
  try {
    const saved = await commitWorkspace(supabase,userId,result.workspace,"change-github-credential");
    if (!saved.ok) return saved.response;
    // Confirm the authenticated row contains the exact new ciphertext before reporting success.
    const persisted = (await readData(supabase,userId)).github;
    if (persisted?.sealed === sealed && persisted.login === username && unseal(persisted.sealed,userId) === token) {
      return versionedJson(connectionStatus(persisted,userId),saved.revision);
    }
  } catch {
    // Never forward database diagnostics or request contents to the client.
  }
  return privateJson({error:"Could not confirm token storage. Reload and check the connection before retrying."},{status:503});
}

async function connection(request: Request, remove: boolean) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const result = await readWorkspaceForMutation(request,auth.supabase,auth.userId,"github");
  if (!result.ok) return result.response;
  const {data} = result.workspace;
  if (!data.github?.sealed) return privateJson({error:"No saved connection."},{status:400});
  let expired = false;
  if (remove) {
    delete data.github;
  } else {
    try {
      await verifyAccount(data.github.login,unseal(data.github.sealed,auth.userId));
      if (!data.github.rejected) return privateJson({ok:true});
      data.github.rejected = false;
    } catch (error) {
      if (!(error instanceof GitHubScanError && error.status === 401))
        return privateJson({error:error instanceof GitHubScanError ? error.message : "Unable to unlock connection."},{status:error instanceof GitHubScanError ? error.status : 503});
      data.github.rejected = true;
      expired = true;
    }
  }
  if (remove || expired) syncRepositories(data,data.repositories.filter(r=>!r.private));
  const saved = await commitWorkspace(auth.supabase,auth.userId,result.workspace,remove ? "change-github-credential" : undefined);
  if (!saved.ok) return saved.response;
  return versionedJson({expired},saved.revision);
}

export function DELETE(request: Request) { return connection(request,true); }
export function POST(request: Request) { return connection(request,false); }
