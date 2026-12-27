import type { SupabaseClient } from "@supabase/supabase-js";

export type CareerProfile = {
  name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  summary: string;
  education: string;
  cgpa: string;
  graduationYear: string;
  skills: string[];
  experience: string[];
  projects: string[];
  certifications: string[];
  links: { github: string; linkedin: string; portfolio: string };
};

/** Structured evidence record extracted from a scanned GitHub repository. */
export type ProjectEvidenceRecord = {
  repositoryId: number;
  name: string;
  githubUrl: string;
  commitSha: string;
  objective: string;
  problemSolved: string;
  implementedFeatures: string[];
  documentedFeatures: string[];
  plannedFeatures: string[];
  mockedOrSimulated: string[];
  unverifiedClaims: string[];
  verifiedTechnologies: string[];
  architecture: string[];
  algorithms: string[];
  evaluationMetrics: string[];
  documentedResults: string[];
  relevantCodePaths: string[];
  implementationStatus: "implemented" | "prototype" | "documented" | "planned";
  evidenceReferences: string[];
  lastScannedAt: string;
};

export type Repository = {
  private?: boolean;
  owner?: string;
  defaultBranch?: string;
  indexError?: string;
  permission?: string;
  sharing?: import("./project-privacy").Sharing;
  findings?: import("./evidence").Finding[];
  sha?: string;
  pending?: string[];
  evidence?: string[];
  analysedAt?: string;
  partial?: boolean;
  projectEvidence?: ProjectEvidenceRecord;
  id: number;
  name: string;
  description: string;
  language: string | null;
  languages: string[];
  topics: string[];
  stars: number;
  updatedAt: string;
  url: string;
  bullets: string[];
};

export type Job = {
  mergedInto?:string;
  archived?:boolean;
  id: string;
  title: string;
  company: string;
  location: string;
  workType: string;
  description: string;
  requirements: string[];
  mandatory: string[];
  preferred: string[];
  optional?: string[];
  applyUrl: string;
  createdAt: string;
};

export type Match = {
  eligibility: import("./eligibility").Check[];
  engine: string;
  confidence: string;
  confidenceReason:string;
  inferred: string[];
  transferable: string[];
  reasons: string[];
  jobId: string;
  score: number | null;
  categoryScores: { label: string; score: number | null }[];
  matched: string[];
  missing: string[];
  relevantProjectIds?: number[];
  relevantProjects: string[];
  eligibilityFlags: string[];
};

export type Application = {
  originalJobId?:string;
  id: string;
  jobId: string;
  status: string;
  appliedAt: string | null;
  followUpAt: string | null;
  notes: string;
  resumeVersion: string | null;
  createdAt: string;
};

export type ResumeVersion = {
  originalJobId?:string;
  archived?:boolean; updatedAt?:string; parentId?:string;
  provider?: string;
  model?: string;
  generationId?: string;
  evaluation?: Record<string, unknown>;
  id: string;
  jobId: string;
  content: Record<string, unknown>;
  createdAt: string;
};

/** Root per-user workspace state persisted in Supabase career_workspaces. */
export type Data = {
  github?: { login: string; sealed?: string; syncedAt?: string; rejected?: boolean };
  profile: CareerProfile;
  repositories: Repository[];
  jobs: Job[];
  matches: Record<string, Match>;
  applications: Application[];
  resumeVersions: ResumeVersion[];
};

export type Workspace = {
  original: Data;
  data: Data;
  revision: string | null;
};

export class WorkspaceConflictError extends Error {
  constructor() {
    super("The workspace changed while this update was being saved");
    this.name = "WorkspaceConflictError";
  }
}

const defaultData: Data = {
  profile: {
    name: "",
    email: "",
    phone: "",
    location: "",
    headline: "",
    summary: "",
    education: "",
    cgpa: "",
    graduationYear: "",
    skills: [],
    experience: [],
    projects: [],
    certifications: [],
    links: { github: "", linkedin: "", portfolio: "" },
  },
  repositories: [],
  jobs: [],
  matches: {},
  applications: [],
  resumeVersions: [],
};

