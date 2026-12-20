import { uniqueSkills } from "./skill-matcher.ts";
import type { CareerProfile } from "./store";

type ParsedResume = Partial<CareerProfile>;

const sectionNames: Record<string, string> = {
  "professional experience":"experience",
  "employment history":"experience",
  "work history":"experience",
  "education and qualifications":"education",
  "academic background":"education",
  "selected projects":"projects",
  "technical expertise":"skills",
  "licenses and certifications":"certifications",
  summary: "summary",
  profile: "summary",
  "professional summary": "summary",
  objective: "summary",
  education: "education",
  skills: "skills",
  "technical skills": "skills",
  experience: "experience",
  "work experience": "experience",
  internships: "experience",
  projects: "projects",
  "academic projects": "projects",
  certifications: "certifications",
  achievements: "certifications",
  "achievements and certifications": "certifications",
};

function cleanLines(text: string) {
  return text
    .replace(/\u00a0/g, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !/^--\s*\d+\s+of\s+\d+\s*--$/i.test(line));
}

function getSections(lines: string[]) {
  const sections: Record<string, string[]> = {};
  let current = "";
  for (const line of lines) {
    const heading = line.replace(/[:\s]+$/, "").toLowerCase();
    const section = Object.hasOwn(sectionNames,heading) ? sectionNames[heading] : undefined;
    if (section) {
      current = section;
      sections[current] ??= [];
    } else if (current) {
      sections[current].push(line);
    }
  }
  return sections;
}

function splitCommaList(value: string) {
  const values: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth++;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      if (current.trim()) values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) values.push(current.trim());
  return values;
}

function parseSkills(lines: string[]) {
  const categories: string[] = [];
  let current = "";
  for (const line of lines) {
    const separator = line.indexOf(":");
    if (separator > 0 && separator < 40) {
      current = line.slice(separator + 1).trim();
      categories.push(current);
    } else if (current) {
      categories[categories.length - 1] += ` ${line}`;
    } else {
      categories.push(line);
    }
  }
  return Array.from(new Set(categories.flatMap(splitCommaList).map((skill) => skill.trim()).filter(Boolean)));
}

function parseEntries(lines: string[]) {
  const entries: string[] = [];
  for (const line of lines) {
    const isBullet = /^[•●▪◦*-]\s*/.test(line);
    const content = line.replace(/^[•●▪◦*-]\s*/, "").trim();
    if (isBullet && entries.length) {
      entries[entries.length - 1] += ` ${content}`;
    } else if (!isBullet && entries.length && !/(\b20\d{2}\b|present|current)/i.test(line) && !/^[A-Z][^.!?]{1,60}$/.test(line)) {
      entries[entries.length - 1] += ` ${content}`;
    } else {
      entries.push(content);
    }
  }
  return entries.filter(Boolean);
}

export function parseResumeText(text: string): ParsedResume {
  const lines = cleanLines(text);
  const sections = getSections(lines);
  const firstLine = lines.find((line) => !Object.hasOwn(sectionNames,line.replace(/:$/, "").toLowerCase())) ?? "";
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  const phone = lines.slice(0,6).join("\n").match(/(?:\+\d{1,3}[-. ]?)?(?:\(\d{2,4}\)|\d{2,5})[-. ]?\d{3,5}[-. ]?\d{4}\b/)?.[0]?.trim() ?? "";
  const contactLine = lines.find(line=>(phone && line.includes(phone)) || (email && line.includes(email))) ?? "";
  const location = contactLine.split("|").map(part=>part.trim()).find(part=>
    part!==firstLine.split("|")[0].trim() && /^[\p{L} .'-]+,\s*[\p{L} .'-]+$/u.test(part)) ??
    lines.find(line=>/^location\s*:/i.test(line))?.replace(/^location\s*:\s*/i,"");
  const summary = (sections.summary ?? []).join(" ").trim();
  const education = (sections.education ?? []).join("\n").trim();
  const cgpa = education.match(/\bCGPA\s*:\s*([\d.]+\s*(?:\/\s*[\d.]+)?)/i)?.[1]?.trim() ?? "";
  const educationYears = education.match(/\b20\d{2}\b/g) ?? [];
  const graduationYear = educationYears.sort().at(-1) ?? "";
  const linksText = lines.join(" ");
  const portfolio=lines.slice(0,6).join(" ").match(/(?:https?:\/\/|www\.|portfolio\s*:\s*)(?!(?:www\.)?(?:github|linkedin)\.com\b)[\w.-]+\.[a-z]{2,}(?:\/[^\s|]*)?/i)?.[0]?.replace(/^portfolio\s*:\s*/i,"") ?? "";

  const parsed: ParsedResume = {};
  if (/^[\p{L} .'’-]{2,90}$/u.test(firstLine) && firstLine===lines[0]) parsed.name = firstLine;
  if (email) parsed.email = email;
  if (phone) parsed.phone = phone;
  if (location) parsed.location = location;
  if (summary) parsed.summary = summary;
  if (education) parsed.education = education;
  if (cgpa) parsed.cgpa = cgpa;
  if (graduationYear) parsed.graduationYear = graduationYear;
  if (sections.skills?.length) parsed.skills = uniqueSkills(parseSkills(sections.skills));
  if (sections.experience?.length) parsed.experience = parseEntries(sections.experience);
  if (sections.projects?.length) parsed.projects = parseEntries(sections.projects);
  if (sections.certifications?.length) parsed.certifications = sections.certifications.map(line=>line.replace(/^[•●▪◦*-]\s*/,"")).filter(Boolean);
  const github = linksText.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[\w./-]+/i)?.[0] ?? "";
  const linkedin = linksText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/[\w./-]+/i)?.[0] ?? "";
  if (github || linkedin || portfolio) {
    const links = {
      github: github ? `https://${github.replace(/^https?:\/\//i, "").replace(/^www\./i, "")}` : "",
      linkedin: linkedin ? `https://${linkedin.replace(/^https?:\/\//i, "").replace(/^www\./i, "")}` : "",
      portfolio: portfolio ? `https://${portfolio.replace(/^https?:\/\//i, "").replace(/^www\./i, "")}` : "",
    };
    parsed.links=Object.fromEntries(Object.entries(links).filter(([,value])=>value)) as CareerProfile["links"];
  }
  return parsed;
}
