import {canonicalSkill,completedText,matchesSkill,uniqueSkills,related,categoryFor} from "./skill-matcher.ts";
import type {CareerProfile,Job} from "./store";

/** Deterministic resume tailoring fallback preserving skill proficiency qualifiers. */
export function tailor(profile:CareerProfile,job:Job,selected:string[]){
  const skills=uniqueSkills(selected.map(skill=>profile.skills.find(value=>
    canonicalSkill(value)===canonicalSkill(skill) && /\(|beginner|intermediate|familiar|basic/i.test(value)) ?? skill));
  const relevance=(text:string)=>job.requirements.filter(skill=>matchesSkill(text,skill)).length;
  const focus=skills.filter(skill=>job.requirements.some(requirement=>
    requirement===canonicalSkill(skill) || related[requirement]?.includes(canonicalSkill(skill))))
    .sort((a,b)=>Number(job.mandatory.includes(canonicalSkill(b)))-Number(job.mandatory.includes(canonicalSkill(a)))).slice(0,4);
  const target=job.title==="Untitled role"?"the advertised position":job.title;
  const areas=[...new Set(focus.map(categoryFor))].filter(item=>!["Other","Programming Languages","Developer Tools"].includes(item));
  const specialization=areas.length ? " with a focus on "+areas[0].toLowerCase() : "";
  const summary=focus.length ? `Candidate for ${target}${specialization}. Relevant skills include ${new Intl.ListFormat("en").format(focus)}.` : "";
  const experience=profile.experience.map(entry=>{
    const [heading,...details]=entry.split(/(?<=[.!?])\s+|\n/);
    const relevant=details.filter(item=>completedText(item) && relevance(item)>0);
    return [heading,...(relevant.length?relevant:details.filter(completedText)).slice(0,3)].join(" ");
  });
  return {skills,summary,experience};
}

export function reviewClaims(content: Pick<import("./resume-latex").ResumeContent,"profile"|"projects"|"skills"|"summary"|"experience">){
  const warnings:string[]=[];
  const {profile,projects,summary,experience}=content;
  if(!profile.email && !profile.phone) warnings.push("Add an email address or phone number.");
  if(!summary.trim()) warnings.push("No role-specific summary could be inferred. Review the draft.");
  const lines=projects.flatMap(item=>item.bullets ?? []);
  if(new Set(lines).size<lines.length) warnings.push("Check repeated project bullets.");
  for(const item of projects){
    if(!item.bullets?.length) warnings.push("Confirm project details for "+item.name+".");
    if(!item.evidence?.length) warnings.push(item.name+" has limited implementation evidence.");
  }
  const evidence=[profile.summary,...profile.projects,...profile.experience,...profile.certifications].join("\n");
  for(const line of [summary,...experience,...lines]){
    if(completedText(line)!==line.trim() && /planned|future|roadmap|coming soon/i.test(line)) warnings.push("Review planned functionality before export.");
    for(const metric of line.match(/\d+(?:\.\d+)?\s*(?:%|users\b|ms\b)/gi) ?? []){
      if(!evidence.includes(metric)) warnings.push("Confirm the source for "+metric+".");
    }
  }
  return [...new Set(warnings)];
}
