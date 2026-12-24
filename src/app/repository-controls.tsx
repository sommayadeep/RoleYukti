import { LockKeyhole, GitBranch, ChevronRight } from "lucide-react";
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
  const [error,setError]=useState("");
  const [busy,setBusy] = useState(false);
  function option(key:"enabled"|"automatic"|"details"|"link",label:string){
    return <label><input type="checkbox" checked={prefs[key]} disabled={key!=="enabled" && !prefs.enabled}
      onChange={e=>set({...prefs,[key]:e.target.checked})}/> {label}</label>;
  }
  return <article className="project-row">
    <details>
      <summary>
        {repo.private ? <LockKeyhole size={17}/> : <GitBranch size={17}/>}
        <span>
          <strong>{repo.name}</strong>
          <small>{[repo.language || (repo.partial ? "Insufficient evidence" : "No language"),repo.private?"Private":"Public",
            repo.language && repo.partial ? "Incomplete" : null].filter(Boolean).join(" · ")}</small>
        </span>
        <ChevronRight size={17} aria-label="Resume settings"/>
      </summary>
      <p>{repo.partial?"Incomplete":"Indexed"} · Resume inclusion {repo.sharing?.enabled ?? !repo.private ? "allowed":"off"}</p>
      <a href={repo.url} target="_blank" rel="noopener noreferrer">View {repo.owner}/{repo.name} on GitHub ↗</a>
      {repo.partial && <p>{repo.indexError || "Retry to diagnose this record."} <button className="secondary" onClick={retry}>Retry</button></p>}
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
        {error && <p className="gh-error" role="alert">{error}</p>}
        <button className="secondary" disabled={busy} onClick={async()=>{
          setBusy(true);
          setError("");
          try {await save(prefs);}
          catch (e) {setError(e instanceof Error?e.message:"Could not save preferences.");}
          finally {setBusy(false);}
        }}>Save preferences</button>
      </div>
    </details>
  </article>;
}
