import {PanelsTopLeft} from 'lucide-react'
import {device} from './platform'
import {reviewNotes} from './claims'
import {modelLabel} from './local-models'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,CheckCheck,CircleAlert,CircleCheck,Clock3,Copy,Download,History,MessagesSquare,LoaderCircle,PenLine,RotateCcw,Square,Trash2} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {api,providerName,View,Project,DraftChange,clock,stamp,short,err,status,brandFields} from './studio-types'
import {RequestProgress,RequestTimes} from './request-progress'
import './versions.css'

function Duration({start,end}:{start?:number,end?:number}){
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    if(end||!start)return
    const id=setInterval(()=>tick(Date.now()),500)
    return ()=>clearInterval(id)
  },[start,end])
  if(!start)return null
  const sec=Math.max(0,Math.round(((end||now)-start)/1000))
  return <span className="duration">{Math.floor(sec/60)}m {sec%60}s</span>
}
const details:Record<string,string>={
  queued:'Added to this project',running:'Request started',processing:'Model activity detected',streaming:'First text received',done:'Output saved',error:'Request failed',skipped:'No request sent',stopped:'Stopped by user',interrupted:'Interruption detected on restart'
}
const date=(at:number)=>new Date(at).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'medium'})
const identity=(actor?:DraftChange['actor'])=>actor==='local'?'You on this '+device:'Identity unavailable'
const label=(c:DraftChange)=>({
  edit:'Draft saved',restore:'Restored from version '+c.source,import:'Earlier draft imported',
  approve:'Approved',reopen:'Reopened for review'
})[c.kind]
function Versions({v,saving,restore}:{v:View,saving:boolean,restore:(n:number)=>void}){
  const project=v.project!
  const [selected,select]=useState(project.revision)
  const [snapshot,setSnapshot]=useState<{revision:number,body?:string,error?:string}>()
  const original=v.messages[project.steps.length]
  const current=selected===project.revision
  const events=project.changes.filter(c=>c.revision===selected)
  const ready=snapshot?.revision===selected
  const choices=project.changes.filter(c=>['edit','restore','import'].includes(c.kind)).reverse()
  useEffect(()=>{
    let active=true
    api.draftRevision(v.id!,v.brand.id!,selected).then(
      body=>{if(active)setSnapshot({revision:selected,body})},
      e=>{if(active)setSnapshot({revision:selected,error:err(e)})})
    return ()=>{active=false}
  },[selected,v.id,v.brand.id])
  return <section className="versions" aria-label="Draft versions">
    <div className="versionBar">
      <label>Draft version
        <select disabled={saving} value={selected} onChange={e=>select(Number(e.target.value))}>
          {choices.map(c=><option key={c.revision} value={c.revision}>Version {c.revision} · {c.revision===project.revision?'Current':label(c)}</option>)}
          <option value={1}>Version 1 · Original agent response</option>
        </select>
      </label>
      {!current&&<button className="dark" disabled={saving||!ready||!snapshot?.body} onClick={()=>restore(selected)}>
        <RotateCcw/>Restore as new draft
      </button>}
    </div>
    {!current&&<p className="restoreNote">Restoring keeps all versions. The new draft needs its own approval.</p>}
    <ol className="versionEvents" aria-label="Version activity">
      {selected===1&&<li><b>Original agent response</b><span>{project.steps.at(-1)?.title}</span>
        {original.stats.trace.at(-1)?.at&&<time>{date(original.stats.trace.at(-1)!.at)}</time>}</li>}
      {events.map(c=><li key={c.seq}><b>{label(c)}</b><span>{identity(c.actor)}</span><time>{c.at!==null?date(c.at):'Date unavailable'}</time></li>)}
    </ol>
    {!ready?<p role="status">Opening version…</p>:snapshot.error?<p className="alert" role="alert">{snapshot.error}</p>:
      <p className="verbatim versionPreview">{snapshot.body}</p>}
  </section>
}
type Props={design:(reply:string)=>void,designing:boolean,discuss:()=>void,suggestion?:string,v:View,editing:boolean,edit:(value:boolean)=>void,saving:boolean,lock:(value:boolean)=>void,back:()=>void,reuse:()=>void,save:(project:Project)=>void,notify:(message:string)=>void,remove:()=>void}
export function Run({design,designing,v,discuss,suggestion,back,reuse,save,notify,remove,editing,edit,saving,lock}:Props){
  const project=v.project!
  const [pin,setPin]=useState<number|null>(null),[tab,setTab]=useState('Output')
  const [draft,write]=useState(suggestion??'')
  const [problem,warn]=useState('')
  const [confirming,confirmApproval]=useState(false)
  const outputTab=useRef<HTMLButtonElement>(null)
  const rows=v.messages.slice(1,1+project.steps.length)
  const current=rows.findIndex(m=>m.state==='pending')
  const failed=rows.findIndex(m=>['error','stopped'].includes(m.state))
  const index=pin??(current!==-1?current:failed!==-1?failed:rows.length-1)
  const m=rows[index], skill=project.steps[index], trace=m.stats.trace
  const finished=rows.filter(m=>m.state==='done').length
  const last=index===rows.length-1&&m.state==='done'
  const value=last?project.draft??m.text:m.text
  const checks=last?reviewNotes([v.messages[0].text,...brandFields.map(([key])=>project.brand[key])].join('\n'),editing?draft:value,v.messages[0].text,project.steps.map(s=>s.instructions)):[]
  const decide=async(approve:boolean,restoreFrom?:number)=>{
    confirmApproval(false)
    warn('')
    lock(true)
    try{
      const data=await api.saveDraft(v.id!,v.brand.id!,restoreFrom?'':editing?draft:value,approve,project.head,restoreFrom)
      save(data);edit(false);setTab('Output')
      if(restoreFrom)requestAnimationFrame(()=>outputTab.current?.focus())
      notify(restoreFrom?'Restored as version '+data.revision+' for review.':approve?'Approved locally. Nothing was published.':
        editing?'Draft saved for review.':'Reopened for review.')
    }catch(e){warn(err(e))}finally{lock(false)}
  }
  const choose=(i:number)=>{confirmApproval(false);setPin(i);setTab('Output');warn('')}
  return <div className="run">
    <div className="flex between runTop">
      <button className="link" disabled={v.busy||editing||saving} onClick={back}><ArrowLeft/>Studio</button>
      {v.busy?<button className="dark" onClick={()=>api.stop()}><Square size={13} fill="currentColor"/>Stop run</button>:<div className="flex projectTools">{rows.at(-1)?.state==='done'&&<button disabled={editing||saving} className="dark" onClick={discuss}><MessagesSquare/>Discuss draft</button>}<button disabled={editing||saving} className="soft" onClick={reuse}><RotateCcw/>Reuse brief</button><button className="icon" aria-label="Delete project" disabled={editing||saving} onClick={remove}><Trash2/></button></div>}
    </div>
    <h1>{project.name}</h1>
    <p className="runIntro">{project.brand.name} · {finished} of {rows.length} {rows.length===1?'agent':'agents'} finished · {rows.at(-1)?.stats.trace.at(-1)?.state==='interrupted'?'Interrupted':<Duration start={rows[0].stats.trace[0]?.at} end={v.busy?undefined:rows.at(-1)?.stats.trace.at(-1)?.at}/>} </p>
    <div className="runGrid">
      <div className="steps">
        <h3>Agent activity</h3>
        {rows.map((r,i)=>{
          const tr=r.stats.trace,state=tr.at(-1)?.state||r.state
          const Icon=state==='done'?CircleCheck:state==='queued'?Clock3:r.state==='pending'?LoaderCircle:CircleAlert
          return <button key={r.id} className={'node '+(index===i?'picked ':'')+state} aria-pressed={index===i} onClick={()=>choose(i)} disabled={editing||saving}>
            <Icon className={Icon===LoaderCircle?'spin':''}/><div>
              <b>{project.steps[i].title}</b><span>{short(modelLabel(v.providers.find(p=>p.id===r.provider),r.model))}</span>
              <small>{status[state]} {tr[1]?.state==='running'&&state!=='interrupted'&&<> · <Duration start={tr[1].at} end={r.state==='pending'?undefined:tr.at(-1)?.at}/></>}</small>
            </div></button>
        })}
        {pin!==null&&v.busy&&<button className="link" onClick={()=>{setPin(null);setTab('Output')}}>Follow active agent</button>}
        <details><summary>Original brief</summary><p className="verbatim">{v.messages[0].text}</p></details>
        <details><summary>Brand at launch</summary>{brandFields.map(([key,label])=>project.brand[key]&&<p key={key} className="verbatim"><b>{label}</b><br/>{project.brand[key]}</p>)}</details>
      </div>
      <section className="paper">
        <div className="paperTop">
          <div className="eyebrow">Step {index+1} of {rows.length} · {providerName(v.providers,m.provider)} · {short(modelLabel(v.providers.find(p=>p.id===m.provider),m.model))}</div>
          <h2>{skill.title}</h2>
          <div className="flex tabs">{['Output','Input','Timeline','Skill',...(last?['Versions']:[])].map(t=>
            <button key={t} ref={t==='Output'?outputTab:undefined} aria-pressed={tab===t} disabled={editing||saving}
              onClick={()=>{confirmApproval(false);setTab(t);warn('')}}>{t==='Versions'&&<History/>}{t}</button>)}</div>
        </div>
        {problem&&<p className="alert" role="alert">{problem}</p>}
        {tab==='Versions'&&last&&<Versions v={v} saving={saving} restore={n=>decide(false,n)}/>}
        {tab==='Output'&&<>
          {value&&!editing&&<div className="flex actions">
            {last&&<button className="soft" disabled={saving} onClick={()=>{confirmApproval(false);write(value);edit(true)}}><PenLine/>Edit</button>}
            <button onClick={async()=>{await api.copy(value);notify('Copied to clipboard.')}}><Copy/>Copy</button>
            <button onClick={async()=>{try{if(await api.exportDraft(value))notify('Document exported.')}catch(e){notify(err(e))}}}><Download/>Export</button>
            {m.state==='done'&&<button className="artMake" disabled={saving} onClick={()=>design(value)}>
              <PanelsTopLeft/>{designing?'Use this copy':'Create design'}</button>}
            {last&&<button className={project.approved?'soft':'dark'} disabled={saving} title={project.approved?'Approved '+stamp(project.approved)+'. Click to reopen.':'Mark approved on this '+device} onClick={()=>!project.approved&&checks.length?confirmApproval(true):decide(!project.approved)}>{project.approved?<><CheckCheck/>Approved</>:<><Check/>Approve</>}</button>}
          </div>}
          {last&&<p className="versionStamp">Version {project.revision} · {editing?'Saving creates a new draft for review.':
            project.approved?'Approved · '+identity(project.changes.at(-1)?.actor)+' · '+date(project.approved):'For review · Approval stays on this '+device}</p>}
          {!!checks.length&&<div className="reviewNotes">{checks.map(note=><p key={note}><CircleAlert/>{note}</p>)}{confirming&&<div className="reviewDecision" role="group" aria-label="Review warnings">
            <button className="soft" onClick={()=>confirmApproval(false)}>Keep reviewing</button>
            <button className="dark" disabled={saving} onClick={()=>decide(true)}>Approve despite warnings</button>
          </div>}</div>}
          {editing?<div className="editBox"><textarea autoFocus aria-label="Edit final draft" value={draft} maxLength={250000} readOnly={saving} onChange={e=>write(e.target.value)}/><div className="flex"><button className="soft" disabled={saving} onClick={()=>{edit(false);warn('')}}>Cancel</button><button className="dark" disabled={!draft.trim()||draft===value||saving} onClick={()=>decide(false)}>Save draft</button></div></div>:
          <div className="result">
            {m.state==='pending'&&<div className="progress">
              <RequestProgress trace={trace} handoff={project.steps[index-1]?.title}/>
              {!m.text&&<><h3>Assignment</h3><p>{skill.description}</p>
                {trace.length>1&&<div className="sources"><b>Inputs</b><span>Project brief</span><span>{project.brand.name} profile</span>
                {project.steps.slice(0,index).map(s=><span key={s.id}>{s.title}</span>)}</div>}</>}
            </div>}
            {m.error&&<p role="alert" className="alert">{m.error}</p>}
            {value&&<Markdown remarkPlugins={[remarkGfm]} skipHtml components={{img:()=>null,a:({children,href})=><span title={href}>{children}</span>}}>{value}</Markdown>}
            {last&&project.draft!==null&&<details><summary>Original agent response</summary><p className="verbatim">{m.text}</p></details>}
          </div>}
        </>}
        {tab==='Input'&&<div className="result"><p className="verbatim">{m.stats.input||'No input sent yet.'}</p></div>}
        {tab==='Timeline'&&<div className="result">{trace.map(t=><div key={t.state} className="moment"><time>{clock(t.at)}</time>{details[t.state]}</div>)}
          <RequestTimes trace={trace}/>
          {!!m.stats.tokens&&<p>{m.stats.tokens.toLocaleString()} tokens reported by the local server{m.stats.speed?' · '+m.stats.speed+' tokens/s':''}</p>}
          {m.error&&<p>{m.error}</p>}</div>}
        {tab==='Skill'&&<div className="result"><p className="verbatim">{skill.instructions}</p><p>{skill.author} {skill.license}</p>{skill.source&&<button className="soft" onClick={()=>{api.copy(skill.source);notify('Source URL copied.')}}>Copy GitHub source</button>}</div>}
      </section>
    </div>
  </div>
}
