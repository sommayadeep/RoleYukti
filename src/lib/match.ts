import { assessEligibility, requirementGroups } from "./eligibility.ts";
import { evidenceFor } from "./evidence.ts";
import { eligible, projectTitle } from "./project-privacy.ts";
import { selectResumeProjects } from "./project-selection.ts";
import type { CareerProfile, Job, Match, Repository } from "./store";
import { related, mentions, matchesSkill, competencies, completedText } from "./skill-matcher.ts";

export const weights={technical:0.30,projects:0.30,competencies:0.15,experience:0.10,preferred:0.05,education:0.05,domain:0.05};

function scoreCoverage<T>(requirements: T[], evidence: (requirement: T) => boolean) {
  return requirements.length
    ? Math.round((requirements.filter(evidence).length / requirements.length) * 100)
    : null;
}

export function recognizedSkills(text:string){
  return [...new Set(mentions(text).map(hit=>hit.skill))];
}
function classify(text:string){
  if (/\b(not (?:strictly )?(?:required|mandatory|essential|necessary|needed)|no need (?:for|to)|no (?:prior )?(?:experience|knowledge|exposure)|optional|not needed|need not)\b/i.test(text)) return "optional";
  if (/\b(preferred|nice[- ]to[- ]have|bonus|desirable|preferably|added advantage|a plus)\b/i.test(text)) return "preferred";
  if (/\b(required|must|mandatory|minimum|essential|proficiency|expertise|strong knowledge)\b/i.test(text)) return "mandatory";
  return "";
}

