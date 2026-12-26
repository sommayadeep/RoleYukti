"use client";

import { useState } from "react";
import type { DualGenerationResult, EvaluatedCandidateResume } from "@/lib/ai/types";

type Props = {
  result: DualGenerationResult;
  onSelectVersion: (versionId: string) => void;
  onPreview: (versionId: string) => void;
  onDownload: (versionId: string, format: "pdf" | "tex") => void;
  onRegenerate: () => void;
  generating: boolean;
};

function CandidateCard({
  candidate,
  isRecommended,
  onSelect,
  onPreview,
  onDownload,
}: {
  candidate: EvaluatedCandidateResume;
  isRecommended: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onDownload: (format: "pdf" | "tex") => void;
}) {
  const { evaluation, output } = candidate;
  return (
    <div
      className={`rounded-xl border p-5 bg-white ${
        isRecommended ? "border-emerald-600 ring-1 ring-emerald-600/20" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold uppercase tracking-wide text-slate-900">
              {candidate.provider}
            </span>
            {isRecommended && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
                Recommended
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{candidate.model}</p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-slate-900">{evaluation.overallScore}</div>
          <div className="text-[11px] text-slate-500">Internal Quality / 100</div>
        </div>
      </div>

      {evaluation.disqualified && (
        <div className="mb-3 rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700">
          Flagged: {evaluation.disqualificationReason}
        </div>
      )}

      <div className="space-y-1.5 mb-4">
        {evaluation.dimensions.map((dim) => (
          <div key={dim.name} className="flex items-center justify-between text-xs">
            <span className="text-slate-600">
              {dim.name} ({Math.round(dim.weight * 100)}%)
            </span>
            <span className="font-medium text-slate-900">{dim.score}/100</span>
          </div>
        ))}
      </div>

      <div className="mb-4">
        <div className="text-xs font-semibold text-slate-700 mb-1">Summary Preview</div>
        <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 rounded-lg p-2.5 border border-slate-100">
          {output.summary}
        </p>
      </div>

      <div className="mb-4">
        <div className="text-xs font-semibold text-slate-700 mb-1">
          Selected Projects ({output.projects.length})
        </div>
        <ul className="space-y-1.5">
          {output.projects.map((p,index) => (
            <li key={index} className="text-xs text-slate-700 bg-slate-50 rounded-md p-2 border border-slate-100">
              <div className="font-medium text-slate-900">{p.name}</div>
              <div className="text-slate-600 mt-0.5 line-clamp-2">{p.bullets[0]}</div>
            </li>
          ))}
        </ul>
      </div>

      {candidate.validationWarnings.length > 0 && (
        <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 p-2.5">
          <div className="text-xs font-semibold text-amber-800 mb-1">Verification Warnings</div>
          <ul className="list-disc pl-4 text-xs text-amber-700 space-y-0.5">
            {candidate.validationWarnings.slice(0, 3).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={onPreview}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800"
        >
          Preview Resume
        </button>
        <button
          type="button"
          onClick={onSelect}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50"
        >
          Select &amp; Edit
        </button>
        <button
          type="button"
          onClick={() => onDownload("pdf")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50"
        >
          Download PDF
        </button>
        <button
          type="button"
          onClick={() => onDownload("tex")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50"
        >
          Download LaTeX
        </button>
      </div>
    </div>
  );
}

/** Side-by-side (desktop) and tabbed (mobile) dual-AI resume comparison panel. */
export function AIComparisonPanel({
  result,
  onSelectVersion,
  onPreview,
  onDownload,
  onRegenerate,
  generating,
}: Props) {
  const [mobileTab, setMobileTab] = useState<"recommended" | "alternative">("recommended");

  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Dual-Model AI Resume Comparison
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">{result.recommendationExplanation}</p>
        </div>
        <button
          type="button"
          onClick={onRegenerate}
          disabled={generating}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {generating ? "Regenerating..." : "Regenerate Resumes"}
        </button>
      </div>

      {result.alternative && (
        <div className="flex gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("recommended")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
              mobileTab === "recommended" ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-200"
            }`}
          >
            Recommended ({result.recommended.provider})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("alternative")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${
              mobileTab === "alternative" ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-200"
            }`}
          >
            Alternative ({result.alternative.provider})
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={mobileTab === "recommended" ? "block" : "hidden lg:block"}>
          <CandidateCard
            candidate={result.recommended}
            isRecommended
            onPreview={() => onPreview(result.recommended.id)}
            onSelect={() => onSelectVersion(result.recommended.id)}
            onDownload={(fmt) => onDownload(result.recommended.id, fmt)}
          />
        </div>
        {result.alternative && (
          <div className={mobileTab === "alternative" ? "block" : "hidden lg:block"}>
            <CandidateCard
              candidate={result.alternative}
              isRecommended={false}
              onPreview={() => onPreview(result.alternative!.id)}
              onSelect={() => onSelectVersion(result.alternative!.id)}
              onDownload={(fmt) => onDownload(result.alternative!.id, fmt)}
            />
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Note: Resume content is processed by external AI providers (Groq &amp; Google Gemini) with personal contact details redacted. Scores reflect internal evidence and alignment checks, not official recruiter ATS scores.
      </p>
    </section>
  );
}
