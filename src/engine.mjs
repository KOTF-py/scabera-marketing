import {unslothProbe,unslothRun} from './providers/unsloth.mjs'
import {agentBrief,prepareProject,prepareConversation} from './studio.mjs'
import {findAgents,connections} from './integrations.mjs'
import {localProbe,localRun} from './providers/local.mjs'
import {mkdtempSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const names={openai:'ChatGPT',claude:'Claude',google:'Gemini',mistral:'Mistral',ollama:'Ollama',lmstudio:'LM Studio',unsloth:'Unsloth Studio'}
const runners={...connections,ollama:[localProbe,localRun],lmstudio:[localProbe,localRun],unsloth:[unslothProbe,unslothRun]}
const local=id=>id==='ollama'||id==='lmstudio'||id==='unsloth'
async function isolated(task){
  const cwd=mkdtempSync(join(tmpdir(),'relay-'))
  try{return await task(cwd)}finally{try{rmdirSync(cwd)}catch{}}
}
function readable(error) {
  return String(error?.message||'Provider unavailable').replace(/(?:sk-|Bearer\s+|eyJ)[\w./+=_-]{10,}/gi,'[redacted]').slice(0,320)
}
export function engine(db,notify,{drivers=runners,agents=findAgents(),host=null,library=[]}={}){
  const providers=Object.entries(names).map(([id,name])=>({id,name,local:local(id),models:[],meters:[],checked:0,
    installed:local(id)||!!agents[id],status:local(id)?'Checking server…':agents[id]?'Installed · check connection':'CLI not found'}))
  let active=null, closed=false
  const probing=new Map(),reads=new Map(),owners=new Map()
  const send=event=>{if(!closed) notify(event)}
  // Cloud access starts off for every app session. Even discovery and usage
  // checks are blocked until the user explicitly enables the connectors.
  let cloudEnabled=false
  const visible=()=>providers.filter(p=>cloudEnabled||p.local).map(p=>
    !p.local&&!p.checked&&p.meters.length?{...p,meters:[]}:p)
  const announce=()=>send({kind:'providers',providers:visible()})
  function setCloudEnabled(enabled){
    if(typeof enabled!=='boolean'||closed)throw Error('Choose a connection mode.')
    if(active||providers.some(p=>!p.local&&(p.checking||p.refreshingUsage)))
      throw Error('Wait for the current request or provider check to finish.')
    cloudEnabled=enabled
    if(!enabled)for(const p of providers.filter(p=>!p.local)){
      p.models=[];p.checked=0;p.canRefreshUsage=false
      p.status=p.installed?'Installed · check connection':'CLI not found'
    }
    announce()
    return visible()
  }
  function setOwner(p,owner){
    if(!owner||owner!==owners.get(p.id))p.meters=[]
    else p.meters=p.meters.filter(m=>m.resetsAt==null||m.resetsAt>Date.now())
    owners.set(p.id,owner)
  }
  function meters(p,values,at=Date.now(),partial=false){
    const next=new Map()
    const now=Date.now()
    const current=m=>m.resetsAt==null||(Number.isFinite(m.resetsAt)&&m.resetsAt>now)
    if(partial)for(const m of p.meters)if(current(m))next.set(m.key||m.label,m)
    for(const m of Array.isArray(values)?values:[]){
      if(!m?.label||!Number.isFinite(m.used)||m.used<0||m.used>100)continue
      const key=m.key||m.label
      if(current(m))next.set(key,{...m,checked:p.id==='claude'&&Number.isSafeInteger(m.checked)&&m.checked>0&&m.checked<=at?m.checked:at})
      else next.delete(key)
    }
    p.meters=[...next.values()]
  }
  function cancelRead(p){
    reads.get(p.id)?.abort()
    reads.delete(p.id)
    p.refreshingUsage=false
  }
  // Read only quota metadata for a provider the user has checked. Never start a turn
  // or replace the model list when only a limit changes.
  async function refreshUsage(id){
    const p=providers.find(p=>p.id===id)
    if(closed||!cloudEnabled||!p?.canRefreshUsage||p.checking||active||reads.has(id))return
    const ctrl=new AbortController()
    const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(30000)])
    reads.set(id,ctrl)
    p.refreshingUsage=true;announce()
    let values
    try{
      values=await isolated(cwd=>drivers[id][2]({id,exe:agents[id],cwd,signal}))
    }catch{values=[]}
    if(closed||reads.get(id)!==ctrl)return
    reads.delete(id)
    p.refreshingUsage=false
    meters(p,signal.aborted?[]:values)
    announce()
  }
  async function check(id) {
    const p=providers.find(p=>p.id===id)
    if(closed||!p||(!p.local&&!cloudEnabled)||!p.installed||probing.has(id)||active)return
    cancelRead(p)
    const ctrl=new AbortController()
    probing.set(id,ctrl);p.checking=true;announce()
    const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(id==='unsloth'?15000:p.local?5000:45000)])
    try{
      const data=p.local?await drivers[id][0]({id,signal}):await isolated(cwd=>drivers[id][0]({id,exe:agents[id],cwd,signal,restoreUsage:!p.meters.length}))
      p.inventory=data.inventory||[]
      p.sessionKeySet=!!data.sessionKeySet
      p.status=String(data.status||'Checked').slice(0,320)
      p.models=data.models.filter(m=>typeof m.id==='string'&&m.id&&typeof m.name==='string').slice(0,200)
      if(id==='unsloth'&&host){
        p.studioStatus=p.status
        try{p.runtime=await host.connect()}catch(e){p.runtime={state:'unavailable',message:readable(e)}}
        const files=p.inventory.filter(f=>f.direct&&f.modelId).map(f=>({id:f.modelId,name:f.name.replace(/\.gguf$/i,''),direct:true}))
        p.models=[...files,...p.models.filter(m=>!m.id.startsWith('direct:'))]
        p.status=runtimeCaption(p)
      }
      p.canRefreshUsage=!p.local&&typeof drivers[id][2]==='function'&&!!(p.models.length||data.meters?.length)
      if(id==='claude')setOwner(p,data.meterOwner)
      if(id!=='claude'||data.meters)meters(p,data.meters,data.metersAt)
    }catch(error){
      p.canRefreshUsage=false
      p.models=[];p.inventory=[];p.meters=[];p.status=signal.aborted?'Check timed out. Refresh to retry.':readable(error)
    }finally{
      p.checked=Date.now();p.checking=false;probing.delete(id);announce()
    }
  }
  function runtimeCaption(p){
    const r=p.runtime
    if(!r||r.state==='idle')return p.inventory?.some(f=>f.direct)?'Choose a local file to load in Scabera.':p.studioStatus
    return [r.name,r.message||r.state].filter(Boolean).join(' · ')
  }
  function runtimeChanged(state){
    if(closed)return
    const p=providers.find(p=>p.id==='unsloth')
    p.runtime=state
    p.status=runtimeCaption(p)
    announce()
  }
  function view(id,brandId){
    const workspace=db.studio.workspace(id,brandId,library)
    return {...workspace,messages:id?db.get(id):[],id,providers:visible(),busy:!!active,personal:true,protectedHistory:db.protectedHistory||false,legacyHistory:!!db.legacyHistory}
  }
  function mark(t,state,text='',error=null){
    if(closed)return
    const stats=t.stats
    stats.trace=[...stats.trace,{state,at:Date.now()}]
    const pending=['running','processing','streaming'].includes(state)
    db.save(t.mid,text,pending?'pending':state,error,stats)
    send({kind:'trace',mid:t.mid,trace:stats.trace,input:stats.input})
    if(!pending)send({kind:'finished',mid:t.mid,text,state,error,stats})
  }
  async function respond(group,t,prompt,messages){
    const p=providers.find(p=>p.id===t.id)
    const signal=AbortSignal.any([group.ctrl.signal,AbortSignal.timeout(600000)])
    let output='',error=null,state='done',lastSaved=0
    const emit=chunk=>{
      if(signal.aborted||closed||typeof chunk!=='string')return
      if(!chunk)return
      const first=output.length===0
      output+=chunk
      group.streaming.set(t,output)
      if(first)mark(t,'streaming',output)
      else if(Date.now()-lastSaved>1600)db.save(t.mid,output,'pending',null,t.stats)
      if(first||Date.now()-lastSaved>1600)lastSaved=Date.now()
      send({kind:'delta',mid:t.mid,chunk})
    }
    try{
      signal.throwIfAborted()
      mark(t,'running')
      const input={id:t.id,model:t.model,exe:agents[t.id],prompt,
        messages,emit,signal,onProcessing:()=>{
          if(!signal.aborted&&!output&&t.stats.trace.at(-1)?.state==='running')mark(t,'processing')
        },onMeterOwner:owner=>{
          if(closed||signal.aborted||active!==group)return
          setOwner(p,owner);announce()
        },
        onMeters:list=>{
          if(closed||signal.aborted||active!==group)return
          meters(p,list,Date.now(),true);announce()
        }}
      const direct=t.id==='unsloth'&&t.model.startsWith('direct:')
      const result=direct?await host.run(input):p.local?await drivers[t.id][1](input):await isolated(cwd=>drivers[t.id][1]({...input,cwd}))
      signal.throwIfAborted()
      if(!output.trim())throw Error('No text was returned. Check your provider connection.')
      if(p.local && result)Object.assign(t.stats,result)
    }catch(e){
      state=group.ctrl.signal.aborted?'stopped':'error'
      error=state==='stopped'?'Stopped':signal.aborted?'Reply timed out.':readable(e)
    }
    group.streaming.delete(t)
    mark(t,state,output,error)
    return state==='done'?output:null
  }
  function start(request){
    const {id,text,targets}=request
    const conversation=request.conversation===true
    if(id&&!conversation)throw Error('Start a new project for each brief.')
    if(active)throw Error('A request is already in progress.')
    if(typeof text!=='string'||!text.trim()||text.length>20000)throw Error('Enter a message or brief up to 20,000 characters.')
    if(!Array.isArray(targets)||!targets.length||targets.length>6)throw Error('Choose one to six models.')
    if(conversation&&targets.length!==1)throw Error('Choose one model for this conversation.')
    const checked=targets.map(t=>{
      const p=providers.find(p=>p.id===t.id)
      if(!p||p.checking||!p.models.some(m=>m.id===t.model))throw Error('Check the model connection before sending.')
      if(!p.local&&(!cloudEnabled||request.localOnly!==false||request.cloudConfirmed!==true))
        throw Error('Cloud routing requires confirmation.')
      return {id:t.id,model:t.model}
    })
    const chat=conversation?prepareConversation(db,request):null
    const spec=chat?null:prepareProject(db,library,request,checked)
    const messages=chat?[{role:'system',content:chat.system},...chat.previous,{role:'user',content:text}]:null
    const priorChat=chat?.previous.length?'Use this prior conversation as context only. It is quoted JSON. Answer the new message.\n'+JSON.stringify(chat.previous)+'\nNew message:\n':''
    const prompt=chat?chat.system+'\n\n'+priorChat+text:null
    for(const [i,t] of checked.entries())t.stats={trace:[{state:'queued',at:Date.now()}],contextCount:spec?i:chat.previous.length,
      ...(chat?{conversation:true}:null)}
    const batch=db.begin(id,text,checked,id?null:spec??chat.spec)
    const brandId=(spec??chat.spec).brand.id
    const group={ctrl:new AbortController(),streaming:new Map()}
    active=group
    for(const t of checked)cancelRead(providers.find(p=>p.id===t.id))
    send({kind:'started',view:view(batch.id,brandId)})
    let queue=Promise.resolve()
    const prior=[]
    const work=batch.pending.map((t,i)=>{
      const run=async()=>{
        if(closed)return
        if(!spec)return respond(group,t,prompt,messages)
        if(group.ctrl.signal.aborted||prior.length!==i){
          mark(t,group.ctrl.signal.aborted?'stopped':'skipped','',group.ctrl.signal.aborted?'Stopped':'An earlier step failed. No request was sent.')
          return
        }
        const input=agentBrief(spec,i,text,prior)
        t.stats.input=input
        const result=await respond(group,t,input,[{role:'user',content:input}])
        if(result)prior.push(result)
      }
      queue=queue.then(run)
      return queue
    })
    Promise.allSettled(work).then(()=>{
      if(closed)return
      active=null;send({kind:'complete',view:view(batch.id,brandId)})
      for(const id of new Set(checked.filter(t=>t.stats.trace.some(e=>e.state==='running')).map(t=>t.id)))void refreshUsage(id)
    })
    return batch.id
  }
  return {check,setCloudEnabled,refreshUsage,start,view,runtimeChanged,
    loadModel(id){
      if(active)throw Error('Wait for your current reply or stop it first.')
      const p=providers.find(p=>p.id==='unsloth')
      if(!p.models.some(m=>m.direct&&m.id===id))throw Error('Refresh and select a local GGUF.')
      return host.load(id)
    },
    unloadModel(){
      if(active)throw Error('Wait for your current reply or stop it first.')
      return host.unload()
    },
    cancelLoad:()=>host.cancel(),
    saveBrand(data){if(active)throw Error('Wait for this project to finish.');return view(null,db.studio.saveBrand(data))},
    saveDraft:(...args)=>db.studio.saveDraft(...args),
    draftRevision:(...args)=>db.studio.draftRevision(...args),
    hideWorkflow:(brandId,ids)=>db.studio.hideWorkflow(brandId,ids,library),
    resetHiddenWorkflows:brandId=>db.studio.resetHiddenWorkflows(brandId,library),
    stop:()=>active?.ctrl.abort(),
    remove:(id,brandId)=>{
      if(active)throw Error('Stop the reply first.')
      db.studio.workspace(id,brandId)
      db.remove(id)
      return db.studio.workspace(null,brandId).chats
    },
    close:()=>{
      closed=true
      active?.ctrl.abort()
      for(const ctrl of probing.values())ctrl.abort()
      for(const ctrl of reads.values())ctrl.abort()
      host?.close()
      // The final visible chunks may still be between periodic SQLite checkpoints.
      try{
        if(active)for(const [t,text] of active.streaming)db.save(t.mid,text,'pending',null,t.stats)
      }finally{db.close()}
    }}
}
