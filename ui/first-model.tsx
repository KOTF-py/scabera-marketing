import React,{useEffect,useState} from 'react'
import {Check,ChevronDown,Copy,RefreshCw} from 'lucide-react'
import {mac} from './platform'
import {occupied,type LocalProvider} from './local-models'
import './first-model.css'

type Props={
  providers:LocalProvider[],blocked:boolean,compare?:boolean,
  select:(target:{id:string,model:string})=>void,filter:(value:string)=>void
}

const options=[['ollama','Ollama'],['lmstudio','LM Studio'],['unsloth','GGUF files']]
const available=(p:LocalProvider)=>p.models.filter(m=>!m.direct||!!p.runtime&&p.runtime.state!=='unavailable')
export const hasLocalModel=(providers:LocalProvider[])=>providers.some(p=>available(p).length>0)

function CopyLine({value,kind}:{value:string,kind:'address'|'command'|'path'}){
  const [notice,set]=useState('')
  useEffect(()=>{
    if(!notice)return
    const id=setTimeout(()=>set(''),3000)
    return ()=>clearTimeout(id)
  },[notice])
  async function copy(){
    try{await window.relay.copy(value);set('Copied')}
    catch{set('Select the text to copy it manually.')}
  }
  return <div className="setupCopy">
    <code>{value}</code>
    <button type="button" onClick={copy} aria-label={'Copy '+kind} title={'Copy '+kind}>
      {notice==='Copied'?<Check/>:<Copy/>}
    </button>
    <span role="status">{notice}</span>
  </div>
}

export function FirstModel({providers,blocked,compare,select,filter}:Props){
  const [show,toggle]=useState<boolean>()
  const [id,pick]=useState('ollama')
  const [attempted,attempt]=useState(false)
  const [failed,fail]=useState(false)
  const p=providers.find(item=>item.id===id)
  if(!p)return null
  const files=id==='unsloth'
  const open=show??(!hasLocalModel(providers)&&providers.every(t=>!!t.checked))
  const models=available(p)
  const starter=models.find(m=>m.id==='llama3.2:1b')??models[0]
  const locked=blocked||p.checking||occupied(p)
  const check=async()=>{
    toggle(true);attempt(true);fail(false)
    try{await window.relay.probe(id)}catch{fail(true)}
  }
  return <section className="firstModel" aria-label="Local model guide">
    <button className="setupToggle" aria-expanded={open} onClick={()=>toggle(!open)}>Model setup <ChevronDown/></button>
    {open&&<>
      <div role="group" aria-label="Setup method" className="setupChoices">
        {options.map(([key,title])=><button key={key} aria-pressed={key===id}
          onClick={()=>{pick(key);toggle(true);attempt(false);fail(false)}}>{title}</button>)}
      </div>
      <ol key={id}>
        {id==='ollama'?<>
          <li>Visit this address in your browser. Install and open Ollama for {mac?'macOS 14':'Windows 10 22H2'} or later.
            <CopyLine value={mac?'https://ollama.com/download':'https://ollama.com/download/windows'} kind="address"/></li>
          <li>For a first model, open a new {mac?'Terminal':'Command Prompt'} window. Run this command to download Llama 3.2 1B (about 1.3 GB).
            <CopyLine value="ollama pull llama3.2:1b" kind="command"/></li>
          <li>Wait for the download to finish. Leave Ollama running and check for your model here.</li>
        </>:id==='lmstudio'?<>
          <li>Visit this address in your browser. Install and open LM Studio.
            <CopyLine value="https://lmstudio.ai/download" kind="address"/></li>
          <li>In Discover, download a chat model that fits your memory, then load it in LM Studio.</li>
          <li>In Developer, start the local server on port 1234. Leave it running and check here.</li>
        </>:<>
          <li>Use an existing GGUF chat model with {mac?'llama.cpp installed via Homebrew':'the llama.cpp runtime from Unsloth Studio'}. Restart Scabera after installing the runtime.</li>
          <li>Scabera checks your Hugging Face cache. You can also put a GGUF file in this folder.
            <CopyLine value={mac?'~/Models':'%USERPROFILE%\\LocalAI\\models'} kind="path"/></li>
          <li>Check for files, then use Load in the Unsloth Studio section. You can leave Studio closed.</li>
        </>}
      </ol>
      <div className="setupActions">
        <button disabled={locked} onClick={check}><RefreshCw/>{p.checking?'Checking…':'Check '+(files?'files':p.name)}</button>
        {starter&&!failed&&(files||compare?
          <button className="setupUse" disabled={locked} onClick={()=>{toggle(false);if(files)filter(p.name)}}>{files?'View files':'Choose models below'}</button>:
          <button className="setupUse" disabled={locked} onClick={()=>select({id,model:starter.id})}>Use {starter.name}</button>)}
      </div>
      <div className="setupResult" role="status">
        {p.checking?'Checking this computer…':failed?'Check failed. Try refreshing the provider below.':starter?
          (compare?'Choose at least two models for Compare.':models.length===1?'1 local model found.':models.length+' local models found.'):
          attempted?(files&&p.runtime?.state==='unavailable'?p.runtime.message:files?'No usable GGUF found. Check the file location and runtime.':p.status):
          'Checks look for local models without sending a prompt.'}
      </div>
    </>}
  </section>
}
