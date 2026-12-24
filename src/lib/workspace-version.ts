import { privateJson } from "@/lib/supabase/server";
import {
  readWorkspace,
  WorkspaceConflictError,
  writeWorkspace,
  workspaceForCommit,
  type Workspace,
} from "@/lib/store";
import type { SupabaseClient } from "@supabase/supabase-js";

type VersionedResult =
  | { ok: true; workspace: Workspace }
  | { ok: false; response: Response };

type CommitResult =
  | { ok: true; revision: string }
  | { ok: false; response: Response };

export const WORKSPACE_CONFLICT_MESSAGE =
  "Your workspace changed in another request. Reload it before saving again.";

const WORKSPACE_VERSION_HEADER = "X-Workspace-Version";

export function versionedJson(body: unknown, revision: string | null, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set(WORKSPACE_VERSION_HEADER, revision ?? "0");
  return privateJson(body, { ...init, headers });
}

export async function readWorkspaceForMutation(
  request: Request,
  supabase: SupabaseClient,
  userId: string
): Promise<VersionedResult> {
  const header = request.headers.get(WORKSPACE_VERSION_HEADER.toLowerCase());
  if (!header) {
    return {
      ok: false,
      response: privateJson({ error: "Reload your workspace before saving." }, { status: 428 }),
    };
  }
  const expectedRevision = header === "0" ? null : header;
  const workspace = await readWorkspace(supabase, userId);
  if (workspace.revision !== expectedRevision) {
    return {
      ok: false,
      response: privateJson({ error: WORKSPACE_CONFLICT_MESSAGE }, { status: 409 }),
    };
  }
  return { ok: true, workspace };
}

export async function commitWorkspace(
  supabase: SupabaseClient,
  userId: string,
  workspace: Workspace,
  operation?: "change-github-credential"
): Promise<CommitResult> {
  try {
    const revision = await writeWorkspace(supabase, userId, workspaceForCommit(workspace,operation === "change-github-credential"), workspace.revision);
    return { ok: true, revision };
  } catch (error) {
    if (error instanceof WorkspaceConflictError) {
      return {
        ok: false,
        response: privateJson({ error: WORKSPACE_CONFLICT_MESSAGE }, { status: 409 }),
      };
    }
    throw error;
  }
}
