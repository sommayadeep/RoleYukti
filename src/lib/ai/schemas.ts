import type { GeneratedProjectEntry, StructuredResumeOutput } from "./types";

const FORBIDDEN_MARKUP_OR_TEX = /<script\b|<iframe\b|javascript:|\\write18|\\input\b|\\include\b|\\openout|\\immediate/i;

/** Rejects oversized strings and embedded HTML/JS/executable LaTeX commands. */
function isSafeString(value: unknown, maxLen = 2000): value is string {
  return typeof value === "string" && value.length <= maxLen && !FORBIDDEN_MARKUP_OR_TEX.test(value);
}

/** Validates a bounded array of safe strings. */
function toSafeStringArray(value: unknown, maxItems = 20, maxLen = 600): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    if (!isSafeString(item, maxLen)) return null;
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

/**
 * Safely parses and validates raw JSON text from an AI provider into a
 * StructuredResumeOutput. Rejects raw HTML/JS/unrestricted LaTeX commands.
 */
export function parseAndValidateResumeOutput(rawText: string): { ok: true; value: StructuredResumeOutput } | { ok: false; error: string } {
  let cleaned = rawText.trim();
  // Strip markdown code fences if a model wraps JSON in ```json ... ```
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: "Provider returned invalid JSON." };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "Provider output must be a JSON object." };
  }

  const obj = parsed as Record<string, unknown>;

  if (!isSafeString(obj.summary, 1500) || !obj.summary.trim()) {
    return { ok: false, error: "Missing or invalid professional summary." };
  }

  const categorizedSkills: Record<string, string[]> = {};
  if (typeof obj.categorizedSkills !== "object" || obj.categorizedSkills === null || Array.isArray(obj.categorizedSkills)) {
    return { ok: false, error: "Missing or invalid categorizedSkills." };
  }
  for (const [category, skills] of Object.entries(obj.categorizedSkills as Record<string, unknown>)) {
    if (!isSafeString(category, 80)) return { ok: false, error: "Invalid skill category name." };
    const safeSkills = toSafeStringArray(skills, 30, 80);
    if (!safeSkills) return { ok: false, error: `Invalid skills list for ${category}.` };
    if (safeSkills.length > 0) categorizedSkills[category.trim()] = safeSkills;
  }

  const experience = toSafeStringArray(obj.experience ?? [], 15, 800);
  if (!experience) return { ok: false, error: "Invalid experience array." };

  if (!Array.isArray(obj.projects) || obj.projects.length > 6) {
    return { ok: false, error: "Invalid projects array." };
  }
  const projects: GeneratedProjectEntry[] = [];
  for (const rawProj of obj.projects) {
    if (typeof rawProj !== "object" || rawProj === null || Array.isArray(rawProj)) {
      return { ok: false, error: "Invalid project entry." };
    }
    const p = rawProj as Record<string, unknown>;
    if (!isSafeString(p.name, 120) || !p.name.trim()) {
      return { ok: false, error: "Project entry missing valid name." };
    }
    const githubUrl = isSafeString(p.githubUrl ?? "", 300) ? String(p.githubUrl ?? "").trim() : "";
    const skills = toSafeStringArray(p.skills ?? [], 12, 60);
    const bullets = toSafeStringArray(p.bullets ?? [], 5, 400);
    const evidenceReferences = toSafeStringArray(p.evidenceReferences ?? [], 10, 200);
    if (!skills || !bullets || !evidenceReferences || bullets.length === 0) {
      return { ok: false, error: `Project ${p.name} must include non-empty evidence-backed bullets.` };
    }
    projects.push({
      name: p.name.trim(),
      githubUrl,
      skills,
      bullets,
      evidenceReferences,
    });
  }

  const achievements = toSafeStringArray(obj.achievements ?? [], 15, 400) ?? [];
  const certifications = toSafeStringArray(obj.certifications ?? [], 15, 200) ?? [];
  const evidenceReferences = toSafeStringArray(obj.evidenceReferences ?? [], 30, 200) ?? [];
  const missingRequirements = toSafeStringArray(obj.missingRequirements ?? [], 25, 200) ?? [];

  return {
    ok: true,
    value: {
      summary: obj.summary.trim(),
      categorizedSkills,
      experience,
      projects,
      achievements,
      certifications,
      evidenceReferences,
      missingRequirements,
    },
  };
}
