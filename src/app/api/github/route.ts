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

  const { username, token } = parsed.value;
  const previous = new Map(
    versioned.workspace.data.repositories.map((repo) => [repo.id, repo])
  );
  try {
    const repositories = await scanGitHubRepositories(username, token, previous);
    versioned.workspace.data.repositories = repositories;
    versioned.workspace.data.profile.links.github = `https://github.com/${username}`;
    const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
    if (!saved.ok) return saved.response;
    return versionedJson(repositories, saved.revision);
  } catch (error) {
    if (error instanceof GitHubScanError) {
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

  const repository = {
    ...versioned.workspace.data.repositories[repositoryIndex],
    bullets: bullets.map((bullet) => bullet.trim()).filter(Boolean),
  };
  versioned.workspace.data.repositories[repositoryIndex] = repository;
  const saved = await commitWorkspace(auth.supabase, auth.userId, versioned.workspace);
  if (!saved.ok) return saved.response;
  return versionedJson({ repository }, saved.revision);
}
