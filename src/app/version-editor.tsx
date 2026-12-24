import {useEffect,useRef,useState} from "react";
import {sections,type Revision} from "@/lib/revisions";

export function VersionEditor({initial,save,close}:{initial:Revision;save:(edit:Revision)=>Promise<void>;close:()=>void}){
  const [draft,setDraft]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const dirty=JSON.stringify(initial)!==JSON.stringify(draft);
  useEffect(()=>{
    dialog.current?.showModal();
  },[]);
  useEffect(()=>{
    if(!dirty) return;
    const warn=(event:BeforeUnloadEvent)=>event.preventDefault();
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  function cancel(){
    if(!busy && (!dirty || confirm("Discard unsaved version edits?"))) close();
  }
  return <dialog className="version-editor" ref={dialog} aria-label="Edit resume version" onCancel={event=>{event.preventDefault();cancel()}}>
    <form className="page-stack" onSubmit={async event=>{
      event.preventDefault();
      setBusy(true);
      try{await save(draft);close()}catch(error){setError(error instanceof Error ? error.message : "Could not save. Check the fields and workspace revision.");setBusy(false)}
    }}>
      <h2>Edit a copy</h2>
      <label className="field">Version name<input required maxLength={300} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      <label className="field">Summary<textarea maxLength={3000} value={draft.summary} onChange={e=>setDraft({...draft,summary:e.target.value})}/></label>
      {draft.experience.map((text,i)=><label key={i} className="field">Experience {i+1}
        <textarea value={text} onChange={e=>setDraft({...draft,experience:draft.experience.map((line,j)=>i===j?e.target.value:line)})}/></label>)}
      {draft.privateTitles?.map((title,i)=>title!==null && <label key={i} className="field">Private project {i+1} · approved title
        <input required maxLength={100} value={title} onChange={e=>setDraft({...draft,privateTitles:draft.privateTitles?.map((t,j)=>i===j?e.target.value:t)})}/>
        <small>Use only verified, non-confidential information. Enable details in GitHub Intelligence before adding a description.</small>
      </label>)}
      {draft.bullets.map((lines,i)=><label key={i} className="field">Project {i+1} · one verified bullet per line
        <textarea value={lines.join("\n")} onChange={e=>setDraft({...draft,bullets:draft.bullets.map((list,j)=>i===j?e.target.value.split("\n"):list)})}/></label>)}
      <label className="field">Lead section<select value={draft.order[0]} onChange={e=>setDraft({...draft,order:[e.target.value,...draft.order.filter(name=>name!==e.target.value)]})}>
        {sections.map(name=><option key={name}>{name}</option>)}</select></label>
      <details open><summary>Compare edited text</summary>
        {[initial,draft].map((item,i)=><div key={i}><strong>{i?"New version":"Original"}</strong>
          <p>{item.order.join(" → ")}</p><p>{item.summary}</p>
          {[...item.experience,...item.bullets.flat()].map((text,index)=><p key={index}>{text}</p>)}</div>)}
      </details>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!dirty || busy}>Save new version</button>
      <button type="button" className="secondary" onClick={cancel}>Cancel</button>
    </form>
  </dialog>;
}
