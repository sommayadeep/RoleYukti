import { mentions } from "./skill-matcher.ts";
import type { CareerProfile, Job } from "./store";

export type Check = {
  kind: "degree" | "experience" | "requirement";
  requirement: string;
  status: "Satisfied" | "Not satisfied" | "In progress" | "Unverified" | "Not applicable";
  detail: string;
};
const degrees = [
  ["Bachelor", /\b(?:bachelor(?:'s|s)?|b\.?\s?(?:tech|sc|s|a)\.?|b\.e\.?|undergraduates?)\b/i],
  ["Master", /\b(?:master(?:'s|s)?|m\.?\s?(?:tech|sc|s|ba)\.?)\b/i],
  ["Doctorate", /\b(?:ph\.?d|doctorate|doctoral degree)\b/i],
] as const;

// A direct “or” or “and/or” chain is one requirement. Preserve the actual matched skill
// separately so a resume never acquires the other alternatives.
export function requirementGroups(text: string, skills: string[]): string[][] {
  const allowed = new Set(skills);
  const alternatives = new Map<string, string[]>();
  const hits = mentions(text);
  for (let i = 1; i < hits.length; i++) {
    const left = hits[i-1], right = hits[i];
    if (!allowed.has(left.skill) || !allowed.has(right.skill)) continue;
    if (!/^[ \t]+(?:and[ \t]*\/[ \t]*)?or[ \t]+$/i.test(text.slice(left.end, right.start))) continue;
    if (alternatives.has(right.skill)) continue;
    const group = alternatives.get(left.skill) ?? [left.skill];
    group.push(right.skill);
    alternatives.set(left.skill, group);
    alternatives.set(right.skill, group);
  }
  return [...new Set(skills.map(skill => alternatives.get(skill) ?? [skill]))];
}

function eligibilityClauses(description: string) {
  let optionalSection = false;
  const clauses: string[] = [];
  for (const raw of description.split(/\n|;|\.(?=\s|$)/)) {
    const line = raw.replace(/^[\s*•#-]+/, "").trim();
    if (/^(preferred|optional|nice[- ]to[- ]have|added advantage|bonus)( qualifications| skills| requirements)?:?$/i.test(line)) {
      optionalSection = true;
      continue;
    }
    if (/^(required|minimum|essential|mandatory|qualifications|requirements|responsibilities)( qualifications| skills| requirements)?:?$/i.test(line)) {
      optionalSection = false;
      continue;
    }
    for (const part of line.split(/,\s+|\b(?:but|while)\b/i)) {
      if (/\b(not (?:required|mandatory|necessary|essential|needed)|no degree|no prior experience|optional|preferred|nice to have|bonus|added advantage)\b/i.test(part)) continue;
      if (!optionalSection || /\b(must|required|mandatory|minimum)\b/i.test(part)) clauses.push(part.trim());
    }
  }
  return clauses.filter(Boolean);
}

const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const quantity = String.raw`\d+(?:\.\d+)?|(?:${tens.join("|")})(?:[ -](?:${units.slice(1,10).join("|")}))?|${units.join("|")}`;
const durationPattern = String.raw`\b(${quantity})\+?[ -]*(years?|yrs?|months?|mos?)\b`;
const minimumPattern = new RegExp(durationPattern + String.raw`\s+(?:of\s+)?(?:(?:professional|relevant|full[- ]time|work|industry|prior)\s+)*experience\b`, "i");
const statedDuration = new RegExp(durationPattern, "i");

function asMonths(match: RegExpMatchArray) {
  const [first, second] = match[1].toLowerCase().split(/[ -]/);
  const amount = /^\d/.test(first) ? Number(first) : units.includes(first)
    ? units.indexOf(first)
    : (tens.indexOf(first) + 2) * 10 + (second ? units.indexOf(second) : 0);
  return amount * (/^y/i.test(match[2]) ? 12 : 1);
}

function graduationCheck(text: string, year: string): Check | undefined {
  const match = text.match(/\b(?:class of|batch of|graduat(?:ion(?: year)?|ing|e))\s*:?\s*(?:(in|by|between|from)\s+)?(20\d{2})\b((?:[ \t]*(?:or|and|to|through|[-–—/])[ \t]*20\d{2}\b)*)/i);
  if (!match) return;
  const years = [Number(match[2]), ...(match[3].match(/20\d{2}/g) ?? []).map(Number)];
  const candidate = Number(year);
  const range = years.length === 2 && (/^(between|from)$/i.test(match[1]) || /to|through|[-–—]/i.test(match[3]));
  const eligible = /^by$/i.test(match[1]) ? candidate <= years[0]
    : range ? candidate >= years[0] && candidate <= years[1] : years.includes(candidate);
  return {
    kind: "requirement", requirement: match[0], detail: year || "No graduation year",
    status: !/^\d{4}$/.test(year) ? "Unverified" : eligible ? "Satisfied" : "Not satisfied",
  };
}

function activeDegree(entry: string, year: number) {
  if (/pursuing|expected|present|ongoing|currently|in progress/i.test(entry)) return true;
  const range = entry.match(/\b((?:19|20)\d{2})\s*(?:[-–—]|to)\s*((?:19|20)\d{2})\b/i);
  return Boolean(range && Number(range[1]) <= year && year < Number(range[2]));
}

const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function experienceDuration(entries: string[], currentMonth: number) {
  const ranges: [number, number][] = [];
  let longest = 0;
  let allDated = true;
  for (const entry of entries) {
    const range = entry.match(/\b([a-z]{3,9})\s+((?:19|20)\d\d)\s*(?:[-–—]|to)\s*(?:([a-z]{3,9})\s+((?:19|20)\d\d)|present|current|now|ongoing)\b/i);
    if (range) {
      const from = monthNames.indexOf(range[1].slice(0,3).toLowerCase());
      const start = Number(range[2])*12 + from;
      const to = range[3] ? monthNames.indexOf(range[3].slice(0,3).toLowerCase()) : 0;
      const end = range[4] ? Math.min(currentMonth, Number(range[4])*12 + to) : currentMonth;
      if (from >= 0 && to >= 0 && end >= start) {
        ranges.push([start, end]);
        continue;
      }
    }
    allDated = false;
    const duration = entry.match(statedDuration);
    if (duration) longest = Math.max(longest, asMonths(duration));
  }
  let covered = 0, lastEnd = 0;
  for (const [start,end] of ranges.sort((a,b)=>a[0]-b[0])) {
    covered += Math.max(0, end - Math.max(start,lastEnd));
    lastEnd = Math.max(lastEnd,end);
  }
  return { months: Math.max(covered,longest), conclusive: allDated || (entries.length===1 && longest>0) };
}

export function assessEligibility(profile:CareerProfile,job:Job,matched:string[]){
  const checks:Check[]=requirementGroups(job.description,job.mandatory).map(group=>{
    const supported = group.find(skill=>matched.includes(skill));
    return {
      kind:"requirement", requirement:group.join(" or "), status:supported?"Satisfied":"Unverified",
      detail:supported ? "Direct candidate evidence · "+supported : "No direct evidence",
    };
  });
  const clauses = eligibilityClauses(job.description);
  const text = clauses.join("\n");
  const now = new Date();
  const year = now.getUTCFullYear();
  const years = text.match(minimumPattern);
  if(years){
    const minimum = asMonths(years);
    const entries=profile.experience.filter(item=>!/\bintern(?:ship)?\b/i.test(item) || /internships? (?:count|accepted)/i.test(text));
    const duration = experienceDuration(entries, year * 12 + now.getUTCMonth());
    const insufficient = profile.experience.some(entry=>entry.trim()) && duration.conclusive;
    checks.push({kind:"experience",requirement:years[0],status:duration.months>=minimum?"Satisfied":insufficient?"Not satisfied":"Unverified",
      detail:`Documented qualifying experience · ${duration.months} months (minimum ${minimum} months). Overlapping dates count once. Undated durations are not added together.`});
  }
  const degreeText = clauses.filter(line=>degrees.some(([,pattern])=>pattern.test(line))).join(" ");
  const requested=degrees.filter(([,pattern])=>pattern.test(degreeText));
  if(requested.length){
    const entries=profile.education.split(/\n/).filter(entry=>requested.some(([,pattern])=>pattern.test(entry)));
    const acceptsStudents=/currently (?:pursuing|enrolled)|pursuing|undergraduates?|working toward/i.test(degreeText);
    const complete=entries.some(entry=>!activeDegree(entry, year) && /graduated|completed|awarded|earned/i.test(entry));
    const studying=entries.some(entry=>activeDegree(entry, year));
    const completionRequired=/complet(?:ed|ion)|graduated|earned|awarded/i.test(degreeText);
    checks.push({kind:"degree",requirement:requested.map(([name])=>name).join(" or ")+(completionRequired?" (completed)":""),
      status:!entries.length?"Unverified":studying && !complete ? acceptsStudents?"Satisfied":"In progress":
        completionRequired && !complete?"Unverified":"Satisfied",detail:entries.join(" / ") || "Degree not confirmed"});
  }
  const graduation = graduationCheck(text, profile.graduationYear);
  if (graduation) checks.push(graduation);
  const fields=degreeText.match(/\b(?:computer science|information technology|electrical engineering|computer engineering|mathematics|physics)\b/gi);
  if(fields && requested.length) checks.push({kind:"requirement",requirement:fields.join(" or "),status:fields.some(field=>profile.education.toLowerCase().includes(field.toLowerCase()))?"Satisfied":"Unverified",detail:"Academic discipline"});
  if(/work authori[sz]ation|authori[sz]ed to work|right to work/i.test(text)) checks.push({kind:"requirement",requirement:"Work authorization",status:"Unverified",detail:"Requires personal confirmation"});
  for(const cert of text.match(/\b(?:CISSP|PMP|CCNA|AWS Certified Solutions Architect|CKA)\b/gi) ?? []){
    checks.push({kind:"requirement",requirement:cert,status:profile.certifications.some(value=>value.toLowerCase().includes(cert.toLowerCase()))?"Satisfied":"Unverified",detail:"Certification"});
  }
  return checks;
}
