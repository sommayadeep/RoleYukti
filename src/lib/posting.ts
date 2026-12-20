import type { Job } from "./store";

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
}

function postingUrl(value: string) {
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|gclid$|fbclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.host + url.pathname.replace(/\/$/, "") + url.search + url.hash;
  } catch { return ""; }
}

export function samePosting(a: Job, b: Job) {
  if (normalize(a.title) !== normalize(b.title) || normalize(a.company) !== normalize(b.company)) return false;
  const left = postingUrl(a.applyUrl);
  const right = postingUrl(b.applyUrl);
  if (left && right && left !== right) return false;
  return normalize(a.location) === normalize(b.location) && normalize(a.workType) === normalize(b.workType)
    && normalize(a.description) === normalize(b.description);
}

// Preserve historical IDs so applications and exported versions remain reachable.
export function groupPostings<T extends Pick<Job, "title" | "company" | "description" | "location" | "workType" | "applyUrl">>(jobs: T[]) {
  const buckets = new Map<string, T[][]>();
  const groups: T[][] = [];
  for (const job of jobs) {
    const key = JSON.stringify([job.company,job.title,job.location,job.workType,job.description].map(normalize));
    const bucket = buckets.get(key) ?? [];
    const link = postingUrl(job.applyUrl);
    let group = bucket.find(items => items.every(item => !link || !postingUrl(item.applyUrl) || postingUrl(item.applyUrl) === link));
    if (!group) {
      group = [];
      bucket.push(group);
      groups.push(group);
      buckets.set(key, bucket);
    }
    group.push(job);
  }
  return groups;
}

// Both source records stay in the workspace. Links can be reversed using the saved IDs.
export function mergePosting(data:import("./store").Data,source:Job,target:Job){
  if(source.id===target.id || source.mergedInto || target.mergedInto || target.archived ||
    data.jobs.some(job=>job.mergedInto===source.id) || !samePosting(source,target)) return false;
  const links=[...data.applications,...data.resumeVersions];
  source.mergedInto=target.id;
  source.archived=true;
  for(const record of links){
    if(record.jobId!==source.id) continue;
    record.originalJobId=source.id;
    record.jobId=target.id;
  }
  return true;
}

export function restorePosting(data:import("./store").Data,source:Job){
  if(source.mergedInto){
    for(const record of [...data.applications,...data.resumeVersions]){
      if(record.originalJobId!==source.id) continue;
      record.jobId=source.id;
      delete record.originalJobId;
    }
    delete source.mergedInto;
  }
  source.archived=false;
}
