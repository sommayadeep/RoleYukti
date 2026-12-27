import type { ProjectEvidenceRecord } from "../store";

/** Supported external AI provider identifiers. */
export type AIProviderName = "groq" | "gemini";

export type GenerationStage =
  | "preparing_profile"
  | "analyzing_evidence"
  | "selecting_projects"
  | "generating_groq"
  | "generating_gemini"
  | "validating_content"
  | "evaluating_resumes"
  | "preparing_preview";

export type NormalizedCandidateContext = {
  headline: string;
  summary: string;
  education: string;
  cgpa: string;
  graduationYear: string;
  skills: string[];
  experience: string[];
  certifications: string[];
  /** Redacted before sending to external AI; reinserted locally after generation. */
  hasContactInfo: boolean;
};

export type GenerationContext = {
  jobId: string;
  jobTitle: string;
  company: string;
  jobDescription: string;
  mandatoryRequirements: string[];
  preferredRequirements: string[];
  candidate: NormalizedCandidateContext;
  shortlistedProjects: ProjectEvidenceRecord[];
  matchedSkills: string[];
  missingRequirements: string[];
};

export type GeneratedProjectEntry = {
  name: string;
  githubUrl: string;
  skills: string[];
  bullets: string[];
  evidenceReferences: string[];
};

export type StructuredResumeOutput = {
  summary: string;
  categorizedSkills: Record<string, string[]>;
  experience: string[];
  projects: GeneratedProjectEntry[];
  achievements: string[];
  certifications: string[];
  evidenceReferences: string[];
  missingRequirements: string[];
};

/** Runtime outcome status for an individual AI provider request. */
export type ProviderStatus = "success" | "rate_limited" | "timeout" | "invalid_output" | "error" | "disabled";

export type ProviderResult = {
  provider: AIProviderName;
  model: string;
  status: ProviderStatus;
  output?: StructuredResumeOutput;
  error?: string;
  latencyMs: number;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
};

/** Individual weighted scoring dimension in a resume evaluation. */
export type EvaluationDimension = {
  name: string;
  weight: number;
  score: number;
  notes: string;
};

export type ResumeEvaluation = {
  overallScore: number;
  dimensions: EvaluationDimension[];
  matchedRequirements: string[];
  missingRequirements: string[];
  unsupportedClaims: string[];
  evidenceCoverage: number;
  repeatedKeywords: string[];
  redundantStatements: string[];
  projectRelevanceExplanations: string[];
  formattingWarnings: string[];
  disqualified: boolean;
  disqualificationReason?: string;
  strengths: string[];
  weaknesses: string[];
};

export type EvaluatedCandidateResume = {
  id: string;
  provider: AIProviderName | "deterministic";
  model: string;
  output: StructuredResumeOutput;
  evaluation: ResumeEvaluation;
  validationWarnings: string[];
  tokenUsage?: ProviderResult["tokenUsage"];
  latencyMs: number;
};

/** Combined result of dual-model generation, evaluation, and recommendation. */
export type DualGenerationResult = {
  generationId: string;
  jobId: string;
  recommended: EvaluatedCandidateResume;
  alternative?: EvaluatedCandidateResume;
  recommendationExplanation: string;
  providerStatuses: Record<AIProviderName, { status: ProviderStatus; model: string; error?: string; latencyMs: number }>;
  usedFallback: boolean;
  stagesCompleted: GenerationStage[];
  createdAt: string;
};

export interface AIProvider {
  readonly name: AIProviderName;
  readonly model: string;
  isConfigured(): boolean;
  generate(prompt: { system: string; user: string }, signal?: AbortSignal): Promise<ProviderResult>;
}
