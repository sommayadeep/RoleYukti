import type { CareerProfile } from "./store";

type Validator<T> = (value: unknown) => value is T;

export type BodyResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; status: 400 | 413 };

export type ProfilePatch = Partial<Omit<CareerProfile, "links">> & {
  links?: Partial<CareerProfile["links"]>;
};

export type GitHubScanBody = { username: string; retry?: number | "incomplete" };
export type RepositoryBulletUpdate = { repositoryId: number; bullets: string[] };
export type JobCreateBody = {
  title?: string;
  company?: string;
  location?: string;
  workType?: string;
  applyUrl?: string;
  description: string;
};
export type ApplicationWriteBody = {
  applicationId?:string;
  jobId: string;
  status: string;
  appliedAt?: string | null;
  followUpAt?: string | null;
  notes?: string;
  resumeVersion?: string | null;
};
export type ResumeCreateBody = { jobId: string; repositoryIds?: number[]; skills?: string[] };
export type ResumeExportBody = { resumeId: string; format: "pdf" | "tex" | "preview" };

const profileStringLimits: Record<string, number> = {
  name: 256,
  email: 320,
  phone: 64,
  location: 256,
  headline: 500,
  summary: 10_000,
  education: 10_000,
  cgpa: 64,
  graduationYear: 4,
};
const profileArrayLimits: Record<string, { count: number; length: number }> = {
  skills: { count: 200, length: 500 },
  experience: { count: 100, length: 5_000 },
  projects: { count: 100, length: 5_000 },
  certifications: { count: 100, length: 2_000 },
};
const applicationStatuses = new Set([
  "Discovered", "Saved", "Analysed", "Resume generated", "Awaiting approval",
  "Interested", "Preparing", "Withdrawn", "Applied", "Assessment", "Interview", "Rejected", "Offer",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isBoundedString(value: unknown, maximum: number, allowEmpty = true): value is string {
  return typeof value === "string" &&
    value.length <= maximum &&
    (allowEmpty || value.trim().length > 0) &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value);
}

function isOptionalBoundedString(
  value: Record<string, unknown>,
  key: string,
  maximum: number,
  allowEmpty = true
) {
  return !Object.hasOwn(value, key) || isBoundedString(value[key], maximum, allowEmpty);
}

function isOptionalNullableDate(value: Record<string, unknown>, key: string) {
  if (!Object.hasOwn(value, key)) return true;
  const date = value[key];
  return date === null ||
    (isBoundedString(date, 40, false) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/i.test(date) &&
      Number.isFinite(Date.parse(date)));
}

function isBody<T>(requestBody: unknown, validator: Validator<T>): requestBody is T {
  return validator(requestBody);
}

export async function readJsonBody<T>(
  request: Request,
  validator: Validator<T>,
  label = "request body",
  maximumBytes = 1_048_576
): Promise<BodyResult<T>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return { ok: false, error: "Content-Type must be application/json", status: 400 };
  }

  const readResult = await readLimitedBody(request, maximumBytes);
  if (!readResult.ok) {
    return { ok: false, error: readResult.error, status: readResult.status };
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(readResult.value));
  } catch {
    return { ok: false, error: "Request body must contain valid JSON", status: 400 };
  }
  if (!isBody(body, validator)) {
    return { ok: false, error: `Invalid ${label}`, status: 400 };
  }
  return { ok: true, value: body };
}

export async function readFormBody(
  request: Request,
  maximumBytes: number
): Promise<BodyResult<FormData>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(contentType)) {
    return { ok: false, error: "Content-Type must be multipart/form-data", status: 400 };
  }
  const readResult = await readLimitedBody(request, maximumBytes);
  if (!readResult.ok) {
    return { ok: false, error: readResult.error, status: readResult.status };
  }

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  try {
    const bytes = new Uint8Array(readResult.value.byteLength);
    bytes.set(readResult.value);
    const boundedRequest = new Request(request.url, {
      method: "POST",
      headers,
      body: bytes.buffer,
    });
    return { ok: true, value: await boundedRequest.formData() };
  } catch {
    return { ok: false, error: "Request body must contain a valid multipart form", status: 400 };
  }
}

export async function readLimitedBody(
  request: Request,
  maximumBytes: number
): Promise<BodyResult<Uint8Array>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      return { ok: false, error: "Invalid Content-Length header", status: 400 };
    }
    if (Number(contentLength) > maximumBytes) {
      return { ok: false, error: "Request body is too large", status: 413 };
    }
  }
  if (!request.body) {
    return { ok: false, error: "Request body is required", status: 400 };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maximumBytes) {
        await reader.cancel();
        return { ok: false, error: "Request body is too large", status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, error: "Could not read request body", status: 400 };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, value: bytes };
}

