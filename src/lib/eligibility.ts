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

function months(entry:string){
  const duration=entry.match(/(\d+(?:\.\d+)?)\s*[- ]?(years?|yrs?|months?|mos?)\b/i);
  if(duration) return Number(duration[1]) * (/^y/i.test(duration[2]) ? 12 : 1);
  const range=entry.match(/([A-Za-z]{3,9} 20\d\d)\s*[-–—]\s*([A-Za-z]{3,9} 20\d\d)/);
  if(!range) return 0;
  const [a,b]=range.slice(1).map(value=>new Date("1 "+value+" UTC"));
  return Math.max(0,(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth()) || 0;
}

export function assessEligibility(profile:CareerProfile,job:Job,matched:string[]){
  const checks:Check[]=job.mandatory.map(requirement=>({
    kind:"requirement", requirement, status:matched.includes(requirement)?"Satisfied":"Unverified",
    detail: matched.includes(requirement) ? "Direct candidate evidence" : "No direct evidence",
  }));
  const text=job.description;
  const years=text.match(/(\d+(?:\.\d+)?)\+?\s*(years?|months?|yrs?)\s+(?:of\s+)?(?:(?:professional|relevant|full.time|work|industry|prior)\s+)*experience/i);
  if(years && !/not required|optional|preferred/i.test(text.slice(years.index!+years[0].length).split(/[.,;\n]/)[0].slice(0,22))){
    const minimum=Number(years[1])*(/^m/i.test(years[2])?1:12);
    const entries=profile.experience.filter(item=>!/\bintern(?:ship)?\b/i.test(item) || /internships? (?:count|accepted)/i.test(text));
    const longest=Math.max(0,...entries.map(months));
    const insufficient=(!entries.length && profile.experience.length>0) || (entries.length===1 && longest>0);
    checks.push({kind:"experience",requirement:years[0],status:longest>=minimum?"Satisfied":insufficient?"Not satisfied":"Unverified",
      detail:`Longest documented qualifying period is ${longest} months. Concurrent or undated roles are not summed.`});
  }
  const degreeText=text.split(/[;\n]|\.\s+/).filter(line=>!/not required|optional|preferred|no degree/i.test(line)).join(" ");
  const requested=degrees.filter(([,pattern])=>pattern.test(degreeText));
  if(requested.length){
    const entries=profile.education.split(/\n/).filter(entry=>requested.some(([,pattern])=>pattern.test(entry)));
    const acceptsStudents=/currently (?:pursuing|enrolled)|pursuing|undergraduates?|working toward/i.test(text);
    const ongoing=/pursuing|expected|present|ongoing|currently|in progress/i;
    const complete=entries.some(entry=>!ongoing.test(entry) && /graduated|completed|awarded|earned/i.test(entry));
    const studying=entries.some(entry=>ongoing.test(entry));
    const completionRequired=/complet(?:ed|ion)|graduated|earned|awarded/i.test(text);
    checks.push({kind:"degree",requirement:requested.map(([name])=>name).join(" or ")+(completionRequired?" (completed)":""),
      status:!entries.length?"Unverified":studying && !complete ? acceptsStudents?"Satisfied":"In progress":
        completionRequired && !complete?"Unverified":"Satisfied",detail:entries.join(" / ") || "Degree not confirmed"});
  }
  const graduation=text.match(/(?:class of|graduat(?:ion(?: year)?|ing|e)(?: in| by)?|batch of)[: ]+(20\d\d)/i);
  if(graduation) checks.push({kind:"requirement",requirement:graduation[0],detail:profile.graduationYear || "No graduation year",
    status:!profile.graduationYear?"Unverified":( / by /i.test(graduation[0]) ? profile.graduationYear<=graduation[1] : profile.graduationYear===graduation[1])?"Satisfied":"Not satisfied"});
  const fields=text.match(/\b(?:computer science|information technology|electrical engineering|computer engineering|mathematics|physics)\b/gi);
  if(fields && requested.length) checks.push({kind:"requirement",requirement:fields.join(" or "),status:fields.some(field=>profile.education.toLowerCase().includes(field.toLowerCase()))?"Satisfied":"Unverified",detail:"Academic discipline"});
  if(/work authori[sz]ation|authori[sz]ed to work|right to work/i.test(text)) checks.push({kind:"requirement",requirement:"Work authorization",status:"Unverified",detail:"Requires personal confirmation"});
  for(const cert of text.match(/\b(?:CISSP|PMP|CCNA|AWS Certified Solutions Architect|CKA)\b/gi) ?? []){
    checks.push({kind:"requirement",requirement:cert,status:profile.certifications.some(value=>value.toLowerCase().includes(cert.toLowerCase()))?"Satisfied":"Unverified",detail:"Certification"});
  }
  return checks;
}
