import React,{useEffect,useRef,useState} from 'react'
import {Check,CircleAlert,CircleCheck,HardDrive,LoaderCircle} from 'lucide-react'
import {StudioKey} from './studio-key'
import './local-models.css'

export type InventoryFile={id:string,name:string,source:string,sizeBytes:number,direct?:boolean,modelId?:string}
export type Runtime={state:'idle'|'loading'|'ready'|'busy'|'unloading'|'error'|'unavailable',modelId?:string,name?:string,message?:string,detail?:string,started?:number}
export type Model={id:string,name:string,direct?:boolean}
export type LocalProvider={
  id:string,name:string,installed:boolean,local:boolean,checked:number,
  inventory?:InventoryFile[],runtime?:Runtime,models:Model[],sessionKeySet?:boolean,
  checking?:boolean,status:string,studioStatus?:string
}
export const localCaption=(p:LocalProvider)=>{
  const state=p.runtime?.state
  if(p.checking)return 'Checking'
  if(state==='loading')return 'Loading'
  if(state==='unloading')return 'Unloading'
  if(state==='ready')return 'Loaded'
  if(state==='busy')return 'In use'
  if(state==='error')return 'Failed'
  if(state==='unavailable')return 'Offline'
  if(!p.inventory?.length)return p.models.length?'Online':''
  return p.inventory.length+' on disk'
}
export const occupied=(p?:LocalProvider)=>['busy','loading','unloading'].includes(p?.runtime?.state||'')
export function modelLabel(p:LocalProvider|undefined,id:string){
  return id.startsWith('direct:')?p?.models.find(m=>m.id===id)?.name||id.slice(7).replace(/\.gguf$/i,''):id
}
const size=(n:number)=>n>=2**30?(n/2**30).toFixed(2)+' GiB':(n/2**20).toFixed(1)+' MiB'
function Elapsed({start}:{start?:number}){
  const [now,set]=useState(Date.now)
  useEffect(()=>{
    if(!start)return
    const id=setInterval(()=>set(Date.now()),1000)
    return ()=>clearInterval(id)
  },[start])
  if(!start)return null
  const sec=Math.max(0,Math.floor((now-start)/1000))
  return <time>{Math.floor(sec/60)}:{String(sec%60).padStart(2,'0')}</time>
}

type Props={
  p:LocalProvider,blocked:boolean,match:(file:InventoryFile)=>boolean,
  selected:string[],choose:(id:string)=>void,mode?:'step'
}
export function LocalModels({p,match,selected,choose,blocked,mode}:Props){
  const [problem,report]=useState(''),[pending,setPending]=useState(''),[cancelling,setCancel]=useState(false)
  const mounted=useRef(true)
  const current=useRef({choose})
  current.current={choose}
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  const rt=p.runtime
  const state=rt?.state||'idle'
  const files=(p.inventory||[]).filter(match)
  const cold=state==='idle'||state==='error'
  const loading=state==='loading'
  const waiting=occupied(p)||!!pending
  const locked=blocked||!!p.checking||waiting
  const issue=state==='error'||state==='unavailable'
  const headline=({
    idle:'Local engine',loading:'Loading model',ready:'Loaded',busy:'In use',
    unloading:'Unloading model',error:'Load failed',unavailable:'Engine unavailable'
  })[state]
  const Icon=issue?CircleAlert:waiting?LoaderCircle:state==='ready'?CircleCheck:HardDrive
  const resident=rt?.name||(rt?.modelId&&modelLabel(p,rt.modelId))
  const error=(e:unknown)=>report(String(e).replace(/^.*?Error: (?:Error: )?/,'').slice(0,320))
  const activate=async(modelId:string)=>{
    if(locked)return
    report('');setPending(modelId)
    try{
      await window.relay.loadModel(modelId)
      if(!mounted.current)return
      const next=current.current
      next.choose(modelId)
    }catch(e){if(mounted.current&&!/cancelled|canceled|aborted/i.test(String(e)))error(e)}
    finally{if(mounted.current)setPending('')}
  }
  const unload=async()=>{
    report('');setPending('unload')
    try{await window.relay.unloadModel()}catch(e){error(e)}finally{setPending('')}
  }
  const cancel=async()=>{
    report('');setCancel(true)
    try{await window.relay.cancelLoad()}catch(e){error(e)}finally{setCancel(false)}
  }
  const instruction=mode==='step'?'Select a model to load it at this step.':'Select a model to load it on your next request.'
  return <>
    <div className="ggufPicker filesOnDisk inventory">
      <div className={'runtimeBar '+state}>
        <div className="runtimeStatus" role="status">
          <strong><Icon size={15} className={waiting?'spin':''}/>{headline}{(loading||state==='unloading')&&<Elapsed start={rt?.started}/>}</strong>
          {resident&&state!=='idle'&&<span>{resident}</span>}
          {!!rt?.message&&rt.message!==headline&&rt.message!==resident&&<small>{rt.message}</small>}
          {!!rt?.detail&&rt.detail!==rt.message&&<small>{rt.detail}</small>}
        </div>
        {state==='ready'&&<button className="runtimeUnload" disabled={locked} onClick={unload}>Unload</button>}
        {loading&&<button className="runtimeCancel" disabled={blocked||cancelling} onClick={cancel}>{cancelling?'Stopping…':'Cancel load'}</button>}
      </div>
      {problem&&problem!==rt?.message&&problem!==rt?.detail&&<div className="runtimeProblem" role="alert">{problem}</div>}
      {files.length>0?<><p>Scabera shares one loaded GGUF across its desktop apps. No Studio window or API key needed. {instruction}</p>
      <ul>{files.map(f=>{
        const id=f.modelId||''
        const direct=f.direct&&id&&p.models.some(m=>m.id===id&&m.direct)
        const on=!!id&&selected.includes(id)
        const here=!!id&&rt?.modelId===id
        const ready=here&&state==='ready'
        const loadingThis=here&&loading||pending===id&&!!id
        const name=f.name.replace(/\.gguf$/i,'')
        const action=loadingThis?'Loading…':ready?'Use':cold||state==='unavailable'?'Load':'Switch'
        const selectLabel=on?'Selected':'Select'
        const disabled=locked||state==='unavailable'&&!on
        return <li key={f.id} data-model={id} className={here&&state==='ready'?'resident':''}>
          <div className="fileName">
            <span>{name}</span>
            <small>{f.sizeBytes>0&&size(f.sizeBytes)+' · '}{f.source}{!direct&&' · Studio only'}</small>
          </div>
          {direct&&<div className="fileActions">
            {!ready&&<button className="runtimeSelect" disabled={disabled||on} aria-label={selectLabel+' '+f.name} aria-pressed={on}
              title={instruction} onClick={()=>choose(id)}>
              {on&&<Check size={13}/>}{selectLabel}</button>}
            <button className="runtimeLoad" disabled={disabled||state==='unavailable'}
              aria-label={action+(action==='Switch'?' to ':' ')+f.name}
              title={ready?'Use this model now':action==='Switch'?'Unload the current shared model and load '+name:'Load '+name+' now'}
              onClick={()=>ready?choose(id):activate(id)}>{action}</button>
          </div>}
        </li>
      })}</ul></>:!p.checking&&!p.inventory?.length&&<p>No local model files found. Refresh after adding a GGUF to your local model library.</p>}
    </div>
    <StudioKey connected={p.sessionKeySet} status={p.studioStatus} disabled={locked}/>
  </>
}
