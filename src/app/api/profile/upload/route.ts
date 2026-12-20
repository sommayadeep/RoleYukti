import { NextRequest } from "next/server";
import path from "path";
import { parseResumeText } from "@/lib/resume-parser";
import { getAuthenticatedClient, privateJson } from "@/lib/supabase/server";
import { readFormBody } from "@/lib/api-validation";
import { readWorkspaceForMutation, versionedJson } from "@/lib/workspace-version";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FORM_BYTES = MAX_FILE_BYTES + 128 * 1024;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function isPdfContent(bytes: Uint8Array) {
  const header = Buffer.from(bytes.subarray(0, 1_024)).toString("ascii");
  return /^%PDF-\d\.\d/m.test(header);
}

function isZipContent(bytes: Uint8Array) {
  return bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
}

function hasExpectedMimeType(file: File, expected: string) {
  const mimeType = file.type.toLowerCase();
  return !mimeType || mimeType === expected || mimeType === "application/octet-stream";
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const versioned = await readWorkspaceForMutation(request, auth.supabase, auth.userId);
  if (!versioned.ok) return versioned.response;

  const formResult = await readFormBody(request, MAX_FORM_BYTES);
  if (!formResult.ok) return privateJson({ error: formResult.error }, { status: formResult.status });
  const entries = Array.from(formResult.value.entries());
  if (entries.length !== 1 || entries[0][0] !== "file" || !(entries[0][1] instanceof File)) {
    return privateJson({ error: "Upload exactly one resume file" }, { status: 400 });
  }

  const file = entries[0][1];
  if (file.size > MAX_FILE_BYTES) {
    return privateJson({ error: "Resume files must be 10 MB or smaller" }, { status: 413 });
  }
  const extension = path.extname(file.name).toLowerCase();
  if (extension !== ".pdf" && extension !== ".docx") {
    return privateJson({ error: "Only PDF and DOCX files are supported" }, { status: 415 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdf = extension === ".pdf";
  if (isPdf && (!isPdfContent(bytes) || !hasExpectedMimeType(file, "application/pdf"))) {
    return privateJson({ error: "The uploaded file is not a valid PDF" }, { status: 415 });
  }
  if (!isPdf && (!isZipContent(bytes) || !hasExpectedMimeType(file, DOCX_MIME))) {
    return privateJson({ error: "The uploaded file is not a valid DOCX document" }, { status: 415 });
  }

  let text = "";
  if (!isPdf) {
    try {
      const mammoth = await import("mammoth");
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    } catch {
      return privateJson({ error: "Could not read the DOCX resume" }, { status: 422 });
    }
  } else {
    let parser: InstanceType<typeof import("pdf-parse").PDFParse> | undefined;
    try {
      const pdfModule = await import("pdf-parse");
      pdfModule.PDFParse.setWorker(
        path.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs")
      );
      parser = new pdfModule.PDFParse({ data: Buffer.from(bytes) });
      text = (await parser.getText()).text;
    } catch {
      return privateJson({ error: "Could not read the PDF resume" }, { status: 422 });
    } finally {
      if (parser) await parser.destroy();
    }
  }

  if (!text.trim()) {
    return privateJson({
      error: "No selectable text was found. This may be a scanned PDF; try a text-based PDF or DOCX.",
    }, { status: 422 });
  }

  const extracted = parseResumeText(text);
  const current = versioned.workspace.data.profile;
  versioned.workspace.data.profile = {
    ...current,
    ...Object.fromEntries(
      Object.entries(extracted).filter(([, value]) =>
        typeof value === "string" ? value.trim() : value !== undefined
      )
    ),
    skills: Array.from(new Set([...current.skills, ...(extracted.skills ?? [])])),
    experience: Array.from(new Set([...current.experience, ...(extracted.experience ?? [])])),
    projects: Array.from(new Set([...current.projects, ...(extracted.projects ?? [])])),
    certifications: Array.from(new Set([...current.certifications, ...(extracted.certifications ?? [])])),
    links: { ...current.links, ...extracted.links },
  };
  return versionedJson({
    profile: versioned.workspace.data.profile,
    extracted: {
      fields: Object.keys(extracted),
      skills: extracted.skills?.length ?? 0,
      experience: extracted.experience?.length ?? 0,
      projects: extracted.projects?.length ?? 0,
      certifications: extracted.certifications?.length ?? 0,
    },
  }, versioned.workspace.revision);
}
