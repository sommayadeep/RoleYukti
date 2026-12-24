export const sections=["Summary","Education","Skills","Experience","Projects","Achievements and Certifications"];
export type Revision = {privateTitles?:(string|null)[];id:string;title:string;summary:string;experience:string[];bullets:string[][];order:string[]};
export type Archive = {id:string;archived:boolean};
function validId(id:unknown){return typeof id==="string" && /^[\w-]{1,128}$/.test(id)}
export function isArchive(value:unknown):value is Archive{
  return !!value && typeof value==="object" && "id" in value && validId(value.id) &&
    "archived" in value && typeof value.archived==="boolean";
}
function lines(value:unknown){
  return Array.isArray(value) && value.length<=40 && value.every(line=>typeof line==="string" && line.length<=4000);
}
export function isRevision(value:unknown):value is Revision|Archive{
  if(isArchive(value)) return true;
  const item=value as Revision;
  return !!item && validId(item.id) && typeof item.title==="string" && !!item.title.trim() && item.title.length<=300 &&
    typeof item.summary==="string" && item.summary.length<=3000 && lines(item.experience) &&
    (item.privateTitles===undefined || (Array.isArray(item.privateTitles) && item.privateTitles.length<=4 &&
      item.privateTitles.every(title=>title===null || (typeof title==="string" && title.length<=100)))) &&
    Array.isArray(item.bullets) && item.bullets.length<=4 && item.bullets.every(lines) &&
    Array.isArray(item.order) && item.order.length===sections.length && sections.every(name=>item.order.includes(name));
}

export type Merge = {id:string;mergeInto:string};
export function isJobChange(value:unknown):value is Archive|Merge{
  return isArchive(value) || (!!value && typeof value==="object" && "id" in value && validId(value.id)
    && "mergeInto" in value && validId(value.mergeInto) && value.id!==value.mergeInto);
}
