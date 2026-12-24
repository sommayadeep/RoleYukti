import { previewReceipt } from "@/lib/token-crypto";
import { checkAccess } from "@/lib/github-access";
import { reviewProjects } from "@/lib/project-privacy";
import {requestStatus} from "@/lib/request-limit";
import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { TexEngine, unpackTarGz } from "glyphtex-engine";
import { readWorkspace } from "@/lib/store";
import { buildResumeLatex, type ResumeContent } from "@/lib/resume-latex";
import { getAuthenticatedClient, privateJson, privateResponse } from "@/lib/supabase/server";
import { isResumeExportBody, readJsonBody } from "@/lib/api-validation";


let enginePromise: Promise<TexEngine> | undefined;

async function getEngine() {
  enginePromise ??= (async () => {
    const wasm = await fs.readFile(path.join(process.cwd(), "node_modules/glyphtex-engine/wasm/tectonic_wasm.wasm"));
    const bundle = await fs.readFile(path.join(process.cwd(), "node_modules/glyphtex-engine/wasm/tectonic-bundle.tar.gz"));
    const engine = await TexEngine.load(wasm);
    engine.addFiles(await unpackTarGz(bundle));
    return engine;
  })();
  try {
    return await enginePromise;
  } catch (error) {
    enginePromise = undefined;
    throw error;
  }
}

function compile(engine: TexEngine, tex: string) {
  engine.clearOutputs();
  engine.addFile("roleyukti-resume.tex", tex);
  const result = engine.compile({
    entry: "roleyukti-resume.tex",
    paper: "a4",
    haltOnError: true,
    shellEscape: false,
    deterministic: true,
  });
  const pdf = result.status === "failed" ? undefined : engine.pdf("roleyukti-resume");
  return { result, pdf:pdf?.slice() };
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedClient();
  if ("response" in auth) return auth.response;
  const status=await requestStatus(auth.supabase,auth.userId,"export");
  if(status!==200) return privateJson({error:status===429?"Request limit reached. Retry in one minute.":"Request limits unavailable. Retry later."},{status});
  const parsed = await readJsonBody(request, isResumeExportBody, "resume export request");
  if (!parsed.ok) return privateJson({ error: parsed.error }, { status: parsed.status });
  const { resumeId, format } = parsed.value;

  const workspace = await readWorkspace(auth.supabase, auth.userId);
  const {data} = workspace;
  const resume = data.resumeVersions.find((item) => item.id === resumeId);
  if (!resume) return privateJson({ error: "Resume not found" }, { status: 404 });
  const content = resume.content as ResumeContent;
  if (!reviewProjects(content.projects,data.repositories))
    return privateJson({error:"Project permissions changed. Generate a new version."},{status:409});
  const denied = await checkAccess(auth,workspace,content.projects);
  if (denied) return denied;
  const source = buildResumeLatex(content);
  if(source.length>120000) return privateJson({error:"Reduce the draft length before exporting."},{status:413});
  const receipt = content.projects.some(p=>p.private) ? previewReceipt(auth.userId,resumeId,source) : "";
  if (format !== "preview" && receipt && request.headers.get("X-Reviewed-Resume") !== receipt)
    return privateJson({error:"Review private projects before downloading."},{status:400});
  const filename = (content.profile.name || "roleyukti-resume")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "") || "roleyukti-resume";

  if (format === "tex") {
    return privateResponse(new NextResponse(source, {
      headers: {
        "Content-Type": "application/x-tex; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.tex"`,
      },
    }));
  }

  try {
    const engine = await getEngine();
    const output = compile(engine, source);
    if (!output.pdf) {
      return privateJson({ error: "LaTeX could not compile this resume. Review the profile text and try again." }, { status: 422 });
    }

    return privateResponse(new NextResponse(Buffer.from(output.pdf), {
      headers: {
        ...(format==="preview" && receipt ? {"X-Reviewed-Resume":receipt} : {}),
        "Content-Type": "application/pdf",
        "Content-Disposition": `${format==="preview"?"inline":"attachment"}; filename="${filename}.pdf"`,
      },
    }));
  } catch {
    return privateJson({ error: "PDF export failed. Retry or download the LaTeX source." }, { status: 500 });
  }
}
