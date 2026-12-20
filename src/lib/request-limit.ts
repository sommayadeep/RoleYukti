import type {SupabaseClient} from "@supabase/supabase-js";

export const limits={github:3,upload:5,export:15};
const counters=new Map<string,{minute:number;count:number}>();
export function allowLocal(key:string,action:keyof typeof limits,now=Date.now()){
  const minute=Math.floor(now/60000);
  const id=key+"/"+action;
  if(counters.size>=4096) for(const [name,entry] of counters) {
    if(entry.minute!==minute) counters.delete(name);
  }
  if(!counters.has(id) && counters.size>=4096) return false;
  const old=counters.get(id);
  const count=old?.minute===minute?old.count+1:1;
  counters.set(id,{minute,count});
  return count<=limits[action];
}
export async function requestStatus(db:SupabaseClient,userId:string,action:keyof typeof limits){
  if(process.env.ROLEYUKTI_DB_LIMITS!=="true") return allowLocal(userId,action)?200:429;
  const {data,error}=await db.rpc("take_roleyukti_request",{action});
  if(error) return 503;
  return data===true?200:429;
}
