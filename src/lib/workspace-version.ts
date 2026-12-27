import { createHash } from "node:crypto";
import { syncRepositories } from "@/lib/project-privacy";
import type { Data } from "@/lib/store";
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
  "Workspace changed. Review the latest changes before retrying.";

const WORKSPACE_VERSION_HEADER = "X-Workspace-Version";

// A stale workspace revision is safe for GitHub-only operations when every
// GitHub input is unchanged. The client only receives an opaque validator.
export function githubRevision(data: Data) {
  return createHash("sha256").update(JSON.stringify([
    data.github, data.profile.links.github, data.repositories
  ])).digest("base64url");
}

export function versionedJson(body: unknown, revision: string | null, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set(WORKSPACE_VERSION_HEADER, revision ?? "0");
  return privateJson(body, { ...init, headers });
}

export async function readWorkspaceForMutation(
  request: Request,
  supabase: SupabaseClient,
  userId: string,
  scope?: "github"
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
  const unchanged = scope === "github" &&
    request.headers.get("X-GitHub-Version") === githubRevision(workspace.data);
  if (workspace.revision !== expectedRevision && !unchanged) {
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
  operation?: "change-github-credential" | "sync-github"
): Promise<CommitResult> {
  try {
    const revision = await writeWorkspace(supabase, userId, workspaceForCommit(workspace,operation === "change-github-credential"), workspace.revision,workspace.original);
    return { ok: true, revision };
  } catch (error) {
    if (error instanceof WorkspaceConflictError) {
      // Retry the commit once without repeating GitHub calls. Reapply revocations
      // to current resumes and preserve other edits, including profile fields.
      if (operation === "sync-github") {
        const latest = await readWorkspace(supabase,userId);
        if (githubRevision(latest.data) === githubRevision(workspace.original ?? workspace.data)) {
          syncRepositories(latest.data,workspace.data.repositories);
          latest.data.github = workspace.data.github;
          latest.data.profile.links.github = workspace.data.profile.links.github;
          return commitWorkspace(supabase,userId,latest);
        }
      }
      return {
        ok: false,
        response: privateJson({ error: WORKSPACE_CONFLICT_MESSAGE }, { status: 409 }),
      };
    }
    throw error;
  }
}