export function extractRequirements(text:string){
  const levels=new Map<string,string>();
  let heading="";
  for(const raw of text.split(/\n|;|\.(?=\s|$)/)){
    const line=raw.replace(/^[-*•#\s]+/,"").trim();
    if(!line) continue;
    const hits=mentions(line);
    if(!hits.length && /^(?:minimum|preferred|required|mandatory|essential|nice[- ]to[- ]have|bonus|added advantage|responsibilities|qualifications|requirements|optional|about|benefits|skills)\b[^.]{0,45}$/i.test(line)){
      heading=classify(line);
      continue;
    }
    const common=hits.length>1 && !hits.slice(0,-1).some((a,j)=>classify(line.slice(a.end,hits[j+1].start))) ? classify(line) : "";
    const labels = hits.map((hit,i)=>{
      const prefix=line.slice(hits[i-1]?.end ?? 0,hit.start).split(/,|\b(?:and|or|but|while)\b/i).at(-1)!;
      const suffix=line.slice(hit.end,hits[i+1]?.start).split(/,|\b(?:and|or|but|while)\b/i)[0];
      return classify(prefix+" "+suffix);
    });
    // A trailing qualifier applies to adjacent coordinated skills in this clause.
    for(let i=hits.length-2;i>=0;i--){
      if(!labels[i] && /^\s+(and|(?:and\s*\/\s*)?or)\s+$/i.test(line.slice(hits[i].end,hits[i+1].start))) labels[i]=labels[i+1];
    }
    for(const [i,hit] of hits.entries()){
      const level=labels[i] || common || heading;
      const prior=levels.get(hit.skill);
      if(!prior || level==="mandatory" || (level==="preferred" && prior==="optional")) levels.set(hit.skill,level);
    }
  }
  const all=[...levels.keys()];
  const by=(level:string)=>all.filter(skill=>levels.get(skill)===level);
  return {requirements:all.filter(skill=>levels.get(skill)!=="optional"),mandatory:by("mandatory"),preferred:by("preferred"),optional:by("optional")};
}

export function reanalyseJob(job: Job): Job {
  return { ...job, ...extractRequirements(job.description) };
}

export function calculateMatch(profile: CareerProfile, repositories: Repository[], job: Job): Match {
  repositories = repositories.filter(repo => eligible(repo));
  const requirements = job.requirements;
  const role = job.title + " " + job.description;
  const excluded=new Set([...requirements,...(job.optional ?? [])]);
  const parts:string[]=[];
  let offset=0;
  for(const hit of mentions(role)){
    if(!excluded.has(hit.skill)) continue;
    parts.push(role.slice(offset,hit.start));
    offset=hit.end;
  }
  const duties=[...parts,role.slice(offset)].join(" ");
  const inferred = competencies(duties);
  const required = requirements.filter(skill => !job.preferred.includes(skill));
  const profileEvidence = [
    ...profile.skills,
    completedText(profile.summary),
    ...profile.projects.map(completedText),
    ...profile.certifications,
  ].filter(Boolean).join(" ");
  const experienceEvidence = profile.experience.map(completedText).filter(Boolean).join("\n");
  const evidence = repositories.map(evidenceFor);
  const repositoryEvidenceByRepo = evidence.map(item=>item.text);

  const directSkills=new Set(evidence.flatMap(item=>item.skills));
  const matched = requirements.filter((requirement) =>
    matchesSkill(profileEvidence, requirement) ||
    matchesSkill(experienceEvidence, requirement) ||
    directSkills.has(requirement)
  );
  const requiredGroups = requirementGroups(job.description,required);
  const preferredGroups = requirementGroups(job.description,job.preferred);
  const supported = (group:string[]) => group.some(skill=>matched.includes(skill));
  const missing = [...requiredGroups,...preferredGroups].filter(group=>!supported(group)).map(group=>group.join(" or "));
  const sources = [profileEvidence, experienceEvidence, ...repositoryEvidenceByRepo];
  const available = sources.some(source => source.trim()) || repositories.some(repo=>repo.description.trim());
  const projectTexts = evidence.map(item=>item.context);
  const projectSignals = evidence.map(item=>item.signals);
  const contextualSignals = evidence.map(item=>item.contextSignals);
  const signals = new Set([...competencies(profileEvidence + " " + experienceEvidence), ...contextualSignals.flat()]);
  const transferable = inferred.filter(item => signals.has(item));
  const technicalScore = scoreCoverage(requiredGroups,supported);
  const eligibility = assessEligibility(profile,job,matched);
  const experience = eligibility.find(item=>item.kind==="experience");
  const education = eligibility.find(item=>item.kind==="degree");
  const experienceScore = experience ? Number(experience.status==="Satisfied")*100 : null;
  const educationScore = education ? Number(education.status==="Satisfied")*100 : null;
  // Technical coverage already includes repository skills. Score separate project responsibilities.
  const projectScore = projectSignals.length && inferred.length
    ? Math.round(100*inferred.reduce((sum,item)=>sum+(projectSignals.some(list=>list.includes(item)) ? 1 :
        contextualSignals.some(list=>list.includes(item)) ? 0.25 : 0),0)/inferred.length) : null;
  const independent = competencies(profileEvidence+" "+experienceEvidence);
  const competencyScore = projectScore===null || independent.length
    ? scoreCoverage(inferred,item=>independent.includes(item)) : null;
  const domains = [/\b(mobility|transportation|fleet|car rental|flight tracking)\b/i, /\b(fintech|trading|finance)\b/i,
    /\b(healthcare|medical)\b/i, /\b(web3|blockchain|solidity)\b/i];
  const domainScores = domains.filter(pattern => pattern.test(duties));
  const reasons = requirements.map(skill => {
    const index = sources.findIndex(source => matchesSkill(source, skill));
    const claim=evidence.find(item=>item.records.some(record=>record.skill===skill))?.records.find(record=>record.skill===skill);
    if(index<0 && claim) return skill+" unverified — "+claim.explanation;
    if(index<0){
      const linked=related[skill]?.filter(name=>sources.some(source=>matchesSkill(source,name))) ?? [];
      return linked.length ? skill+" unverified. Related evidence · "+linked.join(", ") : skill+" — no direct evidence";
    }
    const source = index === 0 ? "profile" : index === 1 ? "experience" : projectTitle(repositories[index - 2]);
    const path=index>=2 ? evidence[index-2].records.find(record=>record.skill===skill && record.strength==="direct")?.explanation : "";
    return skill + " — " + source + (path ? " · "+path : "") + (sources[index].toLowerCase().includes(skill.toLowerCase()) ? "" : " (alias)");
  });
  const explanations: Record<string,string>={
    "Technical skills": requiredGroups.filter(supported).length+" of "+requiredGroups.length+" non-preferred skills supported.",
    "Relevant projects": "Direct competency evidence receives full credit. Description-only signals receive one quarter. "+repositories.filter((_,i)=>contextualSignals[i].some(item=>inferred.includes(item))).map(projectTitle).join(", "),
    Competencies: "Profile and experience signals · "+inferred.filter(item=>independent.includes(item)).join(", "),
    Experience: experience?.detail ?? "No minimum duration specified.",
    Education: education?.detail ?? "No degree level specified.",
    "Preferred skills": preferredGroups.filter(supported).length+" of "+preferredGroups.length+" preferred skills supported.",
    Domain: "Domain groups recognized · "+domainScores.length,
  };
  const categoryScores = [
    { label: "Technical skills", score: technicalScore, weight: weights.technical },
    { label: "Relevant projects", score: projectScore, weight: weights.projects },
    { label: "Competencies", score: available ? competencyScore : null, weight: weights.competencies },
    { label: "Experience", score: experienceScore, weight: weights.experience },
    { label: "Preferred skills", score: scoreCoverage(preferredGroups,supported), weight: weights.preferred },
    { label: "Education", score: educationScore, weight: weights.education },
    { label: "Domain", score: domainScores.length && (available || projectScore !== null)
      ? Math.round(100 * domainScores.filter(pattern => pattern.test([...sources, ...projectTexts].join(" "))).length / domainScores.length) : null, weight: weights.domain },
  ];
  const assessedCategories = categoryScores.filter(
    (category): category is typeof category & { score: number } => category.score !== null
  );
  const assessedWeight = assessedCategories.reduce((total, category) => total + category.weight, 0);
  const score = assessedWeight
    ? Math.round(assessedCategories.reduce(
      (total, category) => total + category.score * category.weight,
      0
    ) / assessedWeight)
    : null;

  const selected = selectResumeProjects(repositories, job);
  const relevantProjects = selected.map((project) => project.name);
  const eligibilityFlags = eligibility.filter(item=>item.status!=="Satisfied")
    .map(item=>item.requirement+" — "+item.status+" · "+item.detail);

  return {
    eligibility,
    engine: "3.2",
    confidence: !available || requirements.length < 3 || !matched.length ? "Low" : "Moderate",
    confidenceReason: !available ? "Candidate evidence is incomplete." : requirements.length<3 ? "Few explicit technical requirements." : !matched.length ? "No direct skill matches." : "Direct evidence is available. Review eligibility separately.",
    inferred, transferable, reasons,
    jobId: job.id,
    score,
    categoryScores: categoryScores.map(({ label, score: categoryScore, weight }) => ({
      label: label + (categoryScore === null ? "" : " · " + Math.round(weight * 100 / assessedWeight) + "% weight"),
      score: categoryScore,
      explanation: explanations[label],
    })),
    matched,
    missing,
    relevantProjectIds: selected.map(p=>p.repositoryId),
    relevantProjects,
    eligibilityFlags,
  };
}
