import React,{useRef,useState} from 'react'
import './studio-key.css'
export function StudioKey({disabled,connected,status}:{disabled:boolean,connected?:boolean,status?:string}){
  const field=useRef<HTMLInputElement>(null)
  const [problem,warn]=useState(false)
  const submit=async(clear=false)=>{
    if(!field.current)return
    const key=clear?'':field.current.value.trim()
    field.current.value=''
    warn(false)
    if(!clear&&!key){warn(true);return}
    try{await window.relay.studioKey(key)}catch{warn(true)}
  }
  return <details className="studioKey">
    <summary>Advanced · Optional Studio API {connected?'· Session key set':''}</summary>
    {status&&<p role="status">{status}</p>}
    <p>To use a model already loaded in Studio instead, create an inference-only key in Settings → API & Deploy. Leave model switching off.</p>
    <p>Scabera keeps this key in memory until you quit this app.</p>
    <form onSubmit={e=>{e.preventDefault();submit()}}>
      <input ref={field} type="password" placeholder="Studio inference key" aria-label="Studio inference key" spellCheck="false" autoComplete="off" disabled={disabled}/>
      <button disabled={disabled}>Connect</button>
      {connected&&<button type="button" disabled={disabled} onClick={()=>submit(true)}>Forget</button>}
    </form>
    {problem&&<p role="alert">Use the inference key generated in Unsloth Studio.</p>}
  </details>
}