function normalizeData(data: Partial<Data> | null | undefined): Data {
  return {
    ...defaultData,
    ...data,
    profile: {
      ...defaultData.profile,
      ...data?.profile,
      links: { ...defaultData.profile.links, ...data?.profile?.links },
      skills: data?.profile?.skills ?? [],
      experience: data?.profile?.experience ?? [],
      projects: data?.profile?.projects ?? [],
      certifications: data?.profile?.certifications ?? [],
    },
    repositories: (data?.repositories ?? []).map((repo) => ({
      ...repo,
      bullets: Array.isArray(repo.bullets)
        ? repo.bullets.filter((bullet): bullet is string => typeof bullet === "string")
        : [],
    })),
    jobs: data?.jobs ?? [],
    matches: data?.matches ?? {},
    applications: data?.applications ?? [],
    resumeVersions: data?.resumeVersions ?? [],
  };
}

export async function readWorkspace(supabase: SupabaseClient, userId: string): Promise<Workspace> {
  const { data: workspace, error } = await supabase
    .from("career_workspaces")
    .select("data, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load your workspace: ${error.message}`);
  const data = normalizeData(workspace?.data as Partial<Data> | undefined);
  return {
    original: structuredClone(data),
    data,
    revision: workspace?.updated_at ?? null,
  };
}

export async function readData(supabase: SupabaseClient, userId: string): Promise<Data> {
  return (await readWorkspace(supabase, userId)).data;
}

export async function writeWorkspace(
  supabase: SupabaseClient,
  userId: string,
  data: Data,
  expectedRevision: string | null,
  original?: Data
) {
  let updatedAt: string;
  if (expectedRevision) {
    const previousRevisionTime = Date.parse(expectedRevision);
    if (!Number.isFinite(previousRevisionTime)) {
      throw new Error("Could not determine the next workspace revision");
    }
    updatedAt = new Date(Math.max(Date.now(), previousRevisionTime + 1)).toISOString();
  } else {
    updatedAt = new Date().toISOString();
  }

  if (expectedRevision === null) {
    const { data: inserted, error } = await supabase
      .from("career_workspaces")
      .insert({ user_id: userId, data, updated_at: updatedAt })
      .select("updated_at")
      .maybeSingle();
    if (error?.code === "23505") throw new WorkspaceConflictError();
    if (error) throw new Error(`Could not save your workspace: ${error.message}`);
    if (!inserted) throw new WorkspaceConflictError();
    return inserted.updated_at;
  }

  if (original && typeof supabase.rpc === "function") {
    const changes = Object.fromEntries(Object.entries(data).filter(([key,value]) =>
      JSON.stringify(value) !== JSON.stringify(original[key as keyof Data])));
    const patch = await supabase.rpc("patch_career_workspace", {
      expected_revision: expectedRevision,
      changes,
      remove_github: Boolean(original.github && !data.github),
    });
    if (!patch.error) {
      if (!patch.data) throw new WorkspaceConflictError();
      return patch.data as string;
    }
    // During rolling deployment only, keep the existing revision-guarded writer.
    if (patch.error.code !== "PGRST202") throw new Error("Could not update workspace fields.");
  }

  const { data: updated, error } = await supabase
    .from("career_workspaces")
    .update({ data, updated_at: updatedAt })
    .eq("user_id", userId)
    .eq("updated_at", expectedRevision)
    .select("updated_at")
    .maybeSingle();
  if (error) throw new Error(`Could not save your workspace: ${error.message}`);
  if (!updated) throw new WorkspaceConflictError();
  return updated.updated_at;
}

// Normal workspace edits must never replace or drop the credential. The
// revision check in writeWorkspace also protects against concurrent token edits.
export function workspaceForCommit(workspace: Workspace, changeCredential = false): Data {
  const {data, original:{github:originalGitHub}} = workspace;
  if (changeCredential || !originalGitHub?.sealed) return data;
  return {...data, github: {
    ...originalGitHub,
    ...data.github,
    login: originalGitHub.login,
    sealed: originalGitHub.sealed,
  }};
}
