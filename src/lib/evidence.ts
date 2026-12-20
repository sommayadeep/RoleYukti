import {completedText, competencies, mentions} from "./skill-matcher.ts";
import type {Repository} from "./store";

export type Finding = {
  skill:string;
  path:string;
  source:"dependency"|"development dependency"|"import"|"implementation"|"test"|"documentation"|"planned"|"metadata"|"language"|"declared";
};
export function direct(item:Finding){
  return ["implementation","language","declared"].includes(item.source);
}
function buildEvidence(repo:Repository){
  const findings:Finding[]=[...(repo.findings ?? [])];
  const description=completedText(repo.description);
  const bullets=repo.bullets.map(completedText).filter(Boolean);
  function collect(text:string,source:Finding["source"],path:string){
    for(const {skill} of mentions(text)) findings.push({skill,source,path});
  }
  collect(description,"metadata","description");
  collect(bullets.join("\n"),"declared","bullets");
  collect([...new Set([repo.language,...repo.languages])].join(", "),"language","languages");
  const skills=[...new Set(findings.filter(direct).map(item=>item.skill))];
  const text=[...skills,...bullets].join("\n");
  // Metadata may suggest responsibilities. Remove named technologies before inferring them.
  let responsibilities=description;
  for(const hit of mentions(description).reverse()) responsibilities=responsibilities.slice(0,hit.start)+" "+responsibilities.slice(hit.end);
  const context=[responsibilities,text].join("\n");
  return {description,bullets,skills,text,context,signals:competencies(text),contextSignals:competencies(context),
    records:findings.map(item=>({...item,repoId:repo.id,revision:repo.sha ?? repo.updatedAt,
      strength:direct(item)?"direct":"unverified", explanation:item.source+" · "+item.path}))};
}

// Objects are request-local snapshots. No user information is keyed by a public repository ID.
const cache=new WeakMap<Repository,ReturnType<typeof buildEvidence>>();
export function evidenceFor(repo:Repository){
  const cached=cache.get(repo);
  if(cached) return cached;
  const evidence=buildEvidence(repo);
  cache.set(repo,evidence);
  return evidence;
}