export function isProfilePatch(value: unknown): value is ProfilePatch {
  if (!isRecord(value)) return false;
  const allowedFields = [
    ...Object.keys(profileStringLimits),
    ...Object.keys(profileArrayLimits),
    "links",
  ];
  if (!Object.keys(value).length || !hasOnlyKeys(value, allowedFields)) return false;

  for (const [field, maximum] of Object.entries(profileStringLimits)) {
    if (!isOptionalBoundedString(value, field, maximum)) return false;
  }
  for (const [field, limits] of Object.entries(profileArrayLimits)) {
    if (!Object.hasOwn(value, field)) continue;
    const items = value[field];
    if (!Array.isArray(items) || items.length > limits.count ||
      !items.every((item) => isBoundedString(item, limits.length, false))) return false;
  }
  if (Object.hasOwn(value, "links")) {
    const links = value.links;
    if (!isRecord(links) ||
      !hasOnlyKeys(links, ["github", "linkedin", "portfolio"]) ||
      !Object.keys(links).length ||
      !Object.entries(links).every(([key, link]) =>
        ["github", "linkedin", "portfolio"].includes(key) && isBoundedString(link, 2_048) && (!link || /^https?:\/\/[^\s]+$/i.test(link))
      )) return false;
  }
  return true;
}

export function isGitHubScanBody(value: unknown): value is GitHubScanBody {
  if (!isRecord(value) || !hasOnlyKeys(value, ["username", "retry"])) return false;
  if (!isBoundedString(value.username, 39, false) ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(value.username)) return false;
  if (value.retry !== undefined && value.retry !== "incomplete" && !Number.isSafeInteger(value.retry)) return false;
  return true;
}

export function isGitHubTokenBody(value: unknown): value is {username:string;token:string} {
  return isRecord(value) && hasOnlyKeys(value,["username","token"]) &&
    isGitHubScanBody({username:value.username}) &&
    isBoundedString(value.token,500,false) && /^[!-~]+$/.test(value.token);
}

export function isRepositoryBulletUpdate(value: unknown): value is RepositoryBulletUpdate {
  return isRecord(value) &&
    hasOnlyKeys(value, ["repositoryId", "bullets"]) &&
    typeof value.repositoryId === "number" &&
    Number.isSafeInteger(value.repositoryId) &&
    value.repositoryId > 0 &&
    Array.isArray(value.bullets) &&
    value.bullets.length <= 20 &&
    value.bullets.every((bullet) => isBoundedString(bullet, 1_000));
}

export function isJobCreateBody(value: unknown): value is JobCreateBody {
  if (!isRecord(value) ||
    !hasOnlyKeys(value, ["title", "company", "location", "workType", "applyUrl", "description"]) ||
    !isBoundedString(value.description, 100_000, false)) return false;
  if (
    !isOptionalBoundedString(value, "title", 300) ||
    !isOptionalBoundedString(value, "company", 300) ||
    !isOptionalBoundedString(value, "location", 300) ||
    !isOptionalBoundedString(value, "workType", 100) ||
    !isOptionalBoundedString(value, "applyUrl", 2_048)
  ) return false;
  if (typeof value.applyUrl === "string" && value.applyUrl.trim()) {
    try {
      const url = new URL(value.applyUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function isApplicationWriteBody(value: unknown): value is ApplicationWriteBody {
  if (!isRecord(value) ||
    !hasOnlyKeys(value, ["applicationId", "jobId", "status", "appliedAt", "followUpAt", "notes", "resumeVersion"]) ||
    !isBoundedString(value.jobId, 128, false) ||
    !isOptionalBoundedString(value,"applicationId",128) ||
    typeof value.status !== "string" ||
    !applicationStatuses.has(value.status) ||
    !isOptionalNullableDate(value, "appliedAt") ||
    !isOptionalNullableDate(value, "followUpAt") ||
    !isOptionalBoundedString(value, "notes", 5_000) ||
    !(!Object.hasOwn(value, "resumeVersion") ||
      value.resumeVersion === null ||
      isBoundedString(value.resumeVersion, 128, false))
  ) return false;
  return true;
}

export function isResumeCreateBody(value: unknown): value is ResumeCreateBody {
  return isRecord(value) &&
    hasOnlyKeys(value, ["jobId", "repositoryIds", "skills"]) &&
    (value.repositoryIds === undefined || (Array.isArray(value.repositoryIds) && value.repositoryIds.length <= 4 &&
      value.repositoryIds.every(Number.isSafeInteger))) &&
    (value.skills === undefined || (Array.isArray(value.skills) && value.skills.length <= 24 &&
      value.skills.every(skill => isBoundedString(skill, 500, false)))) &&
    isBoundedString(value.jobId, 128, false);
}

export function isResumeExportBody(value: unknown): value is ResumeExportBody {
  return isRecord(value) &&
    hasOnlyKeys(value, ["resumeId", "format"]) &&
    isBoundedString(value.resumeId, 128, false) &&
    (value.format === "pdf" || value.format === "tex" || value.format === "preview");
}
