"use client";

import "./icon-motion.css";
import { RepositoryControls } from "./repository-controls";
import { eligible, type Sharing } from "@/lib/project-privacy";
import { VersionEditor } from "./version-editor";
import { AIComparisonPanel } from "./ai-comparison";
import type { DualGenerationResult } from "@/lib/ai/types";
import { sections,type Revision,type Archive,type Merge } from "@/lib/revisions";
import { ActionIcon } from "./action-icon";
import { useGlassNavigation } from "./use-glass-navigation";
import { groupPostings } from "@/lib/posting";
import { competencies } from "@/lib/skill-matcher";
import { extractRequirements } from "@/lib/match";
import Image from "next/image";
import { Fragment, useCallback, useDeferredValue, useMemo, useEffect, useRef, useState } from "react";
import {
  Settings, RefreshCw, Search, Funnel, ShieldCheck, ChevronDown, X, Info, CircleX,
  BriefcaseBusiness, CircleAlert, CheckCircle2, ChevronRight, CircleUserRound,
  GitBranch, LayoutDashboard, ClipboardList, Plus, Sparkles, UploadCloud
} from "lucide-react";
import { Sunrise } from "./sunrise";
import { AuthGate } from "@/app/auth-gate";
import { createClient as createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/browser";

type Profile = {
  name: string; email: string; phone: string; location: string; headline: string; summary: string;
  education: string; cgpa: string; graduationYear: string; skills: string[];
  experience: string[]; projects: string[]; certifications: string[];
  links: { github: string; linkedin: string; portfolio: string };
};
type Job = { archived?:boolean; id: string; title: string; company: string; location: string; workType: string; description: string; requirements: string[]; mandatory: string[]; preferred: string[]; applyUrl: string };
type Match = { resumeSkills:string[]; confidenceReason:string; eligibility:{requirement:string;status:string;detail:string}[]; confidence: string; inferred: string[]; transferable: string[]; reasons: string[]; jobId: string; score: number | null; matched: string[]; missing: string[]; relevantProjectIds:number[]; relevantProjects: string[]; eligibilityFlags: string[]; categoryScores: { explanation:string; label: string; score: number | null }[] };
type Repo = import("@/lib/store").Repository;
type Application = { originalJobId?:string; appliedAt?: string | null; id: string; jobId: string; status: string; notes: string; resumeVersion: string | null };
type Resume = { originalJobId?:string; archived?:boolean; updatedAt?:string; id: string; jobId: string; content: { unsupportedClaims?:string[]; experience:string[]; order?:string[]; title: string; summary: string; skills: string[]; missingRequirements: string[]; projects: { private?:boolean; repositoryId?:number; bullets?:string[]; name: string; relevancePoints?: number; coverage?: string[]; evidence?: string[]; skills?: string[]; description: string; url: string }[] }; createdAt: string };

const repoFilters: Record<string,(repo:Repo)=>boolean> = {
  All:()=>true, Public:r=>!r.private, Private:r=>Boolean(r.private),
  Indexed:r=>!r.partial, Incomplete:r=>Boolean(r.partial)
};

const emptyProfile: Profile = {
  name: "", email: "", phone: "", location: "", headline: "", summary: "", education: "",
  cgpa: "", graduationYear: "", skills: [], experience: [], projects: [], certifications: [],
  links: { github: "", linkedin: "", portfolio: "" },
};

function normalizeProfile(profile: Partial<Profile>): Profile {
  return {
    ...emptyProfile,
    ...profile,
    skills: profile.skills ?? [],
    experience: profile.experience ?? [],
    projects: profile.projects ?? [],
    certifications: profile.certifications ?? [],
    links: { ...emptyProfile.links, ...profile.links },
  };
}

function mutationError(status: number, message: string | undefined, fallback: string) {
  if (status === 409 || status === 428) {
    return "Workspace changed. Review the latest changes and retry.";
  }
  return message || fallback;
}

async function responseError(response: Response, fallback: string) {
  try {
    const data = await response.json();
    return mutationError(
      response.status,
      typeof data.error === "string" ? data.error : undefined,
      fallback
    );
  } catch {
    return mutationError(response.status, undefined, fallback);
  }
}

// Keep a short tap playing after the finger lifts, including on hybrid devices.
function playTouchIcon(event: React.PointerEvent<HTMLElement>) {
  if (event.pointerType === "mouse" || !(event.target instanceof Element)) return;
  const control = event.target.closest("button, .upload-button, a.secondary");
  if (!control || control.hasAttribute("data-icon-tap")) return;
  control.setAttribute("data-icon-tap", "");
  window.setTimeout(() => control.removeAttribute("data-icon-tap"), 900);
}

function GitHubMark({size=18}:{size?:number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 22v-3c-4.5 1.4-4.5-2.5-6.5-3M15 22v-3.8c0-1-.3-1.7-.9-2.2 3.2-.4 6.4-1.6 6.4-7 0-1.4-.5-2.7-1.4-3.6.3-1.2.2-2.4-.2-3.4 0 0-1.3-.4-4 1a11.8 11.8 0 0 0-6 0c-2.7-1.4-4-1-4-1-.4 1-.5 2.2-.2 3.4A5.5 5.5 0 0 0 3.3 9c0 5.4 3.2 6.6 6.5 7-.5.4-.8 1.1-.8 2.1V19"/>
  </svg>;
}

function syncTime(value:string) {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return (today ? "at " : date.toLocaleDateString(undefined,{month:"short",day:"numeric"})+" · ")+
    date.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
}

export default function Home() {
  const [authStatus, setAuthStatus] = useState<"loading" | "signed-in" | "signed-out">(
    isSupabaseConfigured() ? "loading" : "signed-out"
  );
  const [showArrival, setShowArrival] = useState(false);
  useEffect(() => {
    if (authStatus !== "loading" && window.location.hash === "#signed-in") {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    if (!showArrival) return;
    // Keep the skeleton visible briefly after the 900 ms checkmark fades.
    const timer = window.setTimeout(() => setShowArrival(false), 1300);
    return () => window.clearTimeout(timer);
  }, [authStatus, showArrival]);
  const [authEmail, setAuthEmail] = useState("");
  const authenticatedUserId = useRef("");
  const pendingWrite = useRef(false);
  const githubVersion = useRef<string|null>(null);
  const loadedProfile = useRef<Profile>(emptyProfile);
  const workspaceVersion = useRef<string | null>(null);
  const [tab, setTab] = useState("Dashboard");
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [connection,setConnection]=useState<{saved?:boolean;needsUpdate?:boolean;login?:string;syncedAt?:string}>({});
  const [settingsOpen,setSettingsOpen]=useState(false);
  const settingsDialog=useRef<HTMLDialogElement>(null);
  const [githubError,setGithubError]=useState("");
  const [writing,setWriting]=useState(false);
  const [query,setQuery]=useState("");
  const [expandedList,setExpandedList]=useState(false);
  const [showSearch,setShowSearch]=useState(false);
  const [indexFilter,setIndexFilter]=useState("All");
  const [showIndex,setShowIndex]=useState(false);
  function openSettings(){setGithubError("");setSettingsOpen(true);}
  useEffect(()=>{if(settingsOpen) settingsDialog.current?.showModal();},[settingsOpen]);
  const [filter,setFilter]=useState("All");
  const [repos, setRepos] = useState<Repo[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [matches, setMatches] = useState<Record<string, Match>>({});
  const [applications, setApplications] = useState<Application[]>([]);
  const [editing,setEditing]=useState<Revision|null>(null);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [jobForm, setJobForm] = useState({ title: "", company: "", location: "", workType: "Not specified", applyUrl: "", description: "" });
  const [selectedJob, setSelectedJob] = useState("");
  const [githubUser, setGithubUser] = useState("");
  const [notice, setNotice] = useState("");
  const [review,setReview]=useState<{source:string;changes:{field:string;value:string|string[];confidence:string}[]} | null>(null);
  const [isUploadingResume, setIsUploadingResume] = useState(false);
  const [isResumeDragActive, setIsResumeDragActive] = useState(false);
  const [isAnalyzingJob, setIsAnalyzingJob] = useState(false);
  const [preview, setPreview] = useState<{ receipt:string; resumeId: string; title: string; url: string } | null>(null);
  const [previewingResumeId, setPreviewingResumeId] = useState("");

  const [ready, setReady] = useState(false);
  const refreshSequence=useRef(0);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const sequence=++refreshSequence.current;
    const priorRevision=workspaceVersion.current;
    const owner = authenticatedUserId.current;
    const response = await fetch("/api/workspace", { signal });
    if (!response.ok) {
      if (response.status === 401 && owner===authenticatedUserId.current) { setReady(false); setNotice("Your session expired. Reload to sign in again."); return; }
      if (response.status === 503) throw new Error("Account services are not configured. Please contact the site administrator.");
      throw new Error(`Could not load your private workspace (${response.status}).`);
    }
    const workspace = await response.json();
    const version = response.headers.get("X-Workspace-Version");
    if (!version) throw new Error("The server did not return a workspace version. Reload and try again.");
    if (owner !== authenticatedUserId.current || sequence!==refreshSequence.current || priorRevision!==workspaceVersion.current) return;
    setReady(true);
    setGithubUser(workspace.connection?.login ?? (workspace.profile?.links?.github || workspace.repositories?.[0]?.url || "").match(/^https?:\/\/(?:www\.)?github\.com\/([\w-]+)/i)?.[1] ?? "");
    workspaceVersion.current = version;
    githubVersion.current = response.headers.get("X-GitHub-Version");
    const next = normalizeProfile(workspace.profile ?? {});
    const prior = loadedProfile.current;
    loadedProfile.current = next;
    setProfile(current => {
      const edits = Object.entries(current).filter(([key,value]) =>
        key!=="links" && JSON.stringify(value)!==JSON.stringify(prior[key as keyof Profile]));
      const links = Object.entries(current.links).filter(([key,value]) =>
        value!==prior.links[key as keyof Profile["links"]]);
      return {...next,...Object.fromEntries(edits),links:{...next.links,...Object.fromEntries(links)}};
    });
    setAiGenerationResult(null);
    setConnection(workspace.connection ?? {});
    setRepos(workspace.repositories ?? []);
    setJobs(workspace.jobs ?? []);
    setMatches(workspace.matches ?? {});
    setApplications(workspace.applications ?? []);
    setResumes(workspace.resumes ?? []);
  }, []);
  const clearWorkspace = useCallback(() => {
    workspaceVersion.current = null;
    githubVersion.current = null;
    loadedProfile.current = emptyProfile;
    setProfile(emptyProfile);
    setSettingsOpen(false);setExpandedList(false);setQuery("");setGithubError("");setFilter("All");setIndexFilter("All");
    setConnection({});
    setRepos([]);
    setJobs([]);
    setMatches({});
    setApplications([]);
    setEditing(null);
    setAiGenerationResult(null);
    setResumes([]);
    setSelectedJob("");
    setJobForm({ title: "", company: "", location: "", workType: "Not specified", applyUrl: "", description: "" });
    setReview(null);
    setReady(false);
    setNotice("");
    setGithubUser("");
    setPreview(null);
  }, []);

  function getWorkspaceHeaders(json = true): HeadersInit | null {
    if (!workspaceVersion.current) {
      setNotice("Your workspace version is unavailable. Reload the page before saving.");
      return null;
    }
    return {
      ...(json ? { "Content-Type": "application/json" } : {}),
      "X-Workspace-Version": workspaceVersion.current,
    };
  }

  const [activeOwner,setActiveOwner]=useState("");
  // Hold the lock across the request and conflict recovery. Never replay a
  // submitted edit against a newer revision without the user's review.
  async function writeRequest(path:string, init:RequestInit) {
    if (pendingWrite.current || activeOwner!==authenticatedUserId.current) {
      return Response.json({error:"Another save is in progress. Please wait and retry."},{status:423});
    }
    pendingWrite.current=true;
    setWriting(true);
    try {
      const headers=new Headers(init.headers);
      if (path.startsWith("/api/github") && githubVersion.current) {
        headers.set("X-GitHub-Version",githubVersion.current);
      }
      const response=await fetch(path,{...init,headers});
      if (activeOwner!==authenticatedUserId.current) return Response.json({error:"Account changed."},{status:401});
      if (response.ok && response.headers.has("X-Workspace-Version")) updateWorkspaceVersion(response);
      if (response.status===409 || response.status===428) await refresh();
      return response;
    } finally {
      pendingWrite.current=false;
      setWriting(false);
    }
  }

  useEffect(()=>{
    if(!notice || !ready) return;
    const timer=window.setTimeout(()=>setNotice(""),5000);
    return ()=>window.clearTimeout(timer);
  },[notice,ready]);

  function updateWorkspaceVersion(response: Response) {
    if(authenticatedUserId.current!==activeOwner) return false;
    const version = response.headers.get("X-Workspace-Version");
    if (!version) {
      setNotice("The save response did not include a workspace version. Reload before saving again.");
      return false;
    }
    workspaceVersion.current = version;
    return true;
  }
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (window.location.hash === "#signed-in") {
        if (session && window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
          setShowArrival(true);
        }
      }
      if (!session) setShowArrival(false);
      const nextUserId = session?.user.id ?? "";
      const userChanged = authenticatedUserId.current !== nextUserId;
      if (userChanged) clearWorkspace();
      authenticatedUserId.current = nextUserId;
      setActiveOwner(nextUserId);
      setAuthEmail(session?.user.email ?? "");
      setAuthStatus(session ? "signed-in" : "signed-out");
      if (session && (userChanged || event === "INITIAL_SESSION")) {
        void refresh().catch((error: unknown) => {
          setNotice(error instanceof Error ? error.message : "Could not load your private workspace.");
        });
      }
    });

    return () => subscription.unsubscribe();
  }, [clearWorkspace, refresh]);
  useEffect(() => {
    if (!preview) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPreview(null);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  async function saveProfile() {
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    try {
      const response = await writeRequest("/api/profile", {
        method: "PUT",
        headers,
        body: JSON.stringify({
          ...profile,
          ...Object.fromEntries((["skills","experience","projects","certifications"] as const).map(key =>
            [key, [...new Set(profile[key].map(value => value.trim()).filter(Boolean))]])),
        }),
      });
      if (!response.ok) {
        setNotice(await responseError(response, "Could not save your profile. Please try again."));
        return;
      }
      if (updateWorkspaceVersion(response)) { loadedProfile.current=profile; await refresh(); setNotice("Career profile saved"); }
    } catch {
      setNotice("Could not save your profile. Check your connection and try again.");
    }
  }

  async function uploadResume(file: File) {
    const headers = getWorkspaceHeaders(false);
    if (!headers) return;
    setIsUploadingResume(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch("/api/profile/upload", { method: "POST", headers, body: form });
      const text = await res.text();
      const data=JSON.parse(text);
      if(!res.ok) return setNotice(mutationError(res.status,data.error,"Resume upload failed"));
      if(activeOwner!==authenticatedUserId.current) return;
      if(res.headers.get("X-Workspace-Version")!==workspaceVersion.current) return setNotice("Workspace changed. Retry the import.");
      setReview(data);
      setNotice("Review extracted fields before adding them to your draft.");
    } catch {
      setNotice("Resume upload failed. Check that the server is running.");
    } finally {
      setIsUploadingResume(false);
    }
  }

  useEffect(() => {
    if (!ready || !activeOwner || tab !== "GitHub Intelligence") return;
    const controller = new AbortController();
    const revision = workspaceVersion.current;
    async function loadConnection() {
      try {
        const response = await fetch("/api/github/token",{cache:"no-store",signal:controller.signal});
        if (!response.ok) throw new Error();
        const status = await response.json();
        if (controller.signal.aborted || activeOwner !== authenticatedUserId.current || revision !== workspaceVersion.current) return;
        setConnection(status);
        if (status.saved) setGithubUser(status.login);
      } catch {
        if (!controller.signal.aborted) setNotice("Could not refresh GitHub status. Retry Test connection.");
      }
    }
    void loadConnection();
    return () => controller.abort();
  },[ready,activeOwner,tab]);

  async function saveGithubToken(input: HTMLInputElement) {
    const headers = getWorkspaceHeaders();
    if (!headers) throw new Error("Reload the workspace before saving.");
    setGithubError("");
    if (!input.value.trim()) throw new Error("Enter a GitHub personal access token.");
    const response = await writeRequest("/api/github/token",{
      method:"PUT", headers,
      body:JSON.stringify({username:githubUser.trim(),token:input.value.trim()})
    });
    if (!response.ok) throw new Error(await responseError(response,"Could not save the GitHub token."));
    input.value = "";
    const status = await response.json();
    if (!updateWorkspaceVersion(response)) return;
    setConnection(status);
    setGithubUser(status.login);
    await refresh();
    settingsDialog.current?.close();
    setNotice("GitHub token saved successfully");
  }

  async function githubAction(method:"PATCH"|"DELETE"|"POST",id?:number,sharing?:Sharing) {
    const headers=getWorkspaceHeaders();
    if (!headers) return;
    setGithubError("");
    try {
      const response=await writeRequest(id?"/api/github":"/api/github/token",{
        method,headers,body:id?JSON.stringify({id,sharing}):undefined
      });
      if (!response.ok) throw new Error(await responseError(response,"Could not update GitHub settings."));
      const result=await response.json();
      if (activeOwner!==authenticatedUserId.current) return;
      if(response.headers.has("X-Workspace-Version")) updateWorkspaceVersion(response);
      await refresh();
      if (result.expired) {setGithubError("Token rejected. Replace it or disconnect.");return;}
      settingsDialog.current?.close();
      setNotice(id?"Preferences saved. Generate a new resume.":method==="DELETE"?"Connection removed.":"Connection verified.");
    } catch(error){
      if (id) throw error;
      setGithubError(error instanceof Error?error.message:"GitHub request failed.");
    }
  }

  async function scanGithub(retry?:number|"incomplete") {
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    setNotice("");setGithubError("");
    try {
      const res = await writeRequest("/api/github", {
        method: "POST",
        headers,
        body: JSON.stringify({ username: githubUser.trim(),retry }),
      });
      const text = await res.text();
      if (res.ok && !updateWorkspaceVersion(res)) return;
      let data: Repo[] | { error?: string };
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error("The server returned an invalid GitHub scan response.");
      }
      if (!res.ok) {
        const apiError = !Array.isArray(data) && typeof data.error === "string" ? data.error : undefined;
        if (res.status===401) await refresh();
        setGithubError(mutationError(res.status, apiError, "Could not scan GitHub repositories."));
        return;
      }
      if (!Array.isArray(data)) throw new Error("The server returned invalid repository data.");
      setRepos(data);
      await refresh();
      setNotice("Repositories synced");
    } catch (error) {
      setGithubError(error instanceof Error ? error.message : "Could not scan GitHub repositories.");
    }
  }

  async function signOut() {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setNotice(`Could not sign out: ${error.message}`);
  }

  async function addJob() {
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    setIsAnalyzingJob(true);
    setNotice("Analysing job description locally...");
    try {
      const res = await writeRequest("/api/jobs", {
        method: "POST",
        headers,
        body: JSON.stringify(jobForm),
        signal: controller.signal,
      });
      const responseText = await res.text();
      if (res.ok && !updateWorkspaceVersion(res)) return;
      let data: { error?: string; job?: Job; match?: Match };
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error("The server returned an invalid response while analysing the job.");
      }
      if (!res.ok) {
        throw new Error(res.status === 409 || res.status === 428
          ? "Workspace changed. Review the latest changes and retry."
          : data.error || "Job analysis failed.");
      }
      if (!data.job?.id || !data.match) throw new Error("The server did not return the analysed job details.");
      await refresh(controller.signal);
      setSelectedJob(data.job.id);
      setTab("Jobs");
      setNotice("Job details analysed and match calculated.");
    } catch (error) {
      setNotice(
        error instanceof DOMException && error.name === "AbortError"
          ? "Job analysis timed out after 15 seconds. Please retry."
          : error instanceof Error
            ? error.message
            : "Job analysis failed. Please retry."
      );
    } finally {
      clearTimeout(timeout);
      setIsAnalyzingJob(false);
    }
  }

  async function revise(resource:"jobs"|"resume",change:Revision|Archive|Merge){
    const headers=getWorkspaceHeaders();
    if(!headers) throw new Error("Workspace unavailable");
    const response=await writeRequest("/api/"+resource,{method:"PATCH",headers,body:JSON.stringify(change)});
    if(!response.ok) throw new Error(await responseError(response,"Could not save changes"));
    if(!updateWorkspaceVersion(response)) throw new Error("Could not save changes");
    const data=await response.json();
    await refresh();
    setNotice(data.duplicate?"Identical version already saved.":"Changes saved");
  }
  function archive(resource:"jobs"|"resume",id:string,archived:boolean){
    void revise(resource,{id,archived}).catch(()=>setNotice("Could not update the archive. Review and retry."));
  }

  async function generateResume() {
    const editor = document.querySelector<HTMLFormElement>("#resume-choices");
    const choices = editor ? new FormData(editor) : undefined;
    const repositoryIds = choices?.getAll("repo").map(Number);
    const skills = choices?.getAll("skill");
    if ((repositoryIds?.length ?? 0) > 4 || (skills?.length ?? 0) > 24) {
      setNotice("Select up to four projects and 24 skills.");
      return;
    }
    if (!selectedJob) return;
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    setNotice("");
    const res = await writeRequest("/api/resume", {
      method: "POST",
      headers,
      body: JSON.stringify({ jobId: selectedJob, repositoryIds, skills }),
    });
    if (!res.ok) {
      setNotice(await responseError(res, "Could not generate resume"));
      return;
    }
    if (!updateWorkspaceVersion(res)) return;
    const resume = await res.json();
    setResumes((current) => [resume, ...current.filter(item => item.id !== resume.id)]);
    setTab("Resume Studio");
    setNotice("Resume ready. Preview to download.");
  }

  const [aiGenerationResult, setAiGenerationResult] = useState<DualGenerationResult | null>(null);
  const [aiGenerating, setAiGenerating] = useState(false);

  async function generateAIResumes(jobId=selectedJob) {
    if (!jobId) return;
    const editor=document.querySelector<HTMLFormElement>("#resume-choices");
    const repositoryIds=editor ? new FormData(editor).getAll("repo").map(Number) : undefined;
    if (repositoryIds && repositoryIds.length>4) {setNotice("Select up to four projects.");return;}
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    setAiGenerating(true);
    setNotice("Analyzing repository evidence and generating with Groq & Gemini…");
    try {
      const res = await writeRequest("/api/resume/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({ jobId, repositoryIds }),
      });
      if (!res.ok) {
        setNotice(await responseError(res, "Could not generate AI resumes"));
        return;
      }
      if (!updateWorkspaceVersion(res)) return;
      const payload = (await res.json()) as { generation: DualGenerationResult; versions?: Resume[] };
      if (payload.versions?.length) {
        const addedIds = new Set(payload.versions.map((v) => v.id));
        setResumes((current) => [...payload.versions!, ...current.filter((item) => !addedIds.has(item.id))]);
      }
      setSelectedJob(jobId);
      setAiGenerationResult(payload.generation);
      setTab("Resume Studio");
      setNotice("Dual-model AI resumes ready for comparison.");
    } finally {
      setAiGenerating(false);
    }
  }

  async function exportResume(resumeId: string, format: "pdf" | "tex") {
    const version=resumes.find(r=>r.id===resumeId);
    const restricted=version?.content.projects.filter(p=>p.private) ?? [];
    if (!version) throw new Error("Reload the current resume.");
    if (restricted.length && preview?.resumeId!==resumeId) return previewResume(version);
    if (restricted.length && !window.confirm("I reviewed all private project details and links and approve this export.")) return;
    const res = await fetch("/api/resume/export", { method: "POST", headers: { "Content-Type": "application/json", "X-Reviewed-Resume":preview?.receipt ?? "" }, body: JSON.stringify({ resumeId, format }) });
    if (!res.ok) {
      const error = await res.json().catch(() => null);
      throw new Error(error?.error ?? `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    if(activeOwner!==authenticatedUserId.current) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `roleyukti-resume.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function previewResume(resume: Resume) {
    setPreviewingResumeId(resume.id);
    setNotice("Preparing your resume preview...");
    try {
      const res = await fetch("/api/resume/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeId: resume.id, format: "preview" }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => null);
        throw new Error(error?.error ?? `Preview failed (${res.status})`);
      }
      const blob = await res.blob();
      if (blob.type !== "application/pdf") throw new Error("The resume preview image could not be generated.");
      if(activeOwner!==authenticatedUserId.current) return;
      setPreview({ receipt:res.headers.get("X-Reviewed-Resume") ?? "", resumeId: resume.id, title: resume.content.title, url: URL.createObjectURL(blob) });
      setNotice("Review your resume below. Download it when you are ready.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not prepare resume preview.");
    } finally {
      setPreviewingResumeId("");
    }
  }

  async function saveApplication(jobId: string) {
    if (applications.some(item => item.jobId === jobId)) {
      setNotice("This opportunity is already tracked.");
      return;
    }
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    const response = await writeRequest("/api/applications", {
      method: "POST",
      headers,
      body: JSON.stringify({ jobId, status: "Saved" }),
    });
    if (!response.ok) {
      setNotice(await responseError(response, "Could not save this opportunity."));
      return;
    }
    if (!updateWorkspaceVersion(response)) return;
    await refresh();
    setNotice("Application saved");
  }

  async function updateApplication(application: Application, status: string, details?: FormData) {
    const headers = getWorkspaceHeaders();
    if (!headers) return;
    const response = await writeRequest("/api/applications", {
      method: "POST",
      headers,
      body: JSON.stringify({ applicationId:application.id, jobId: application.jobId, status, ...(details && {
        notes: details.get("notes"),
        resumeVersion: details.get("resumeVersion") || null,
        appliedAt: details.get("date") ? details.get("date") + "T00:00:00Z" : null,
      }) }),
    });
    if (!response.ok) {
      setNotice(await responseError(response, "Could not update this application."));
      return;
    }
    if (!updateWorkspaceVersion(response)) return;
    await refresh();
  }

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);

  const activeTab = tab === "Jobs" ? "Job Discovery" : tab;
  const nav = [
    ["Dashboard", LayoutDashboard, "Home"], ["Career Profile", CircleUserRound, "Profile"], ["GitHub Intelligence", GitHubMark, "GitHub"],
    ["Job Discovery", BriefcaseBusiness, "Jobs"], ["Resume Studio", Sparkles, "Studio"], ["Applications", ClipboardList, "Tracker"],
  ] as const;
  const groups = useMemo(() => groupPostings(jobs.filter(job=>!job.archived)), [jobs]);
  const navigation = useGlassNavigation((index) => setTab(nav[index][0]));
  if (authStatus === "signed-out") {
    return <AuthGate configured={isSupabaseConfigured()} checking={false} />;
  }
  if (showArrival) {
    return (
      <>
        <div className="login-arrival" role="status">
          <div className="arrival-sun" aria-hidden="true">
            <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 32l10 10 20-21" pathLength="1" strokeWidth="5" />
            </svg>
          </div>
          <p>Signed in to <em>RoleYukti</em></p>
          <Sunrise />
        </div>
        <WorkspaceSkeleton />
      </>
    );
  }
  if (authStatus === "loading" || !ready) {
    if (notice) return <main className="workspace-error" role="alert">
      {notice} <button className="secondary" onClick={() => location.reload()}>Retry</button>
    </main>;
    return <WorkspaceSkeleton checking={authStatus === "loading"} />;
  }

  const repoCounts = Object.fromEntries(Object.entries(repoFilters).map(([name,test])=>[name,repos.filter(test).length]));
  const filteredRepos=repos.filter(r=>repoFilters[filter](r) && repoFilters[indexFilter](r) &&
    (r.owner+"/"+r.name).toLowerCase().includes(query.trim().toLowerCase()));
  const kind = /cannot|could not|failed|invalid|denied|rejected|unavailable|limit reached|error|expired/i.test(notice) ? "error" :
    /workspace changed|incomplete|review|retry|select up to/i.test(notice) ? "warning" :
    /saved|ready|verified|removed|success|indexed|updated/i.test(notice) ? "success" : "info";
  const NoticeIcon={warning:CircleAlert,error:CircleX,success:CheckCircle2,info:Info}[kind];
  const nextStep = !profile.skills.length
    ? { text: "Add your skills or import a resume to start matching roles.", action: "Complete profile", tab: "Career Profile" }
    : !jobs.length
      ? { text: "Paste a job description to see which skills match.", action: "Add a job", tab: "Job Discovery" }
      : { text: "Choose a saved role and tailor your resume to its requirements.", action: "Open resume studio", tab: "Resume Studio" };

  return (
    <main className={tab==="GitHub Intelligence"?"app-shell github-active":"app-shell"} onPointerDown={playTouchIcon}>
      <aside className="sidebar">
        <div className="brand">
          <Image
            className="brand-logo"
            src="/roleyukti-logo.png"
            alt="RoleYukti — Job-Tailored Resumes from Your GitHub"
            width={1392}
            height={240}
            unoptimized
            priority
          />
          <Image className="brand-symbol" src="/roleyukti-symbol.png" alt="" width={128} height={128} unoptimized />
        </div>
        <nav
          {...navigation}
          aria-label="Main navigation"
          style={{
            "--tab-count": nav.length,
            "--tab-index": nav.findIndex(([label]) => label === activeTab),
          } as React.CSSProperties}
        >
          <span className="nav-glass" aria-hidden="true" />
          {nav.map(([label, Icon, short]) => (
            <button
              key={label}
              className={activeTab === label ? "nav-active" : ""}
              onClick={() => setTab(label)}
              aria-label={label}
              aria-current={activeTab === label ? "page" : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              <span className="nav-label">{label}</span><span className="short-label">{short}</span>
            </button>
          ))}
        </nav>
        <div className="local-status"><span className="status-dot"/><div><strong>Private workspace</strong><span>Account-scoped data</span></div></div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div><p className="eyebrow">RoleYukti</p><h1>{tab === "Jobs" ? "Job match" : tab}</h1></div>
          <div className="account-actions">
            <button className="account-trigger" popoverTarget="account-menu" aria-label="Account and sign out">
              {(profile.name.trim() || authEmail || "R").slice(0, 1).toUpperCase()}
            </button>
            <div id="account-menu" popover="auto">
              <strong>{profile.name || "My account"}</strong>
              <span>{authEmail}</span>
              <button className="secondary" onClick={signOut}><ActionIcon name="logout"/>Sign out</button>
            </div>
          </div>
        </header>
        {notice && <button className={"workspace-message "+kind} role="status" onClick={()=>setNotice("")}>
          <NoticeIcon size={16}/><span>{notice}</span><X size={15} aria-label="Dismiss"/>
        </button>}

        <div className="workspace-view" key={tab}>
        {tab === "Dashboard" && (
          <div className="page-stack">
            <section className="workspace-welcome">
              <Sunrise />
              <h2>{profile.name.trim()
                ? <>Welcome back, <em>{profile.name.trim().split(/\s+/)[0]}.</em></>
                : <>Make your <em>next move.</em></>}</h2>
              <p>{nextStep.text}</p>
              <div className="welcome-actions">
                <button className="primary" onClick={() => setTab(nextStep.tab)}>
                  {nextStep.action}<ChevronRight size={17}/>
                </button>
                <button className="secondary" onClick={() => setTab(nextStep.tab === "Job Discovery" ? "GitHub Intelligence" : "Job Discovery")}>
                  {nextStep.tab === "Job Discovery" ? "Review GitHub" : "Manage jobs"}
                </button>
              </div>
            </section>
            <div className="metric-grid">
              <Metric icon={BriefcaseBusiness} onOpen={() => setTab("Job Discovery")} label="Opportunities" value={groups.length} detail={`${groups.filter(([job]) => (matches[job.id]?.score ?? 0) >= 70).length} strong matches`} />
              <Metric icon={GitBranch} onOpen={() => setTab("GitHub Intelligence")} label="Repositories" value={repos.length} detail="GitHub projects" />
              <Metric icon={ClipboardList} onOpen={() => setTab("Applications")} label="Applications" value={applications.length} detail={`${applications.filter((a) => a.status === "Interview").length} interviews`} />
              <Metric icon={Sparkles} onOpen={() => setTab("Resume Studio")} label="Resume versions" value={resumes.filter(item=>!item.archived).length} detail="Tailored drafts" />
            </div>
            <div className="two-column">
              <div className="panel"><PanelTitle title="Recent jobs" action="View all" onAction={() => setTab("Job Discovery")}/>
                {groups.slice(0, 4).map(([job]) => <JobRow key={job.id} job={job} match={matches[job.id]} onOpen={() => { setSelectedJob(job.id); setTab("Jobs"); }} />)}
                {!jobs.length && <EmptyState text="Paste a job description to calculate your first match." />}
              </div>
              <div className="panel"><PanelTitle title="GitHub projects" action="Manage" onAction={() => setTab("GitHub Intelligence")}/>
                {repos.slice(0, 5).map((repo) => <a className="repo-row" key={repo.id} href={repo.url} target="_blank" rel="noopener noreferrer"><div className="repo-icon"><GitBranch size={16}/></div><div><strong>{repo.name}</strong><span>{repo.language || "Mixed"} · {repo.stars} {repo.stars === 1 ? "star" : "stars"}</span></div><ChevronRight size={16}/></a>)}
                {!repos.length && <EmptyState text="Connect GitHub to build evidence-backed project entries." />}
              </div>
            </div>
          </div>
        )}

        {tab === "Career Profile" && (
          <div className="form-layout">
            <div className="panel profile-form">
              <PanelTitle title="Verified career profile" action="Private to your account" />
              <div className="field-grid">
                <Field label="Full name" value={profile.name} onChange={(v) => setProfile({ ...profile, name: v })}/>
                <Field label="Professional headline" value={profile.headline} onChange={(v) => setProfile({ ...profile, headline: v })}/>
                <Field label="Email" value={profile.email} onChange={(v) => setProfile({ ...profile, email: v })}/>
                <Field label="Phone" value={profile.phone} onChange={(v) => setProfile({ ...profile, phone: v })}/>
                <Field label="Location" value={profile.location} onChange={(v) => setProfile({ ...profile, location: v })}/>
                <Field label="Education" value={profile.education} onChange={(v) => setProfile({ ...profile, education: v })}/>
                <Field label="CGPA" value={profile.cgpa} onChange={(v) => setProfile({ ...profile, cgpa: v })}/>
                <Field label="Graduation year" value={profile.graduationYear} onChange={(v) => setProfile({ ...profile, graduationYear: v })}/>
              </div>
              <label className="field wide">Professional summary<textarea value={profile.summary} onChange={(e) => setProfile({ ...profile, summary: e.target.value })}/></label>
              <label className="field wide">Skills (comma separated)<input value={profile.skills.join(", ")} onChange={(e) => setProfile({ ...profile, skills: e.target.value.split(",").map((s) => s.trimStart()) })}/></label>
              <label className="field wide">Experience (one item per line)<textarea value={profile.experience.join("\n")} onChange={(e) => setProfile({ ...profile, experience: e.target.value.split("\n") })}/></label>
              <label className="field wide">Projects (one item per line)<textarea value={profile.projects.join("\n")} onChange={(e) => setProfile({ ...profile, projects: e.target.value.split("\n") })}/></label>
              <label className="field wide">Certifications and achievements (one item per line)<textarea value={profile.certifications.join("\n")} onChange={(e) => setProfile({ ...profile, certifications: e.target.value.split("\n") })}/></label>
              <div className="field-grid">
                <Field label="GitHub URL" value={profile.links.github} onChange={(v) => setProfile({ ...profile, links: { ...profile.links, github: v } })}/>
                <Field label="LinkedIn URL" value={profile.links.linkedin} onChange={(v) => setProfile({ ...profile, links: { ...profile.links, linkedin: v } })}/>
                <Field label="Portfolio URL" value={profile.links.portfolio} onChange={(v) => setProfile({ ...profile, links: { ...profile.links, portfolio: v } })}/>
              </div>
              <div className="form-actions"><ActionButton className="primary" action={saveProfile} pending="Saving…" onError={setNotice}><ActionIcon name="save"/> Save profile</ActionButton></div>
            </div>
            <div className="panel upload-panel">
              <div className="upload-icon"><UploadCloud size={24}/></div><h3>Import master resume</h3><p>PDF or DOCX</p>
              {review && <form className="import-review" onSubmit={event=>{
                event.preventDefault();
                const selected=new FormData(event.currentTarget);
                const draft={...profile,links:{...profile.links}};
                for(const {field,value} of review.changes){
                  if(!selected.has(field)) continue;
                  if(field.startsWith("links.")) Object.assign(draft.links,{[field.slice(6)]:value});
                  else {
                    const old=profile[field as keyof Profile];
                    Object.assign(draft,{[field]:Array.isArray(old) && Array.isArray(value)?[...new Set([...old,...value])]:value});
                  }
                }
                setProfile(draft);
                setReview(null);
                setNotice("Draft updated. Review and save your profile.");
              }}>
                <strong>Review {review.source} fields</strong>
                {review.changes.map(({field,value,confidence})=><label key={field}>
                  <input type="checkbox" name={field}/> {field} · {confidence}
                  <span>{Array.isArray(value)?value.join(" · "):value}</span>
                </label>)}
                <button className="primary">Add selected fields</button>
                <button type="button" className="secondary" onClick={()=>setReview(null)}>Cancel</button>
              </form>}
              <label
                className={`upload-button${isUploadingResume ? " is-uploading" : ""}${isResumeDragActive ? " is-dragging" : ""}`}
                aria-busy={isUploadingResume}
                onDragEnter={(event) => {
                  event.preventDefault();
                  if (!isUploadingResume) setIsResumeDragActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsResumeDragActive(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsResumeDragActive(false);
                  const file = event.dataTransfer.files[0];
                  if (file && !isUploadingResume) void uploadResume(file);
                }}
              >
                <span className="upload-button-icon" aria-hidden="true"><UploadCloud size={18}/></span>
                <span className="upload-button-text">
                  {isUploadingResume ? "Parsing your resume..." : isResumeDragActive ? "Drop it to upload" : "Drop file to upload"}
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx"
                  aria-label="Choose a PDF or DOCX resume"
                  disabled={isUploadingResume}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    const file = input.files?.[0];
                    input.value = "";
                    if (file) void uploadResume(file);
                  }}
                />
              </label>
              <small>Documents are parsed locally.</small>
            </div>
          </div>
        )}

        {tab === "GitHub Intelligence" && (
          <div className="github-page">
            <section className="github-card">
              {connection.saved ? <>
                <div className="gh-account">
                  <GitHubMark size={24}/>
                  <div>
                    <strong>{connection.login}</strong>
                    <span role="status" className={connection.needsUpdate?"gh-status invalid":"gh-status"}>
                      {connection.needsUpdate?"Update required":"Connected"}
                    </span>
                  </div>
                  <button aria-label="GitHub connection settings" onClick={openSettings}><Settings size={18}/></button>
                </div>
                <dl className="gh-counts">
                  {["All","Public","Private"].map(name=><div key={name}>
                    <dt>{name==="All"?"Repositories":name}</dt><dd>{repoCounts[name]}</dd>
                  </div>)}
                </dl>
              </> : <>
                <Field label="GitHub username" value={githubUser} onChange={setGithubUser}/>
                <button className="primary" onClick={openSettings}><GitHubMark size={20}/>Connect GitHub</button>
              </>}
              <ActionButton className={connection.saved?"primary":"gh-public"} action={()=>scanGithub()} pending="Syncing…" onError={setGithubError} disabled={!githubUser.trim() || writing}>
                <RefreshCw size={15}/> {connection.saved?"Sync repositories":"Sync public repositories"}
              </ActionButton>
              {connection.syncedAt && <small>Last synced <time dateTime={connection.syncedAt}>{syncTime(connection.syncedAt)}</time></small>}
              {githubError && !settingsOpen && <p className="gh-error" role="alert">{githubError}</p>}
            </section>
            <section className="gh-list" aria-label="Repositories">
              <div className="repo-heading">
                <h2>Repositories</h2>
                <button aria-label="Search repositories" aria-expanded={showSearch} onClick={()=>{setShowSearch(!showSearch);setQuery("");}}><Search size={18}/></button>
                <button aria-label="Filter by indexing status" aria-expanded={showIndex} aria-pressed={indexFilter!=="All"} onClick={()=>setShowIndex(!showIndex)}><Funnel size={18}/></button>
              </div>
              {showSearch && <input className="gh-search" type="search" aria-label="Find repository" placeholder="Search repositories" autoFocus value={query} onChange={e=>{setExpandedList(false);setQuery(e.target.value);}}/>}
              {showIndex && <select className="gh-search" aria-label="Indexing status" value={indexFilter} onChange={e=>{setExpandedList(false);setIndexFilter(e.target.value);}}>
                <option value="All">Any indexing status</option>
                {["Indexed","Incomplete"].map(name=><option key={name} value={name}>{name} ({repoCounts[name]})</option>)}
              </select>}
              <div className="gh-tabs" role="group" aria-label="Repository visibility">
                {["All","Public","Private"].map(name=><button key={name} aria-pressed={filter===name} onClick={()=>{setExpandedList(false);setFilter(name);}}><span>{name}</span></button>)}
              </div>
              <div className="github-card repo-list">
                {filteredRepos.slice(0,expandedList?undefined:3).map(repo=>
                  <RepositoryControls key={repo.id+String(repo.permission)} repo={repo}
                    retry={()=>scanGithub(repo.id)} save={prefs=>githubAction("PATCH",repo.id,prefs)}/>)}
                {!filteredRepos.length && <p className="repo-empty">{repos.length?"No repositories match these filters.":"Sync to see your repositories."}</p>}
                {(filteredRepos.length>3 || repoCounts.Incomplete>0) && <div className="repo-footer">
                  {filteredRepos.length>3 && <button aria-expanded={expandedList} onClick={()=>setExpandedList(!expandedList)}>
                    {expandedList?"Show fewer":"Show all "+filteredRepos.length}
                  </button>}
                  {repoCounts.Incomplete>0 && <ActionButton className="retry-link" action={()=>scanGithub("incomplete")} disabled={writing} pending="Retrying…" onError={setGithubError}>Retry {repoCounts.Incomplete} incomplete</ActionButton>}
                </div>}
              </div>
            </section>
            <button className="github-card gh-manage" onClick={openSettings}>
              <ShieldCheck size={18}/>Manage GitHub connection<ChevronDown size={18}/>
            </button>
            {settingsOpen && <dialog ref={settingsDialog} className="gh-sheet" aria-labelledby="gh-dialog-title"
              onClose={()=>{setSettingsOpen(false);setGithubError("");}}>
              <div className="repo-heading"><h2 id="gh-dialog-title">GitHub connection</h2>
                <button aria-label="Close settings" onClick={()=>settingsDialog.current?.close()}><X size={20}/></button>
              </div>
              {connection.saved ? <p>{connection.login} · Token saved</p> :
                <Field label="GitHub username" value={githubUser} onChange={setGithubUser}/>}
              <GithubTokenField saved={Boolean(connection.saved)} disabled={!githubUser.trim() || writing} save={saveGithubToken} onError={setGithubError}/>
              {githubError && <p className="gh-error" role="alert">{githubError}</p>}
              {connection.saved && <div className="github-actions">
                <ActionButton className="secondary" action={()=>githubAction("POST")} disabled={writing} pending="Testing…" onError={setGithubError}>Test connection</ActionButton>
                <button className="secondary" disabled={writing} onClick={()=>{if(confirm("Remove the token, private records and their entries in saved resumes?")) void githubAction("DELETE");}}>Disconnect GitHub</button>
              </div>}
              <details><summary>How to create a token</summary>
                <p>In <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">GitHub settings</a>, choose repositories, set an expiration date and grant read-only Metadata and Contents access. Generate the token and paste it here.</p>
              </details>
            </dialog>}
          </div>
        )}

        {tab === "Job Discovery" && (
          <div className="job-workspace">
            <div className="panel job-composer">
              <div className="composer-heading">
                <span className="composer-mark"><Sparkles size={22}/></span>
                <div><h2>Check your fit</h2><p>Compare a job with your profile and GitHub projects.</p></div>
              </div>
              <div className="field">
                <div className="description-heading">
                  <label htmlFor="job-description">Job description</label>
                  {jobForm.description && <button onClick={() => setJobForm({ ...jobForm, description: "" })}>Clear text</button>}
                </div>
                <textarea id="job-description" placeholder="Paste the responsibilities and requirements here…" maxLength={100000}
                  value={jobForm.description} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })}/>
              </div>
              <SkillPreview description={jobForm.description}/>
              <details className="role-options">
                <summary>
                  <BriefcaseBusiness size={17}/>
                  <span>{[jobForm.title, jobForm.company].filter(Boolean).join(" · ") || "Add role details"}</span>
                  <small>Optional</small><ChevronRight size={17}/>
                </summary>
                <div>
                  <div className="field-grid">
                    <Field label="Job title" value={jobForm.title} onChange={(v) => setJobForm({ ...jobForm, title: v })}/>
                    <Field label="Company" value={jobForm.company} onChange={(v) => setJobForm({ ...jobForm, company: v })}/>
                    <Field label="Location" value={jobForm.location} onChange={(v) => setJobForm({ ...jobForm, location: v })}/>
                    <Field label="Work type" value={jobForm.workType} onChange={(v) => setJobForm({ ...jobForm, workType: v })}/>
                  </div>
                  <label className="field">Application URL
                    <input type="url" placeholder="Saved link only · paste the description separately" value={jobForm.applyUrl} onChange={(e) => setJobForm({ ...jobForm, applyUrl: e.target.value })}/>
                    <small className="field-hint">Saved for reference. Only the pasted description is analysed.</small>
                  </label>
                </div>
              </details>
              <button className="primary analyse" onClick={addJob} disabled={isAnalyzingJob || !jobForm.description.trim()} aria-busy={isAnalyzingJob}>
                <Sparkles size={18}/> {isAnalyzingJob ? "Analysing…" : "Analyse and match"}
              </button>
            </div>
            <div className="panel saved-matches">
              <div className="panel-title"><h3>Saved matches</h3><span>{groups.length}</span></div>
              {groups.map(([job, ...copies]) => <Fragment key={job.id}>
                <JobRow job={job} match={matches[job.id]} onOpen={() => { setSelectedJob(job.id); setTab("Jobs"); }} />
                {copies.length > 0 && <details><summary>{copies.length} earlier copies</summary>
                  {copies.map(copy => <Fragment key={copy.id}><JobRow job={copy} match={matches[copy.id]} onOpen={() => { setSelectedJob(copy.id); setTab("Jobs"); }} />
                    <button className="secondary" onClick={()=>{
                      if(confirm("Link this copy’s applications and resumes to the main posting? Restore the archived copy to undo.")){
                        void revise("jobs",{id:copy.id,mergeInto:job.id}).catch(()=>setNotice("Could not merge copies. Refresh and retry."));
                      }
                    }}>Merge copy</button>
                  </Fragment>)}
                </details>}
              </Fragment>)}
              {jobs.some(job=>job.archived) && <details><summary>Archived opportunities</summary>
                {jobs.filter(job=>job.archived).map(job=><button className="secondary" key={job.id} onClick={()=>archive("jobs",job.id,false)}>Restore {job.title} · {job.company}</button>)}
              </details>}
              {!jobs.length && <p>Your first match will appear here after analysis.</p>}
            </div>
          </div>
        )}

        {(tab === "Jobs") && (
          <div className="job-detail">
            {jobs.filter((job) => job.id === selectedJob).map((job) => {
              const match = matches[job.id];
              return <Fragment key={job.id}><div className="panel"><p className="eyebrow">SELECTED OPPORTUNITY</p>
                <button className="secondary" onClick={()=>archive("jobs",job.id,!job.archived)}>{job.archived?"Restore":"Archive"}</button><h2>{job.title}</h2><h3>{job.company} · {job.location}</h3><div className="chip-row">{job.requirements.map((skill) => <span key={skill}>{skill}</span>)}</div><div className="form-actions"><ActionButton className="primary" action={()=>generateAIResumes(job.id)} pending="Generating AI Resumes…" onError={setNotice}><Sparkles size={17}/> Generate AI Resumes</ActionButton>{job.applyUrl && <a className="secondary" href={job.applyUrl} target="_blank"><ActionIcon name="external"/>Open application</a>}<ActionButton className="secondary" action={() => saveApplication(job.id)} pending="Saving…" onError={setNotice}><ActionIcon name="bookmark"/> Save application</ActionButton></div></div>
              {match && <div className="match-layout">
                <div className="score-card">
                  <div className="score-ring" style={{ "--score": `${(match.score ?? 0) * 3.6}deg` } as React.CSSProperties}>
                    <strong>{match.score === null ? "—" : `${match.score}%`}</strong>
                    <span>{match.score === null ? "not assessed" : "match"}</span>
                  </div>
                  <p>Explainable estimate — not a hiring prediction.</p>
                </div>
                <div className="panel">
                  <PanelTitle title="Why you match"/>
                  <p>{match.confidence} confidence · {match.confidenceReason}</p>
                  {match.inferred.length > 0 && <p>Inferred competencies · {match.inferred.join(", ")}</p>}
                  {match.transferable.length > 0 && <p>Transferable evidence · {match.transferable.join(", ")}</p>}
                  <details><summary>Eligibility checks ({match.eligibility.length})</summary>
                    {match.eligibility.map((item,index)=><p key={index}>{item.requirement} · {item.status} · {item.detail}</p>)}
                  </details>
                  <details><summary>Requirement evidence</summary>{match.categoryScores.map(item=><p key={item.label}>{item.label} · {item.explanation}</p>)}{match.reasons.map(reason => <p key={reason}>{reason}</p>)}</details>
                  <div className="match-category-list">{match.categoryScores.map((category) => (
                    <div className="match-category" key={category.label}>
                      <span>{category.label}</span>
                      <strong>{category.score === null ? "not assessed" : `${category.score}%`}</strong>
                    </div>
                  ))}</div>
                  <div className="match-columns">
                    <div><h4>Matched</h4>{match.matched.map((item) => <div className="fact good" key={item}><CheckCircle2 size={15}/>{item}</div>)}</div>
                    <div><h4>Missing or unverified</h4>{match.missing.map((item) => <div className="fact warn" key={item}>{item}</div>)}</div>
                  </div>
                  {match.eligibilityFlags.map((flag) => <div className="eligibility" key={flag}>{flag}</div>)}
                </div>
              </div>}</Fragment>;
            })}
          </div>
        )}

        {tab === "Resume Studio" && (
          <div className="page-stack compact-workspace">
            {aiGenerationResult && (
              <AIComparisonPanel
                result={aiGenerationResult}
                generating={aiGenerating}
                onRegenerate={()=>generateAIResumes()}
                onPreview={(versionId) => {
                  const found = resumes.find((r) => r.id === versionId);
                  if (found) previewResume(found).catch((err) => setNotice(err instanceof Error ? err.message : "Preview failed"));
                }}
                onSelectVersion={(versionId) => {
                  const found = resumes.find((r) => r.id === versionId);
                  if (found) setNotice(`Selected AI resume (${versionId.slice(0, 8)}). Edit or download below.`);
                }}
                onDownload={(versionId, format) => {
                  exportResume(versionId, format).catch((err) => setNotice(err instanceof Error ? err.message : "Export failed"));
                }}
              />
            )}
            <div className="panel">
              {jobs.length ? (
                <div className="resume-controls">
                  <select aria-label="Choose a job" value={selectedJob} onChange={(e) => setSelectedJob(e.target.value)}>
                    <option value="">Choose a job</option>
                    {jobs.filter(job=>!job.archived).map((job) => <option value={job.id} key={job.id}>{job.title} — {job.company}</option>)}
                  </select>
                  <ActionButton className="secondary" action={generateResume} pending="Generating…" onError={setNotice} disabled={!selectedJob}>Generate locally</ActionButton>
                  <ActionButton className="primary" action={generateAIResumes} pending="Generating AI Resumes…" onError={setNotice} disabled={!selectedJob}>
                    <Sparkles size={17}/> Generate AI Resumes
                  </ActionButton>
                </div>
              ) : (
                <div className="resume-controls">
                  <p>Save a job to create a tailored resume.</p>
                  <button className="primary" onClick={() => setTab("Job Discovery")}>Add a job</button>
                </div>
              )}
            </div>
            {matches[selectedJob] && <form id="resume-choices" key={selectedJob} className="panel" onSubmit={event => event.preventDefault()}>
              <details>
                <summary>Review projects and skills before generating</summary>
                <fieldset><legend>Projects · choose up to four</legend>
                  {repos.filter(r=>eligible(r,true)).map(repo => <label key={repo.id}><input type="checkbox" name="repo" value={repo.id}
                    defaultChecked={matches[selectedJob].relevantProjectIds.includes(repo.id)} /> {repo.name} {repo.private && "· Private"}</label>)}
                </fieldset>
                <fieldset><legend>Skills · choose up to 24</legend>
                  {[...new Set([...matches[selectedJob].resumeSkills, ...profile.skills])].map(skill =>
                    <label key={skill}><input type="checkbox" name="skill" value={skill}
                      defaultChecked={matches[selectedJob].resumeSkills.slice(0,14).includes(skill)} /> {skill}</label>)}
                </fieldset>
              </details>
            </form>}
            {editing && <VersionEditor initial={editing} save={draft=>revise("resume",draft)} close={()=>setEditing(null)}/>}
            {resumes.some(item=>item.archived) && <details><summary>Archived versions</summary>
              {resumes.filter(item=>item.archived).map(item=><button className="secondary" key={item.id} onClick={()=>archive("resume",item.id,false)}>Restore {item.content.title}</button>)}
            </details>}
            <CompactList title="Saved resumes" limit={3}>
              {resumes.filter(item=>!item.archived).map((resume) => (
                <div className="compact-row" key={resume.id}>
                  <div>
                    <strong>{resume.content.title}</strong>
                    <small>{new Date(resume.updatedAt ?? resume.createdAt).toLocaleString()}</small>
                    <button className="secondary" onClick={()=>setEditing({id:resume.id,title:resume.content.title,
                      summary:resume.content.summary ?? "",experience:resume.content.experience ?? [],
                      privateTitles:resume.content.projects.map(p=>p.private?p.name:null),
                      bullets:resume.content.projects.map(project=>project.private?project.bullets??[]:project.bullets?.length?project.bullets:[project.description]),
                      order:resume.content.order ?? sections})}>Edit copy</button>
                    <button className="secondary" onClick={()=>archive("resume",resume.id,true)}>Archive</button>
                    {!!resume.content.unsupportedClaims?.length && <details>
                      <summary>Review before export ({resume.content.unsupportedClaims.length})</summary>
                      {resume.content.unsupportedClaims.map(message=><p key={message}>{message}</p>)}
                    </details>}
                    {resume.content.projects.length ? (
                      <details className="resume-projects">
                        <summary>Projects and skills ({resume.content.projects.length})</summary>
                        {resume.content.projects.map((project) => (
                          <p key={project.repositoryId ?? project.url}>
                            <strong>{project.name}</strong>
                            <small>{project.skills?.join(", ")}</small>
                            {project.relevancePoints !== undefined && <small>{project.relevancePoints} ranking points · {[...(project.coverage ?? []), ...(project.evidence ?? [])].join(", ") || "Repository metadata or saved bullets"}</small>}
                          </p>
                        ))}
                      </details>
                    ) : <small>No matching GitHub projects</small>}
                    {resume.content.missingRequirements.length > 0 && (
                      <details>
                        <summary>Missing or unverified requirements ({resume.content.missingRequirements.length})</summary>
                        <ul>{resume.content.missingRequirements.map((item, i) => <li key={i}>{item}</li>)}</ul>
                      </details>
                    )}
                  </div>
                  <button className="secondary" onClick={() => previewResume(resume)} disabled={Boolean(previewingResumeId)}
                    aria-label={`Preview and download ${resume.content.title}`}>
                    <ActionIcon name={previewingResumeId === resume.id ? "loading" : "preview"}/>
                    {previewingResumeId === resume.id ? "Loading…" : "Preview"}
                  </button>
                </div>
              ))}
            </CompactList>
          </div>
        )}

        {tab === "Applications" && (
          <div className="page-stack">
            <div className="metric-grid"><Metric label="Total" value={applications.length}/><Metric label="Applied" value={applications.filter((a) => ["Applied","Assessment","Interview","Offer"].includes(a.status)).length}/><Metric label="Interviews" value={applications.filter((a) => a.status === "Interview").length}/><Metric label="Offers" value={applications.filter((a) => a.status === "Offer").length}/></div>
            <div className="panel"><PanelTitle title="Application tracker"/>{applications.map((application) => { const job = jobs.find((item) => item.id === application.jobId); return <div className="application-row" key={application.id}><div><strong>{job?.title || "Unknown role"}</strong><span>{job?.company || "Unknown company"}</span>
                <details><summary>Application details</summary>
                  <form className="page-stack" onSubmit={event => {
                    event.preventDefault();
                    void updateApplication(application, application.status, new FormData(event.currentTarget))
                      .catch(() => setNotice("Could not save application details."));
                  }}>
                    <label className="field">Applied on<input type="date" name="date" defaultValue={application.appliedAt?.slice(0,10)} /></label>
                    <label className="field">Notes<textarea name="notes" maxLength={5000} defaultValue={application.notes} /></label>
                    <label className="field">Resume<select name="resumeVersion" defaultValue={application.resumeVersion ?? ""}>
                      <option value="">None selected</option>
                      {resumes.filter(resume => resume.jobId === application.jobId && resume.originalJobId===application.originalJobId).map(resume =>
                        <option key={resume.id} value={resume.id}>{resume.content.title} · {new Date(resume.createdAt).toLocaleString()}</option>)}
                    </select></label>
                    <button className="secondary">Save details</button>
                  </form>
                </details></div><select aria-label={`Status for ${job?.title}`} value={application.status} onChange={(e) => updateApplication(application, e.target.value)}>{["Interested","Preparing","Withdrawn","Discovered","Saved","Analysed","Resume generated","Awaiting approval","Applied","Assessment","Interview","Rejected","Offer"].map((status) => <option key={status}>{status}</option>)}</select></div>; })}{!applications.length && <EmptyState text="Save an opportunity to begin tracking it."/>}</div>
          </div>
        )}
        </div>
      </section>
      {preview && <div className="resume-preview-overlay" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setPreview(null);
      }}>
        <section className="resume-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="resume-preview-title">
          <header className="resume-preview-header">
            <div><p className="eyebrow">RESUME PREVIEW</p><h2 id="resume-preview-title">{preview.title}</h2><p>Review all pages before downloading.</p></div>
            <button className="resume-preview-close" aria-label="Close resume preview" onClick={() => setPreview(null)}><ActionIcon name="close"/></button>
          </header>
          <div className="resume-preview-image-wrap"><iframe src={preview.url} title={preview.title+" PDF preview"} style={{width:"100%",height:"65vh",border:0}}/></div>
          <div style={{maxHeight:"22vh",overflowY:"auto",paddingInline:18}}>
            {resumes.find(r=>r.id===preview.resumeId)?.content.projects.filter(p=>p.private).map(p=>
              <article key={p.repositoryId} style={{overflowWrap:"anywhere"}}>
                <strong>Private · {p.name}</strong>
                <p>{p.skills?.join(", ")}</p>
                {p.bullets?.map(line=><p key={line}>{line}</p>)}
                <small>{p.url ? p.url+" · Recruiters may lack access" : "Repository link hidden"}</small>
              </article>)}
            <DownloadActions onExport={(format) => exportResume(preview.resumeId, format)} />
          </div>
        </section>
      </div>}
    </main>
  );
}

