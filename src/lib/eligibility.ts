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

// A direct “A or B” chain is one requirement. Preserve the actual matched skill
// separately so a resume never acquires the other alternatives.
export function requirementGroups(text: string, skills: string[]): string[][] {
  const allowed = new Set(skills);
  const alternatives = new Map<string, string[]>();
  const hits = mentions(text);
  for (let i = 1; i < hits.length; i++) {
    const left = hits[i-1], right = hits[i];
    if (!allowed.has(left.skill) || !allowed.has(right.skill)) continue;
    if (!/^[ \t]+or[ \t]+$/i.test(text.slice(left.end, right.start))) continue;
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

const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function experienceDuration(entries: string[]) {
  const ranges: [number, number][] = [];
  let longest = 0;
  let allDated = true;
  for (const entry of entries) {
    const range = entry.match(/\b([a-z]{3,9})\s+((?:19|20)\d\d)\s*[-–—]\s*([a-z]{3,9})\s+((?:19|20)\d\d)\b/i);
    if (range) {
      const from = monthNames.indexOf(range[1].slice(0,3).toLowerCase());
      const to = monthNames.indexOf(range[3].slice(0,3).toLowerCase());
      const start = Number(range[2])*12 + from, end = Number(range[4])*12 + to;
      if (from >= 0 && to >= 0 && end > start) {
        ranges.push([start, end]);
        continue;
      }
    }
    allDated = false;
    const duration = entry.match(/\b(\d{1,3}(?:\.\d+)?)\s*[- ]?(years?|yrs?|months?|mos?)\b/i);
    if (duration) longest = Math.max(longest, Number(duration[1]) * (/^y/i.test(duration[2]) ? 12 : 1));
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
  const years=text.match(/(\d+(?:\.\d+)?)\+?\s*(years?|months?|yrs?)\s+(?:of\s+)?(?:(?:professional|relevant|full.time|work|industry|prior)\s+)*experience/i);
  if(years){
    const minimum=Number(years[1])*(/^m/i.test(years[2])?1:12);
    const entries=profile.experience.filter(item=>!/\bintern(?:ship)?\b/i.test(item) || /internships? (?:count|accepted)/i.test(text));
    const duration = experienceDuration(entries);
    const insufficient = profile.experience.some(entry=>entry.trim()) && duration.conclusive;
    checks.push({kind:"experience",requirement:years[0],status:duration.months>=minimum?"Satisfied":insufficient?"Not satisfied":"Unverified",
      detail:`Documented qualifying experience · ${duration.months} months. Overlapping dates count once. Undated durations are not added together.`});
  }
  const degreeText = clauses.filter(line=>degrees.some(([,pattern])=>pattern.test(line))).join(" ");
  const requested=degrees.filter(([,pattern])=>pattern.test(degreeText));
  if(requested.length){
    const entries=profile.education.split(/\n/).filter(entry=>requested.some(([,pattern])=>pattern.test(entry)));
    const acceptsStudents=/currently (?:pursuing|enrolled)|pursuing|undergraduates?|working toward/i.test(degreeText);
    const ongoing=/pursuing|expected|present|ongoing|currently|in progress/i;
    const complete=entries.some(entry=>!ongoing.test(entry) && /graduated|completed|awarded|earned/i.test(entry));
    const studying=entries.some(entry=>ongoing.test(entry));
    const completionRequired=/complet(?:ed|ion)|graduated|earned|awarded/i.test(degreeText);
    checks.push({kind:"degree",requirement:requested.map(([name])=>name).join(" or ")+(completionRequired?" (completed)":""),
      status:!entries.length?"Unverified":studying && !complete ? acceptsStudents?"Satisfied":"In progress":
        completionRequired && !complete?"Unverified":"Satisfied",detail:entries.join(" / ") || "Degree not confirmed"});
  }
  const graduation=text.match(/(?:class of|graduat(?:ion(?: year)?|ing|e)(?: in| by)?|batch of)[: ]+(20\d\d)/i);
  if(graduation) checks.push({kind:"requirement",requirement:graduation[0],detail:profile.graduationYear || "No graduation year",
    status:!profile.graduationYear?"Unverified":( / by /i.test(graduation[0]) ? profile.graduationYear<=graduation[1] : profile.graduationYear===graduation[1])?"Satisfied":"Not satisfied"});
  const fields=degreeText.match(/\b(?:computer science|information technology|electrical engineering|computer engineering|mathematics|physics)\b/gi);
  if(fields && requested.length) checks.push({kind:"requirement",requirement:fields.join(" or "),status:fields.some(field=>profile.education.toLowerCase().includes(field.toLowerCase()))?"Satisfied":"Unverified",detail:"Academic discipline"});
  if(/work authori[sz]ation|authori[sz]ed to work|right to work/i.test(text)) checks.push({kind:"requirement",requirement:"Work authorization",status:"Unverified",detail:"Requires personal confirmation"});
  for(const cert of text.match(/\b(?:CISSP|PMP|CCNA|AWS Certified Solutions Architect|CKA)\b/gi) ?? []){
    checks.push({kind:"requirement",requirement:cert,status:profile.certifications.some(value=>value.toLowerCase().includes(cert.toLowerCase()))?"Satisfied":"Unverified",detail:"Certification"});
  }
  return checks;
}
