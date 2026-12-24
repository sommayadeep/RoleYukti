import {sections} from "./revisions.ts";
import {categoryFor,uniqueSkills} from "./skill-matcher.ts";
import type { CareerProfile } from "./store";

export type ResumeProject = {
  private?: boolean;
  repositoryId?: number;
  permission?: string;
  name: string;
  description: string;
  bullets?: string[];
  skills?: string[];
  evidence?: string[];
  url: string;
  linkLabel?: string;
};

export type ResumeContent = {
  order?:string[];
  profile: CareerProfile;
  summary: string;
  skills: string[];
  experience: string[];
  education: string;
  certifications: string[];
  projects: ResumeProject[];
};

const monthRange = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}\s*[–—-]\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}|Present|Current)\b/i;
export function escapeLatex(value: string) {
  return value.replace(/[\\{}#$%&_~^]/g, (character) => ({
    "\\": "\\textbackslash{}",
    "{": "\\{",
    "}": "\\}",
    "#": "\\#",
    "$": "\\$",
    "%": "\\%",
    "&": "\\&",
    "_": "\\_",
    "~": "\\textasciitilde{}",
    "^": "\\textasciicircum{}",
  })[character] ?? character);
}

function safeHref(value: string, label: string) {
  try {
    const url = new URL(value);
    if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return escapeLatex(label);
    if (/[{}\\^]/.test(url.href) || url.username || url.password) return escapeLatex(label);
    if (/[#%]/.test(url.href)) return `\\href{${escapeLatex(url.href)}}{${escapeLatex(label)}}`;
    return `\\href{\\detokenize{${url.href}}}{${escapeLatex(label)}}`;
  } catch {
    return escapeLatex(label);
  }
}

function splitSentences(text: string) {
  return text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean);
}

function groupedSkills(skills:string[]){
  const groups=new Map<string,string[]>();
  for(const value of uniqueSkills(skills)){
    const label=categoryFor(value);
    groups.set(label,[...(groups.get(label) ?? []),value]);
  }
  return [...groups].map(([label,values])=>({label,values}));
}

function itemize(items: string[]) {
  if (!items.length) return "";
  return [
    "\\begin{itemize}",
    "\\setlength{\\itemsep}{1pt}\\setlength{\\topsep}{1pt}\\setlength{\\parsep}{0pt}",
    ...items.map((item) => `\\item ${escapeLatex(item)}`),
    "\\end{itemize}",
  ].join("\n");
}

function linkedLine(value: string, label: string) {
  return value ? safeHref(value, label) : "";
}

export function buildResumeLatex(content: ResumeContent, compact = false) {
  const profile = content.profile;
  const length=[content.summary,content.education,...content.experience,...content.skills,
    ...content.certifications,...content.projects.flatMap(item=>item.bullets ?? [item.description])].join(" ").length;
  const dense=compact || length>3000;
  const bodySize=dense?"10":"11";
  const lineHeight=dense?"12":"14";
  const margin=dense?"1.35cm":"1.8cm";
  const contact = [
    escapeLatex(profile.location),
    profile.phone ? linkedLine(`tel:${profile.phone.replace(/[^\d+]/g, "")}`, profile.phone) : "",
    profile.email ? linkedLine(`mailto:${profile.email}`, profile.email) : "",
  ].filter(Boolean).join(" \\textbar{} ");
  const links = [
    profile.links.portfolio ? linkedLine(profile.links.portfolio, profile.links.portfolio.replace(/^https?:\/\//i, "")) : "",
    profile.links.linkedin ? linkedLine(profile.links.linkedin, profile.links.linkedin.replace(/^https?:\/\//i, "")) : "",
    profile.links.github ? linkedLine(profile.links.github, profile.links.github.replace(/^https?:\/\//i, "")) : "",
  ].filter(Boolean).join(" \\textbar{} ");

  const experience = content.experience.map((entry) => {
    const normalized = entry.replace(/\s+/g, " ").trim();
    const date = normalized.match(monthRange);
    const heading = date?.index !== undefined ? normalized.slice(0, date.index).trim() : normalized;
    const details = date?.index !== undefined ? normalized.slice(date.index + date[0].length).trim() : "";
    return [
      `\\noindent\\textbf{${escapeLatex(heading)}}\\hfill ${escapeLatex(date?.[0] ?? "")}\\par`,
      itemize(splitSentences(details)),
    ].filter(Boolean).join("\n");
  }).join("\n");

  const projects = content.projects.map((project) => {
    const bullets = project.bullets?.length ? project.bullets : splitSentences(project.description);
    const stack = project.skills?.length
      ? ` \\textbar{} \\textit{${escapeLatex(project.skills.join(", "))}}`
      : "";
    const label = project.url ? safeHref(project.url, project.linkLabel || "GitHub") : "";
    return [
      `\\noindent\\textbf{${escapeLatex(project.name)}}${stack}\\hfill ${label}\\par`,
      itemize(bullets),
    ].filter(Boolean).join("\n");
  }).join("\n");
  const skillRows = groupedSkills(content.skills)
    .map((group) => `\\textbf{${escapeLatex(group.label)}:} ${escapeLatex(group.values.join(", "))}\\par`)
    .join("\n");

  const body:Record<string,string>={
    Summary:escapeLatex(content.summary),
    Education:content.education.split("\n").map(escapeLatex).join("\\par\n"),
    Skills:skillRows,
    Experience:experience,
    Projects:projects,
    "Achievements and Certifications":itemize(content.certifications),
  };
  const ordered=(content.order ?? sections).filter(name=>sections.includes(name) && body[name])
    .map(name=>`\\resumeSection{${name}}\n${body[name]}`).join("\n");

  return String.raw`\documentclass[10pt,a4paper]{article}
\usepackage[a4paper,margin=${margin}]{geometry}
\usepackage{hyperref}
\hypersetup{colorlinks=true,urlcolor=blue,linkcolor=black}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\linespread{0.96}
\pagestyle{empty}
\newcommand{\resumeSection}[1]{\par\vspace{4pt}\noindent\textbf{\MakeUppercase{#1}}\par\vspace{1pt}\hrule height 0.35pt\vspace{2pt}}
\begin{document}
\raggedright
\setlength{\emergencystretch}{2em}
\fontsize{${bodySize}pt}{${lineHeight}pt}\selectfont
\begin{center}
{\fontsize{17pt}{19pt}\selectfont\bfseries ${escapeLatex(profile.name)}}\par
\vspace{1pt}
{\fontsize{8.5pt}{10pt}\selectfont ${contact}}\par
{\fontsize{8.2pt}{9.5pt}\selectfont ${links}}
\end{center}
\vspace{-2pt}
${ordered}
\end{document}
`;
}
