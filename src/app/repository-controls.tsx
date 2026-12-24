import { LockKeyhole, GitBranch } from "lucide-react";
import { useState } from "react";
import type { Repository } from "@/lib/store";
import type { Sharing } from "@/lib/project-privacy";

export function RepositoryControls({repo,save,retry}:{
  repo:Repository;
  save:(prefs:Sharing)=>Promise<void>;
  retry:()=>Promise<void>;
}) {
  const [prefs,set] = useState<Sharing>(repo.sharing ?? {
    enabled:!repo.private, automatic:!repo.private, details:!repo.private,
    link:!repo.private,title:"",description:""
  });
  const [busy,setBusy] = useState(false);
  function option(key:"enabled"|"automatic"|"details"|"link",label:string){
    return <label><input type="checkbox" checked={prefs[key]} disabled={key!=="enabled" && !prefs.enabled}
      onChange={e=>set({...prefs,[key]:e.target.checked})}/> {label}</label>;
  }
  return <article style={{paddingBlock:12,borderBottom:"1px solid #dde4eb"}}>
    <div className="compact-row">
      {repo.private ? <LockKeyhole size={16}/> : <GitBranch size={16}/>}
      <a href={repo.url} target="_blank" rel="noopener noreferrer"><strong>{repo.owner}/{repo.name}</strong></a>
      <small>{repo.private?"Private":"Public"} · {repo.language} · {repo.partial?"Incomplete":"Indexed"}</small>
    </div>
    {repo.partial && <p>{repo.indexError || "Retry to diagnose this record."} <button className="secondary" onClick={retry}>Retry</button></p>}
    <details>
      <summary>Resume settings · {repo.sharing?.enabled ?? !repo.private ? "Allowed":"Excluded"}</summary>
      <div style={{display:"grid",gap:12,paddingBlock:12}}>
        {option("enabled","Allow inclusion in resumes")}
        {repo.private && <>
          {option("automatic","Select automatically when relevant to a job")}
          {option("details","Include project description and verified technical skills")}
          {option("link","Show GitHub repository link")}
          {prefs.link && <small>The URL reveals the owner and repository name. Recruiters may lack permission to open it.</small>}
          <label className="field">Resume title
            <input maxLength={100} placeholder="Private project" value={prefs.title} onChange={e=>set({...prefs,title:e.target.value})}/>
          </label>
          <label className="field">Approved description
            <textarea disabled={!prefs.details} maxLength={500} placeholder="Leave blank to use verified implementation evidence only" value={prefs.description} onChange={e=>set({...prefs,description:e.target.value})}/>
          </label>
          <small>Exclude confidential details, client names, code and credentials. Only enter verified facts. Save and regenerate before export.</small>
        </>}
        <button className="secondary" disabled={busy} onClick={async()=>{
          setBusy(true);
          try {await save(prefs);} finally {setBusy(false);}
        }}>Save preferences</button>
      </div>
    </details>
  </article>;
}