function CompactList({ title, limit, children }: { title: string; limit: number; children: React.ReactNode[] }) {
  if (!children.length) return null;
  return (
    <section className="panel compact-list">
      <h2>{title} ({children.length})</h2>
      {children.slice(0, limit)}
      {children.length > limit && (
        <details>
          <summary>More {title.toLowerCase()} ({children.length - limit})</summary>
          {children.slice(limit)}
        </details>
      )}
    </section>
  );
}

function GithubTokenField({saved,disabled,save,onError}:{
  saved:boolean;
  disabled:boolean;
  save:(input:HTMLInputElement)=>Promise<void>;
  onError:(message:string)=>void;
}) {
  const [editing,setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  if (saved && !editing) {
    // This is a fixed visual indicator. It is never submitted or derived from the PAT.
    return <div className="scan-controls github-token">
      <label className="field">Personal access token
        <input key="saved-indicator" type="text" value="••••••••••••" aria-label="Saved personal access token, hidden" readOnly />
      </label>
      <button className="secondary" onClick={()=>setEditing(true)}>Replace token</button>
    </div>;
  }

  async function submit() {
    if (!input.current) return;
    await save(input.current);
    setEditing(false);
  }
  return <>
    <div className="scan-controls github-token">
      <label className="field">{saved ? "New personal access token" : "Personal access token"}
        <input key="replacement" ref={input} type="password" autoComplete="new-password" placeholder="Enter your GitHub token" spellCheck={false} maxLength={500}/>
      </label>
      <ActionButton className="primary" action={submit} pending="Saving…" onError={onError} disabled={disabled}>
        Save token
      </ActionButton>
      {saved && <button className="secondary" onClick={()=>setEditing(false)}>Cancel</button>}
    </div>
    <small>{saved ? "Your current token stays active until the replacement is saved." : "Use an expiring fine-grained token with read-only Metadata and Contents."}</small>
  </>;
}

function ActionButton({ action, pending, disabled, className, children, onError }: {
  action: () => Promise<void>;
  pending: string;
  disabled?: boolean;
  className: string;
  children: React.ReactNode;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className={className} onClick={run} disabled={disabled || busy} aria-busy={busy}>
      {busy ? <><ActionIcon name="loading"/>{pending}</> : children}
    </button>
  );
}

function DownloadActions({ onExport }: { onExport: (format: "pdf" | "tex") => Promise<void> }) {
  const [pending, setPending] = useState<"pdf" | "tex" | null>(null);
  const [message, setMessage] = useState("");

  async function download(format: "pdf" | "tex") {
    setPending(format);
    setMessage("");
    try {
      await onExport(format);
      setMessage("Download requested. Check your browser’s downloads.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Download failed. Please try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <p className="download-message" role="status">{message}</p>
      <footer className="resume-preview-actions">
        {(["tex", "pdf"] as const).map(format => (
          <button key={format} className={format === "pdf" ? "primary" : "secondary"}
            disabled={!!pending} aria-busy={pending === format} onClick={() => download(format)}>
            <ActionIcon name="download"/>
            {pending === format ? "Preparing" : "Download"} {format === "pdf" ? "PDF" : "LaTeX"}
          </button>
        ))}
      </footer>
    </div>
  );
}


function SkillPreview({ description }: { description: string }) {
  const text = useDeferredValue(description);
  const { requirements: skills, mandatory, preferred, optional } = useMemo(() => extractRequirements(text), [text]);
  return (
    <div className="skill-preview">
      <p role="status">{!text.trim() ? "Recognized skills will appear here" :
        skills.length ? `${skills.length} skill${skills.length === 1 ? "" : "s"} detected` : "No recognized skills yet"}</p>
      {skills.map(skill => <span key={skill}>{skill}{mandatory.includes(skill) ? " · required" : preferred.includes(skill) ? " · preferred" : ""}</span>)}
      {optional.map(item=><span key={item}>{item} · optional</span>)}
      {competencies(text).map(item => <span key={item}>{item} · inferred</span>)}
    </div>
  );
}

function Metric({ icon: Icon, onOpen, label, value, detail }: { icon?: typeof GitBranch; onOpen?: () => void; label: string; value: number; detail?: string }) {
  if (!onOpen || !Icon) return <div className="metric-card"><span>{label}</span><strong>{value}</strong></div>;
  return <button className="metric-card" onClick={onOpen}><Icon size={18} aria-hidden="true"/><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</button>;
}
function PanelTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <div className="panel-title"><h3>{title}</h3>{action && (onAction ? <button onClick={onAction}>{action}<ChevronRight size={14}/></button> : <small>{action}</small>)}</div>;
}
function Field({ label, value, onChange, secret }: { label: string; value: string; onChange: (v: string) => void; secret?: boolean }) {
  return <label className="field">{label}<input autoComplete={secret?"new-password":undefined} type={secret ? "password" : "text"} value={value} onChange={(e) => onChange(e.target.value)}/></label>;
}
function EmptyState({ text }: { text: string }) { return <div className="empty-state"><div className="empty-icon"><Plus size={18}/></div><p>{text}</p></div>; }
function JobRow({ job, match, onOpen }: { job: Job; match?: Match; onOpen: () => void }) {
  return <button className="job-row" onClick={onOpen}><div><strong>{job.title}</strong><span>{job.company} · {job.location}</span></div>{match ? <div className="match-badge">{match.score === null ? "not assessed" : `${match.score}%`}</div> : null}<ChevronRight size={16}/></button>;
}

function WorkspaceSkeleton({ checking = false }: { checking?: boolean }) {
  return (
    <main id={checking ? "signed-in" : undefined} className="app-shell workspace-skeleton" role="status">
      <span className="sr-only">Loading your workspace…</span>
      <aside className="sidebar" aria-hidden="true">
        <div className="brand"><i style={{ width: "85%", height: 30 }} /></div>
        {Array.from({ length: 6 }, (_, index) => (
          <div className="skeleton-row" key={index}>
            <i className="skeleton-icon" /><i style={{ width: index % 2 ? "65%" : "50%" }} />
          </div>
        ))}
      </aside>
      <section className="content" aria-hidden="true">
        <div className="topbar"><i style={{ width: 140, height: 26 }} /><i className="skeleton-icon" /></div>
        <div className="page-stack">
          <div className="workspace-welcome">
            <i style={{ width: "58%", height: "clamp(32px, 4vw, 54px)" }} />
            <i style={{ width: "72%" }} />
            <i style={{ width: "38%", height: 38, borderRadius: 24 }} />
          </div>
          <div className="metric-grid">
            {[1, 2, 3, 4].map(item => <div className="metric-card" key={item}>
              <i style={{ width: "65%" }} /><i style={{ width: "32%", height: 30 }} /><i style={{ width: "78%" }} />
            </div>)}
          </div>
          <div className="two-column">
            {[1, 2].map(panel => <div className="panel" key={panel}>
              <i style={{ width: "40%", height: 18, marginBottom: 14 }} />
              {[1, 2, 3, 4].map(row => <div className="skeleton-row" key={row}>
                <i className="skeleton-icon" />
                <div style={{ flex: 1 }}><i style={{ width: row % 2 ? "76%" : "58%" }} /><i style={{ width: "40%" }} /></div>
              </div>)}
            </div>)}
          </div>
        </div>
      </section>
    </main>
  );
}
