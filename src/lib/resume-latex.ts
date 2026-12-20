import type { CareerProfile } from "./store";

export type ResumeProject = {
  name: string;
  description: string;
  bullets?: string[];
  skills?: string[];
  evidence?: string[];
  url: string;
  linkLabel?: string;
};

export type ResumeContent = {
  profile: CareerProfile;
  summary: string;
  skills: string[];
  experience: string[];
  education: string;
  certifications: string[];
  projects: ResumeProject[];
};

const monthRange = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}\s*[–-]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}\b/i;
const languageSkills = new Set(["c", "c++", "python", "javascript", "java", "typescript (familiar)"]);
const aiSkills = new Set([
  "scikit-learn", "pandas", "numpy", "random forest", "histgradientboosting",
  "reinforcement learning (openenv)", "rag", "langgraph", "chromadb",
  "sentence-transformers", "llm apis (openai, gemini, grok, ollama)",
]);
const coreSkills = new Set([
  "data structures and algorithms (160+ leetcode problems)", "oop", "dbms",
  "api development", "full-stack development", "machine learning",
]);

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
    if (/[{}\\%#^]/.test(url.href)) return escapeLatex(label);
    return `\\href{\\detokenize{${url.href}}}{${escapeLatex(label)}}`;
  } catch {
    return escapeLatex(label);
  }
}

function splitSentences(text: string) {
  return text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+(?=[A-Z0-9])/).filter(Boolean);
}

function groupedSkills(skills: string[]) {
  const groups = [
    { label: "Languages", values: [] as string[] },
    { label: "AI/ML", values: [] as string[] },
    { label: "Web and Tools", values: [] as string[] },
    { label: "Core", values: [] as string[] },
  ];
  for (const skill of skills) {
    const value = skill.toLowerCase();
    const group = languageSkills.has(value) ? groups[0]
      : aiSkills.has(value) ? groups[1]
        : coreSkills.has(value) ? groups[3] : groups[2];
    group.values.push(skill);
  }
  return groups.filter((group) => group.values.length);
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
  const bodySize = compact ? "8.3" : "9";
  const lineHeight = compact ? "9.2" : "10.1";
  const margin = compact ? "0.95cm" : "1.15cm";
  const educationMatch = content.education.match(monthRange);
  const educationDate = educationMatch?.[0] ?? "";
  const educationInstitution = educationMatch?.index !== undefined
    ? content.education.slice(0, educationMatch.index).trim()
    : content.education;
  const educationDegree = educationMatch?.index !== undefined
    ? content.education.slice(educationMatch.index + educationMatch[0].length).trim()
    : "";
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
  const projectsSection = content.projects.length
    ? `\\resumeSection{Projects}\n${projects}`
    : "";

  const skillRows = groupedSkills(content.skills)
    .map((group) => `\\textbf{${escapeLatex(group.label)}:} ${escapeLatex(group.values.join(", "))}\\par`)
    .join("\n");

  return String.raw`\documentclass[10pt,a4paper]{article}
\usepackage[a4paper,margin=${margin},top=0.75cm,bottom=0.7cm]{geometry}
\usepackage{hyperref}
\hypersetup{colorlinks=true,urlcolor=blue,linkcolor=black}
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\linespread{0.96}
\pagestyle{empty}
\newcommand{\resumeSection}[1]{\par\vspace{4pt}\noindent\textbf{\MakeUppercase{#1}}\par\vspace{1pt}\hrule height 0.35pt\vspace{2pt}}
\begin{document}
\fontsize{${bodySize}pt}{${lineHeight}pt}\selectfont
\begin{center}
{\fontsize{17pt}{19pt}\selectfont\bfseries ${escapeLatex(profile.name)}}\par
\vspace{1pt}
{\fontsize{8.5pt}{10pt}\selectfont ${contact}}\par
{\fontsize{8.2pt}{9.5pt}\selectfont ${links}}
\end{center}
\vspace{-2pt}
${content.summary ? '\\resumeSection{Summary}' : ''}
${escapeLatex(content.summary)}
${content.education ? '\\resumeSection{Education}' : ''}
\noindent\textbf{${escapeLatex(educationInstitution)}}\hfill ${escapeLatex(educationDate)}\par
${escapeLatex(educationDegree)}
${content.skills.length ? '\\resumeSection{Skills}' : ''}
${skillRows}
${content.experience.length ? '\\resumeSection{Experience}' : ''}
${experience}
${projectsSection}
${content.certifications.length ? '\\resumeSection{Achievements and Certifications}' : ''}
${itemize(content.certifications)}
\end{document}
`;
}
