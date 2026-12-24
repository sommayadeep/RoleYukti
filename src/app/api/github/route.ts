import { eligible, syncRepositories, validSharing, type Sharing } from "@/lib/project-privacy";
import { seal, unseal } from "@/lib/token-crypto";

import {requestStatus} from "@/lib/request-limit";
import { NextRequest } from "next/server";
import { isGitHubScanBody, isRepositoryBulletUpdate, readJsonBody } from "@/lib/api-validation";
import { scanGitHubRepositories, GitHubScanError } from "@/lib/github-scan";
import { readData } from "@/lib/store";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import {
  commitWorkspace,
  readWorkspaceForMutation,
  versionedJson,
} from "@/lib/workspace-version";

export async function GET() {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const data = await readData(auth.supabase, auth.userId);
  return privateJson(data.repositories);
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const status=await requestStatus(auth.supabase,auth.userId,"github");
  if(status!==200) return privateJson({error:status===429?"Request limit reached. Retry in one minute.":"Request limits unavailable. Retry later."},{status});
  const parsed = await readJsonBody(request, isGitHubScanBody, "GitHub scan request");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;

  const { username, retry } = parsed.value;
  const data = versioned.workspace.data;
  const supplied = parsed.value.token?.trim();
  let token = supplied;
  let sealed = data.github?.sealed;
  try {
    if (supplied) sealed = seal(supplied,auth.userId);
    else if (sealed) token = unseal(sealed,auth.userId);
  } catch {
    return privateJson({error:"Cannot access saved credentials. Check server GITHUB_TOKEN_KEY or replace the token."},{status:503});
  }
  const previous = new Map(
    versioned.workspace.data.repositories.map((repo) => [repo.id, repo])
  );
  try {
    const repositories = await scanGitHubRepositories(username, token, previous, retry);
    syncRepositories(data,repositories);
    data.github = {login:username,sealed,syncedAt:new Date().toISOString()};
    versioned.workspace.data.profile.links.github = `https://github.com/${username}`;
    const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
    if (!saved.ok) return saved.response;
    return versionedJson(repositories, saved.revision);
  } catch (error) {
    if (error instanceof GitHubScanError) {
      if (error.status === 401 && !supplied) {
        delete data.github;
        syncRepositories(data,data.repositories.filter(r=>!r.private));
        const saved = await commitWorkspace(auth.supabase,auth.userId,versioned.workspace);
        if (!saved.ok) return saved.response;
      }
      return privateJson({ error: error.message }, { status: error.status });
    }
    throw error;
  }
}

export async function PUT(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, isRepositoryBulletUpdate, "repository bullet update");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;

  const { repositoryId, bullets } = parsed.value;
  const repositoryIndex = versioned.workspace.data.repositories.findIndex(
    (repository) => repository.id === repositoryId
  );
  if (repositoryIndex < 0) {
    return privateJson({ error: "Repository not found in your workspace" }, { status: 404 });
  }

  if (versioned.workspace.data.repositories[repositoryIndex].private) return privateJson({error:"Use private project settings."},{status:400});
  const repository = {
    ...versioned.workspace.data.repositories[repositoryIndex],
    bullets: bullets.map((bullet) => bullet.trim()).filter(Boolean),
  };
  versioned.workspace.data.repositories[repositoryIndex] = repository;
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson({ repository }, saved.revision);
}

function sharingRequest(value: unknown): value is {id:number; sharing:Sharing} {
  const input = value as {id:number; sharing:unknown};
  return Number.isSafeInteger(input?.id) && validSharing(input.sharing);
}

export async function PATCH(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request,sharingRequest,"sharing preferences (use plain text without links or secrets)");
  if (!parsed.ok) return privateJson({error:parsed.error},{status:parsed.status});
  const result = await readWorkspaceForMutation(request,auth.supabase,auth.userId);
  if (!result.ok) return result.response;
  const data = result.workspace.data;
  const repo = data.repositories.find(r=>r.id===parsed.value.id);
  if (!repo || (repo.private && !data.github?.sealed)) return privateJson({error:"Rescan this repository."},{status:409});
  repo.sharing = parsed.value.sharing;
  repo.permission = crypto.randomUUID();
  data.matches = {};
  const saved = await commitWorkspace(auth.supabase,auth.userId,result.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson({enabled:eligible(repo,true)},saved.revision);
}
