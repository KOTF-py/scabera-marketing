import {Pipeline,type Board} from './pipeline-view'
import {ChartColumn} from 'lucide-react'
import {Creative,type WorkingCopy} from './creative'
import {PanelsTopLeft} from 'lucide-react'
import {UsageMeters,useUsageRefresh} from './usage'
import {FirstModel,hasLocalModel} from './first-model'
import {device,modifier,shortcut,modelsKey} from './platform'
import {LocalModels,localCaption,modelLabel,occupied} from './local-models'
import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight,ArrowUpRight,ArrowDown,ArrowUp,BookOpen,Boxes,BriefcaseBusiness,Check,ChevronDown,ChevronRight,ChevronsUpDown,Clipboard,Cloud,Cpu,FileText,FolderOpen,HardDrive,LayoutGrid,Monitor,PanelLeft,Paperclip,Plus,RefreshCw,Search,ShieldCheck,SlidersHorizontal,Workflow,X} from 'lucide-react'
import {api,View,Provider,Skill,Brand,Target,workflows,err,stamp,short,blank,brandFields,status,general} from './studio-types'
import {HistoryBackup} from './history-backup'
import {Print} from './prints'
import {Run} from './run'
import {Conversation} from './conversation'
import {ThemeToggle} from './theme'
import {MessageCircle,MessagesSquare,Square} from 'lucide-react'
import './fonts.css'
import './marketing.css'
import './conversation.css'
import {LicenseButton,LicensePanel} from './license'

type ModalType='pipeline'|'models'|'brands'|'edit'|'library'|'steps'|'confirm'|'projects'|'backup'|'license'|null
type Task={skill:Skill,target?:Target}
const targetKey=(t:Target)=>t.id+'|'+t.model
const labelFor=(p:Provider[],t?:Target)=>t?short(p.find(x=>x.id===t.id)?.models.find(m=>m.id===t.model)?.name||t.model):'Choose model'
function Modal({title,close,children,wide=false}:{title:string,close:()=>void,children:React.ReactNode,wide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const d=ref.current!;d.showModal()
    ;(d.querySelector('[data-focus]') as HTMLElement)?.focus()
    return ()=>d.close()
  },[])
  return <dialog ref={ref} aria-label={title} className={wide?'large':''} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div className="dialogHead flex between"><h2>{title}</h2><button aria-label="Close" className="icon" onClick={close}><X/></button></div>
    {children}
  </dialog>
}
function SearchBox({value,placeholder,change}:{value:string,placeholder:string,change:(s:string)=>void}){
  return <label className="searchbox flex"><Search/><input aria-label={placeholder} placeholder={placeholder} data-focus value={value} onChange={e=>change(e.target.value)}/>
    {value&&<button aria-label="Clear search" onClick={()=>change('')}><X/></button>}</label>
}
const clients:Record<string,string>={openai:'Codex',claude:'Claude Code',google:'Antigravity CLI',mistral:'Mistral Vibe'}
function ModelPicker({providers,blocked,select,chosen,local,unlock,initial,step}:{initial:string,step:boolean,providers:Provider[],blocked:boolean,select:(target:Target)=>void,chosen?:Target,local:boolean,unlock:()=>void}){
  const [query,filter]=useState(initial)
  const probe=(id:string)=>api.probe(id)
  const now=useUsageRefresh(providers,!local,blocked)
  const show=providers.filter(p=>[p.name,clients[p.id],...p.models.map(m=>m.name+' '+m.id),...p.inventory?.map(i=>i.name+' '+i.source+' '+(i.modelId||''))||[]].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <>
    <SearchBox placeholder="Find a model or provider" value={query} change={filter}/>
    <div className="dialogScroll">
      {!query&&local&&<FirstModel providers={providers} blocked={blocked} select={select} filter={filter}/>}
      {!local&&<p className="connectionNote">Sign in to the client listed under each provider. Checks can contact that service. Chat sends directly to the selected model. Review multi-step cloud projects before running. AI replies may be incomplete, wrong or out of date. Verify factual claims independently before use.</p>}
      {!show.length&&<p>No match. Try another name or check a provider.</p>}
      {show.map(p=>{
        const match=(s:string)=>(p.name+' '+(clients[p.id]||'')+' '+s).toLowerCase().includes(query.toLowerCase())
        return <section className="provider" key={p.id}>
          <div className="flex between"><b className="flex">{p.local?<Monitor/>:<Cloud/>}{p.name}</b>
            <button className="soft" disabled={p.checking||p.refreshingUsage||!p.installed||blocked||occupied(p)} onClick={()=>probe(p.id)}><RefreshCw className={p.checking?'spin':''}/>{p.id==='claude'?'Check sign-in':p.checked?'Refresh':'Check'}</button>
          </div>
          {p.id==='unsloth'?<>
            <LocalModels p={p} blocked={blocked} match={f=>match(f.name+' '+f.source+' '+(f.modelId||''))} mode={step?'step':undefined}
              selected={chosen?.id===p.id?[chosen.model]:[]} choose={model=>select({id:p.id,model})}/>
            {p.models.some(m=>!m.direct&&match(m.name+' '+m.id))&&<small>Available in Studio</small>}
          </>:<p>{p.local?(p.checking?'Checking…':p.status):p.installed?
            clients[p.id]+' · '+p.status:'Install '+clients[p.id]+', sign in and restart Scabera.'}</p>}
          {!p.local&&<UsageMeters p={p} now={now}/>}
          {p.models.filter(m=>!m.direct&&match(m.name+' '+m.id)).map(m=><button key={m.id} disabled={p.checking||blocked} className="option" aria-pressed={p.id===chosen?.id&&m.id===chosen.model} onClick={()=>select({id:p.id,model:m.id})}>{short(m.name)}{p.id===chosen?.id&&m.id===chosen.model&&<Check/>}</button>)}

        </section>
      })}
    </div>
    <div className="dialogFoot flex between"><button className="link" disabled={blocked||providers.some(p=>!p.local&&(p.checking||p.refreshingUsage))}
      onClick={()=>{filter('');unlock()}}>{local?<><Cloud/>Show cloud providers</>:<><ShieldCheck/>Use local only</>}</button><button className="soft" disabled={blocked||providers.some(p=>p.checking||p.refreshingUsage)} onClick={()=>providers.filter(p=>p.installed).forEach(p=>probe(p.id))}>Check all</button></div>
  </>
}
function App(){
  const [view,setView]=useState<View|null>(null),[skills,catalog]=useState<Skill[]>([])
  const [modal,show]=useState<ModalType>(null),[q,filter]=useState(''),[category,cat]=useState('All'),[detail,inspect]=useState<Skill|null>(null)
  const [profile,profileSet]=useState<Brand>(blank),[error,alert]=useState(''),[notice,notify]=useState('')
  const [design,panel]=useState<{id:string,offer:{text:string}}>()
  const boards=useRef(new Map<string,Board>())
  const working=useRef(new Map<string,WorkingCopy>())
  const [editing,edit]=useState(false)
  const [discussion,discuss]=useState(false),[suggestion,suggest]=useState<string>()
  const [messages,remember]=useState<Record<string,string>>({})
  const [excludeHistory,exclude]=useState<Set<string>>(new Set())
  const composers=useRef(new Map<string,{team:Task[],brief:string,flow:string}>())
  const [team,setTeam]=useState<Task[]>([]),[brief,write]=useState(''),[flow,title]=useState('')
  const [defaultTarget,model]=useState<Target>()
  const [step,assign]=useState<number|null>(null),[pending,lock]=useState(false),[side,toggle]=useState(innerWidth>960)
  const input=useRef<HTMLTextAreaElement>(null),upload=useRef<HTMLInputElement>(null),content=useRef<HTMLElement>(null)
  const open=(m:ModalType)=>{alert('');filter('');cat('All');inspect(null);show(m);if(innerWidth<=960)toggle(false)}
  const close=()=>open(null)
  const focus=()=>requestAnimationFrame(()=>input.current?.focus())
  const fail=(e:unknown)=>alert(err(e))
  const scrollTop=()=>{if(content.current)content.current.scrollTop=0}
  const providers=view?.providers||[]
  const local=providers.every(p=>p.local)
  const choices=providers.flatMap(p=>p.models.map(m=>({id:p.id,model:m.id})))
  const runnable=(t?:Target)=>t&&choices.some(a=>targetKey(a)===targetKey(t))
  const chatting=!!view?.project?.conversation||discussion
  const includeHistory=!!view?.id&&!excludeHistory.has(view.id)
  const tasks=!chatting&&team.length?team:[{skill:general,target:undefined}]
  const routes=tasks.map(t=>t.target??defaultTarget)
  const remote=routes.some(t=>t&&providers.some(p=>p.id===t.id&&!p.local))
  const unsloth=providers.find(p=>p.id==='unsloth')
  const loadingSelected=occupied(unsloth)&&routes.some(t=>t?.id==='unsloth'&&unsloth?.models.some(m=>m.direct&&m.id===t.model))
  const blocked=!!view?.busy||pending||editing
  const flowTitle=flow||(team.length===1?team[0].skill.title:team.length?'Custom workflow':'Marketing assistant')
  const active=view?.brand.id
  function selectProvider(i:number|null=null,initial=''){assign(i);open('models');filter(initial)}
  const localTasks=(list:Task[])=>list.map(t=>t.target&&!providers.some(p=>p.id===t.target?.id&&p.local)?{skill:t.skill}:t)
  const alwaysLocal=async(only:boolean)=>{
    if(blocked)return
    lock(true)
    try{
      const updated=await api.setCloudEnabled(!only)
      setView(v=>v&&({...v,providers:updated}))
      if(only){
        if(!providers.some(p=>p.id===defaultTarget?.id&&p.local))model(undefined)
        setTeam(localTasks(team))
        for(const saved of composers.current.values())saved.team=localTasks(saved.team)
      }
    }catch(e){fail(e)}finally{lock(false)}
  }
  useEffect(()=>{
    const off=api.subscribe(e=>{
      if(e.kind==='started'||e.kind==='complete'){setView(e.view);if(e.kind==='started')scrollTop()}
      if(e.kind==='complete'&&e.view.id&&e.view.project){
        const {id,messages,project}=e.view
        const first=messages[0]?.text||''
        const visual=/\b(social (?:post|card)|poster|visual design|cover card|square cover|banner|affiche|bannière|(?:instagram|vertical|social) story)\b/i.test(first)||
          project.steps.some(s=>['baoyu-xhs-images','baoyu-cover-image','canvas-design','theme-factory'].includes(s.id))
        if(visual&&messages.at(-1)?.state==='done'&&messages.length===(project.conversation?2:1+project.steps.length)){
          panel({id,offer:{text:''}})
          if(innerWidth<1340)toggle(false)
        }
      }
      if(e.kind==='providers')setView(v=>v&&({...v,providers:e.providers}))
      if(e.kind==='trace'||e.kind==='delta'||e.kind==='finished')setView(v=>v&&({...v,messages:v.messages.map(m=>{
        if(m.id!==e.mid)return m
        if(e.kind==='trace')return {...m,stats:{...m.stats,trace:e.trace,input:e.input}}
        if(e.kind==='delta')return {...m,text:m.text+e.chunk}
        return {...m,...e}
      })}))
    })
    Promise.all([api.open(undefined,localStorage.brandId||undefined).catch(()=>api.open()),api.catalog()]).then(([v,s])=>{
      setView(v);catalog(s);v.providers.filter(p=>p.local).forEach(p=>api.probe(p.id).catch(fail))
    }).catch(fail)
    const resize=()=>{if(innerWidth<=960)toggle(false)}
    window.addEventListener('resize',resize)
    return ()=>{off();window.removeEventListener('resize',resize)}
  },[])
  useEffect(()=>{
    if(defaultTarget)return
    if(localStorage.defaultModel?.startsWith('unsloth|')&&!unsloth?.checked)return
    const locals=choices.filter(t=>providers.some(p=>p.id===t.id&&p.local))
    const saved=locals.find(t=>targetKey(t)===localStorage.defaultModel)
    const best=saved||locals.find(t=>t.model==='qwen3.5:4b')||locals.find(t=>t.model==='llama3.2:1b')||choices.find(t=>providers.some(p=>p.id===t.id&&p.local&&p.models.some(m=>m.id===t.model&&!m.direct)))
    if(best)model(best)
  },[providers,local,defaultTarget])
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>notify(''),2700);return ()=>clearTimeout(t)},[notice])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!shortcut(e)||blocked||modal)return
      if(view?.id&&e.key.toLowerCase()==='n'){e.preventDefault();go();focus();return}
      if(view?.id&&(!chatting||e.key.toLowerCase()!=='m'))return
      if(e.key.toLowerCase()==='k'){e.preventDefault();open('library')}
      if(e.key.toLowerCase()==='m'&&modelsKey(e)){e.preventDefault();selectProvider()}
    }
    window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
  })
  if(!view)return <p className="loading">{error||'Opening Scabera Marketing…'}</p>
  const v=view
  const text=chatting?messages[v.id!]??'':brief
  function updateText(next:string){
    if(chatting)remember(before=>({...before,[v.id!]:next}))
    else write(next)
  }
  const choose=(t:Target)=>{
    if(step===null){model(t);if(providers.some(p=>p.id===t.id&&p.local))localStorage.defaultModel=targetKey(t);close()}
    else{setTeam(team.map((task,i)=>step===i?{...task,target:t}:task));open('steps')}
  }
  // Keep unsent work in this window only. Switching workspaces never transfers a brief.
  const switchComposer=(next?:string)=>{
    if(!next||!active||next===active)return
    composers.current.set(active,{team,brief,flow})
    const saved=composers.current.get(next)
    composers.current.delete(next)
    const tasks=saved?.team??[]
    setTeam(local?localTasks(tasks):tasks)
    write(saved?.brief??'')
    title(saved?.flow??'')
  }
  const go=async(id?:string,brandId=active)=>{
    if(blocked)return
    try{
      const data=await api.open(id,brandId)
      panel(undefined)
      switchComposer(data.brand.id);discuss(false);suggest(undefined)
      setView(data);localStorage.brandId=data.brand.id;close();scrollTop()
    }catch(e){fail(e)}
  }
  const editBrand=(b:Brand)=>{profileSet(b);open('edit')}
  const saveBrand=async()=>{
    lock(true)
    try{
      const next=await api.saveBrand(profile)
      switchComposer(next.brand.id)
      setView(next);localStorage.brandId=next.brand.id;close();notify('Brand profile saved on this '+device+'.')
    }catch(e){fail(e)}finally{lock(false)}
  }
  const useFlow=(f:{ids:string[],name:string,hint?:string})=>{
    const plan=f.ids.map(id=>({skill:skills.find(s=>s.id===id)!}))
    if(plan.some(t=>!t.skill)){alert('This workflow is missing a skill.');return}
    title(f.name);setTeam(plan)
    if(f.hint&&(!brief.trim()||workflows.some(w=>w.hint===brief)))write(f.hint)
    close();scrollTop();focus()
  }
  const changeTeam=(next:Task[])=>{
    const f=workflows.find(w=>w.ids.join('/')===next.map(t=>t.skill.id).join('/'))
    title(f?.name||'');setTeam(next)
  }
  const add=(skill:Skill)=>{
    if(team.some(t=>t.skill.id===skill.id))return
    changeTeam([...team,{skill}]);inspect(null)
  }
  const start=async(confirmed=false)=>{
    if(blocked||!brief.trim())return
    if(loadingSelected){selectProvider(null,'Unsloth Studio');return}
    const missing=routes.findIndex(t=>!runnable(t))
    if(missing>=0){selectProvider(team[missing]?.target?missing:null);return}
    if(remote&&tasks.length>1&&!confirmed){open('confirm');return}
    lock(true);close()
    try{
      await api.send({brandId:v.brand.id!,text:brief.trim(),name:flowTitle,skills:tasks.map(t=>t.skill.id),targets:routes as Target[],cloudConfirmed:remote&&!local&&(tasks.length===1||confirmed),localOnly:local})
      setTeam([]);write('');title('')
    }catch(e){fail(e)}finally{lock(false)}
  }
  const sendMessage=async()=>{
    if(blocked||!text.trim()||(!chatting&&team.length))return
    if(loadingSelected){selectProvider(null,'Unsloth Studio');return}
    if(!defaultTarget||!runnable(defaultTarget)){selectProvider();return}
    lock(true);close()
    try{
      await api.send({id:v.id,brandId:v.brand.id!,text:text.trim(),conversation:true,history:includeHistory,
        targets:[defaultTarget],cloudConfirmed:remote&&!local,localOnly:local})
      updateText('');focus()
    }catch(e){fail(e)}finally{lock(false)}
  }
  const reuse=async()=>{
    const tasks=v.project!.steps.filter(s=>s.id!==general.id).map(s=>({skill:skills.find(c=>c.id===s.id)!})).filter(t=>t.skill)
    await go();write(v.messages[0].text);title(v.project!.name);setTeam(tasks)
    notify('Brief restored. Check the current brand and models before running.');focus()
  }
  const attach=async(file?:File)=>{
    if(!file)return
    if(file.size>80000||!/[.](csv|md|txt|json)$/i.test(file.name)){alert('Use a .txt, .md, .csv or .json file under 80 KB.');return}
    const next=text+'\n\n'+file.name+'\n'+await file.text()
    if(next.length>20000){alert('The full brief must fit in 20,000 characters.');return}
    alert('');updateText(next);focus()
  }
  const myFlows='My workflows'
  const showFlows=category==='All'||category===myFlows
  const flowQuery=modal==='library'?q.trim().toLowerCase():''
  const matchingFlows=(v.suggestedWorkflows??[]).flatMap(({ids,count})=>{
    const names=ids.map(id=>skills.find(s=>s.id===id)?.title)
    const name=names.join(' → ')
    if(names.some(n=>!n)||!name.toLowerCase().includes(flowQuery))return []
    return [{ids,count,name}]
  })
  const setHidden=async(ids?:string[])=>{
    if(blocked||!active)return
    lock(true)
    try{
      const updated=await (ids?api.hideWorkflow(active,ids):api.resetHiddenWorkflows(active))
      setView(prev=>prev?.brand.id===active?{...prev,suggestedWorkflows:updated,
        hiddenWorkflowCount:ids?prev.hiddenWorkflowCount+1:0}:prev)
      notify(ids?'Hidden. Restore it in the skill library.':'Workflows restored.')
    }catch(e){fail(e)}finally{lock(false)}
  }
  const shortcuts=(compact=false)=><div className="flowList">
    {matchingFlows.slice(0,compact?2:undefined).map(({ids,name,count})=>{
      const action=team.length?'Replace steps':'Use workflow'
      return <div key={ids.join('/')} className="learnedFlow">
        <button className="useFlow" disabled={blocked} aria-label={action+' · '+name}
          title="Load these steps with your current model. Your brief stays in place."
          onClick={()=>useFlow({ids,name:name.length<=90?name:ids.length+' steps · '+name.split(' → ').at(-1)})}>
          <span className="tile"><Workflow/></span>
          <span className="route"><b>{name}</b><small>Used in {count} completed projects</small></span>
          <span className="action flex"><span>{action}</span><ArrowUpRight/></span>
        </button>
        <button className="icon hideFlow" disabled={blocked} aria-label={'Hide workflow · '+name}
          title="Hide this workflow" onClick={()=>setHidden(ids)}><X/></button>
      </div>
    })}
  </div>
  const found=skills.filter(s=>(category==='All'||category===s.category)&&[s.title,s.description,s.author,s.id].join(' ').toLowerCase().includes(q.toLowerCase()))
  const visibleChats=v.chats.filter(c=>(c.workflow+' '+c.title).toLowerCase().includes(q.toLowerCase()))
  const artwork=!!v.id&&design?.id===v.id
  const prepared=v.messages.findLast(m=>m.role==='assistant'&&m.state==='done'&&m.text.trim())
  const showArt=(reply='')=>{
    if(!v.id||!prepared)return
    panel({id:v.id,offer:{text:reply}})
    if(innerWidth<1340)toggle(false)
  }
  const revise=(prompt:string)=>{
    const original=messages[v.id!]||''
    if(original.length+prompt.length>20000){notify('Shorten the unsent message first.');return}
    remember(before=>({...before,[v.id!]:prompt+original}))
    if(!v.project?.conversation)discuss(true)
    if(innerWidth<960)panel(undefined)
    focus()
  }
  const designBrief='Create a social post. Give me only three short lines labelled Headline (up to 60 characters), Body (up to 120) and CTA (up to 24). Use these notes:\n\n'
  const currentProvider=providers.find(p=>p.id===defaultTarget?.id)
  const projectList=(all=false)=><div className="projects">{(all?visibleChats:v.chats.slice(0,4)).map(c=><button key={c.id} onClick={()=>go(c.id)} disabled={blocked}>
    <span className="tile">{c.conversation?<MessageCircle/>:<FileText/>}</span><div><b className="cut">{c.title}</b><small>{c.workflow} · {stamp(c.changed)}</small></div>
    <span className="state">{c.approved?'Approved':c.state==='done'?c.conversation?'Saved':'For review':status[c.state]}</span><ChevronRight/>
  </button>)}</div>
  const remove=async()=>{
    if(!await api.remove(v.id!,v.brand.id!))return
    working.current.delete(v.id!)
    remember(before=>{const next={...before};delete next[v.id!];return next})
    await go()
  }
  const plan=team.length?<div className="chain flex">
    {team.map((t,i)=><React.Fragment key={t.skill.id}>{i!==0&&<ArrowRight/>}<button onClick={()=>open('steps')}><i>{i+1}</i>{t.skill.title}</button></React.Fragment>)}
    <button aria-label="Configure agents" className="tune" onClick={()=>open('steps')}><SlidersHorizontal/></button>
  </div>:null
  const composer=<div className={'composer'+(chatting?' followup':'')}>
    {!chatting&&plan}
    <textarea aria-label={chatting?'Message':'Project brief'} rows={chatting?1:3} maxLength={20000} value={text}
      readOnly={pending} onChange={e=>updateText(e.target.value)} ref={input}
      placeholder={chatting?discussion?'Ask about this draft or suggest a change…':'Reply to Scabera…':team.length?'Describe the work your agents should deliver…':'Ask a marketing question, brainstorm ideas, or start a project…'}
      onKeyDown={e=>{
        if(e.key!=='Enter'||e.shiftKey||e.altKey||e.nativeEvent.isComposing)return
        if(!chatting&&shortcut(e)){e.preventDefault();start();return}
        if(chatting||!team.length){e.preventDefault();sendMessage()}
      }}/>
    {remote&&tasks.length===1&&<div className="cloudLine" role="status"><Cloud/>{providers.find(p=>p.id===routes[0]?.id)?.name} · Includes brand profile{includeHistory?(discussion?', draft and chat': ' and chat history'):''} · Charges may apply</div>}
    <div className="toolbar flex">
      <input hidden ref={upload} type="file" accept=".txt,.md,.csv,.json" onChange={e=>{attach(e.target.files?.[0]).catch(fail);e.target.value=''}}/>
      <button className="icon" aria-label="Attach text file" disabled={pending} title="Insert text, CSV, Markdown or JSON" onClick={()=>upload.current?.click()}><Paperclip/></button>
      {chatting?<button className="chatContext" aria-pressed={includeHistory} disabled={blocked}
        title={includeHistory?'Include recent exchanges'+(discussion?', original brief and saved draft':'')+'. The original brand profile is always included.':'Send only this message and the original brand profile.'}
        onClick={()=>exclude(prev=>{const next=new Set(prev);if(includeHistory)next.add(v.id!);else next.delete(v.id!);return next})}>
        <MessagesSquare/>{includeHistory?'Context on':'Context off'}
      </button>:<button className="soft" onClick={()=>open('library')}><Plus/>Add skill</button>}
      {!chatting&&!team.length&&<button className="soft artStart" aria-label="Create social post" title="Start a social design" disabled={blocked}
        onClick={()=>{
          if(!brief.startsWith(designBrief)){
            if(brief.length+designBrief.length>20000){notify('Shorten the brief first.');return}
            write(designBrief+brief)
          }
          focus()
        }}><PanelsTopLeft/><span>Design</span></button>}
      <button className="model" disabled={blocked} title={currentProvider?.name} onClick={()=>selectProvider()}>{currentProvider?.local?<Monitor/>:currentProvider?<Cloud/>:<Cpu/>}<span className="cut">{labelFor(providers,defaultTarget)}</span><ChevronDown/></button>
      {!chatting&&<button className={team.length?'dark':'soft'} aria-label="Run project" title={'Create a draft for review ('+modifier+' + Enter)'} disabled={blocked||loadingSelected||!text.trim()} onClick={()=>start()}>{team.length?<>Run <ArrowUp/></>:<>Run project</>}</button>}
      {(chatting||!team.length)&&(v.busy?<button className="dark" aria-label="Stop reply" onClick={()=>api.stop()}><Square size={13} fill="currentColor"/>Stop</button>:
        <button className="dark" aria-label="Send message" title="Chat with Scabera (Enter). Shift + Enter for a new line." disabled={blocked||loadingSelected||!text.trim()} onClick={()=>sendMessage()}>{chatting?'Send':'Chat'} <ArrowUp/></button>)}
    </div>
  </div>
  const names={pipeline:'B2B pipeline',license:'About & license',backup:'History & backups',models:step===null?'Models & usage':'Model for '+team[step]?.skill.title,brands:'Brand workspaces',edit:profile.id?'Brand profile':'New brand',library:'Skill library',steps:'Your agents',confirm:'Review cloud requests',projects:'Project history'}
  const alertBox=error&&<div className="alert flex" role="alert">{error}<button className="icon" aria-label="Dismiss" onClick={()=>alert('')}><X/></button></div>
  return <div className="studio">
    {side&&<><div className="shade" onClick={()=>toggle(false)}/><aside>
      <div className="brand drag"><span className="hat"><img alt="" src="./marketing.png"/></span><div><b>Scabera</b><small>Marketing</small></div><button className="icon" aria-label="Collapse sidebar" onClick={()=>toggle(false)}><PanelLeft/></button></div>
      <button className="workspace" onClick={()=>open('brands')} disabled={blocked||!!v.id}><span>{v.brand.name[0].toUpperCase()}</span><b className="cut">{v.brand.name}</b><ChevronsUpDown/></button>
      <nav>
        <button className={!v.id?'active':''} onClick={()=>v.id?go():focus()} disabled={blocked}><LayoutGrid/>Studio</button>
        <button onClick={()=>open('projects')} disabled={blocked}><FolderOpen/>Projects</button>
        <button onClick={()=>open('pipeline')} disabled={blocked||!!v.id}><ChartColumn/>B2B pipeline</button>
        <button onClick={()=>open('library')} disabled={!!v.id}><Boxes/>Skill library<small>{skills.length}</small></button>
        <button onClick={()=>editBrand(v.brand)} disabled={!!v.id}><BookOpen/>Brand profile</button>
      </nav>
      <div className="recent">
        <h4>Recent</h4>
        {!v.chats.length&&<p>Your chats and projects will appear here.</p>}
        {v.chats.slice(0,16).map(c=><button className={v.id===c.id?'active':''} key={c.id} disabled={blocked} onClick={()=>go(c.id)}>{c.conversation?<MessageCircle/>:<FileText/>}<span className="cut">{c.title}</span></button>)}
      </div>
      <div className="sideEnd">
        {unsloth&&<button aria-label="Unsloth models" title={unsloth.runtime?.name} onClick={()=>selectProvider(null,unsloth.name)} disabled={blocked}>
          <HardDrive/>Unsloth<small className="diskLabel">{localCaption(unsloth)}</small>
        </button>}
        <button onClick={()=>selectProvider()} disabled={blocked}><Cpu/>Models & usage<ChevronRight/></button>
        {v.protectedHistory&&<button disabled={blocked} onClick={()=>open('backup')}><FolderOpen/>History & backups</button>}
        <button className="local" aria-pressed={local} disabled={blocked||providers.some(p=>!p.local&&(p.checking||p.refreshingUsage))} onClick={()=>alwaysLocal(!local)}><ShieldCheck/>Local only<span className="switch"/></button>
      </div>
    </aside></>}
    <main className={artwork?'withDesign':''}>
      <header className="drag flex">
        {!side&&<button className="icon" aria-label="Show sidebar" onClick={()=>toggle(true)}><PanelLeft/></button>}
        <span className="cut">{v.brand.name}</span><ChevronRight/><b>{chatting?discussion?'Draft chat':'Chat':v.id?'Project':'Studio'}</b>
        <button className="location" aria-label="Open model settings" disabled={blocked} onClick={()=>selectProvider()}>{local?<><i/>Local only</>:<Cloud/>}</button>
        {v.id&&prepared&&<button className="artTab" aria-pressed={artwork} disabled={editing} onClick={()=>artwork?panel(undefined):showArt()}>
          <PanelsTopLeft/>Design</button>}
        <ThemeToggle/>
        <LicenseButton open={()=>open('license')}/>
      </header>
      <div className="workArea">
      <section ref={content} className="surface">
        {!modal&&alertBox}
        {chatting?<Conversation design={showArt} designing={artwork} key={v.id} v={v} blocked={blocked} back={()=>{discuss(false);scrollTop()}}
          newChat={async()=>{await go();focus()}} remove={remove} notify={notify}
          suggest={reply=>{suggest(reply);discuss(false);edit(true);scrollTop()}}>
          {composer}
        </Conversation>:v.project?<Run design={showArt} designing={artwork} v={v} key={v.id} suggestion={suggestion} discuss={()=>{notify('');suggest(undefined);discuss(true);focus()}} editing={editing} edit={edit} saving={pending} lock={lock} notify={notify} back={()=>go()} reuse={reuse}
          remove={remove}
          save={p=>setView(prev=>prev&&prev.id===v.id?{...prev,project:p,chats:prev.chats.map(c=>c.id===v.id?{...c,approved:p.approved}:c)}:prev)}/>:
        <div className="home">
          <h1>What are we creating?</h1>
          {!defaultTarget&&providers.some(p=>p.local)&&providers.filter(p=>p.local).every(p=>p.checked&&!p.checking)&&<div className="setupHint" role="status">{local&&!hasLocalModel(providers)?
            <>Connect a local model or use a subscription. <button className="link" onClick={()=>selectProvider()}>Set up a model</button></>:
            <>Choose a model for your chat or project. <button className="link" onClick={()=>selectProvider()}>Open models</button></>}</div>}
          {composer}
          {!!matchingFlows.length&&<section className="myFlows" aria-label="My workflows">
            <div className="flex between"><h2>My workflows</h2>
              <button className="link" onClick={()=>{open('library');cat(myFlows)}}>Manage <ArrowRight/></button></div>
            {shortcuts(true)}
          </section>}
          <div className="sectionTitle flex between"><h2>Start with a workflow</h2>{!side&&<button className="link pipelineEntry" disabled={blocked} onClick={()=>open('pipeline')}><ChartColumn/>B2B pipeline</button>}<button className="link" onClick={()=>open('steps')}><Workflow/>Build your own</button></div>
          <div className="cards">
            {workflows.map((f,i)=><button key={f.name} className="card" title={f.description} onClick={()=>useFlow(f)}>
              <Print index={i}/><div><b>{f.name}</b><ArrowUpRight/><small>{f.ids.length} agents</small></div>
            </button>)}
          </div>
          {v.chats.length?<><div className="sectionTitle flex between"><h2>Recent chats and projects</h2><button className="link" onClick={()=>open('projects')}>View all <ArrowRight/></button></div>{projectList()}</>:
            <div className="onboard flex"><span className="tile"><BookOpen/></span><div><b>{v.brand.offer||v.brand.voice?'Review your brand profile':'Make every draft sound like you'}</b><small>Save your audience, voice and approved claims for every agent.</small></div>
              <button className="link" onClick={()=>editBrand(v.brand)}>{v.brand.offer||v.brand.voice?'Edit profile':'Set up brand'}<ArrowRight/></button></div>}
        </div>}
      </section>
      {artwork&&v.id&&v.project&&design&&<Creative key={v.id} brand={v.project.brand.name} brandId={v.brand.id!} id={v.id}
        prompt={v.messages[0]?.text||''} offer={design.offer} initial={design.offer.text||v.project.draft||prepared?.text||''}
        working={working.current} close={()=>panel(undefined)} revise={revise}
        canAsk={!blocked&&(!!v.project.conversation||v.messages[v.project.steps.length]?.state==='done')}/>}
      </div>
    </main>
    {notice&&<div role="status" className="toast">{notice}</div>}
    {modal&&<Modal key={modal} title={names[modal]} wide={modal==='library'||modal==='steps'} close={()=>modal==='models'&&step!==null?open('steps'):close()}>
      {alertBox}
      {modal==='license'&&<LicensePanel/>}
      {modal==='backup'&&<HistoryBackup backup={api.backup} legacy={!!v.legacyHistory}/>}
      {modal==='models'&&<ModelPicker initial={q} step={step!==null} local={local} unlock={()=>alwaysLocal(!local)} providers={providers} blocked={blocked} chosen={step===null?defaultTarget:team[step]?.target} select={choose}/>}
      {modal==='brands'&&<><div className="dialogScroll">{v.brands.map(b=><button key={b.id} className="option" onClick={()=>go(undefined,b.id)} aria-pressed={b.id===active}><BriefcaseBusiness/>{b.name}{b.id===active&&<Check/>}</button>)}</div>
        <div className="dialogFoot"><button className="dark" onClick={()=>editBrand(blank)}><Plus/>New brand</button></div></>}
      {modal==='edit'&&<><div className="dialogScroll fields"><p>Saved on this {device}. Agents receive a snapshot when you run a project.</p>
        {brandFields.map(([key,label,placeholder,limit])=><label key={key}>{label}{key==='name'?<input data-focus value={profile.name} placeholder={placeholder} maxLength={limit} onChange={e=>profileSet({...profile,name:e.target.value})}/>:<textarea rows={2} placeholder={placeholder} maxLength={limit} value={profile[key]} onChange={e=>profileSet({...profile,[key]:e.target.value})}/>}</label>)}</div>
        <div className="dialogFoot flex between"><button onClick={close}>Cancel</button><button className="dark" disabled={!profile.name.trim()||pending} onClick={saveBrand}>Save brand</button></div></>}
      {modal==='pipeline'&&<Pipeline cache={boards.current} brand={v.brand.id!} hasBrief={!!brief.trim()} hasTeam={!!team.length} prepare={(name,ids,body)=>{
        const next=[brief.trimEnd(),body].filter(Boolean).join('\n\n')
        if(next.length>20000){alert('Shorten the existing brief or the evidence to fit 20,000 characters.');return}
        if(ids.some(id=>!skills.some(s=>s.id===id))){alert('This workflow is missing a skill.');return}
        useFlow({name,ids});write(next)
      }}/>}
      {modal==='projects'&&<><SearchBox value={q} change={filter} placeholder="Search projects"/><div className="dialogScroll">{visibleChats.length?projectList(true):<p>{q?'No matching projects.':'Your chats and projects will appear here.'}</p>}</div></>}
      {modal==='library'&&<>
        {detail?<div className="dialogScroll skillInfo"><button className="link" onClick={()=>inspect(null)}>Back to skills</button><h2>{detail.title}</h2><p>{detail.description}</p><p className="verbatim">{detail.instructions}</p><small>Adapted from {detail.author} · {detail.license}</small><p className="source">{detail.source}</p>
          <button className="soft" onClick={()=>api.copy(detail.source)}><Clipboard/>Copy GitHub URL</button></div>:<>
          <SearchBox placeholder="Find a skill, topic or author" value={q} change={filter}/>
          <div className="categories flex">{['All',myFlows,...new Set(skills.map(s=>s.category))].map(c=><button key={c} aria-pressed={category===c} onClick={()=>cat(c)}>{c}</button>)}</div>
          <div className="dialogScroll skillset" key={category}>
            {showFlows&&<>
              {(category===myFlows||!!v.hiddenWorkflowCount||!!matchingFlows.length)&&<div className="flowHelp">
                Finish three projects with the same skills in the same order to get a shortcut here. Only the steps are reused, within this brand.
                {!!v.hiddenWorkflowCount&&<button className="link" disabled={blocked} onClick={()=>setHidden()}>Restore hidden workflows</button>}
              </div>}
              {!!matchingFlows.length&&shortcuts()}
              {category===myFlows&&!matchingFlows.length&&q.trim()&&<p>No workflows match your search.</p>}
            </>}
            {found.map(s=>{
            const added=team.some(t=>t.skill.id===s.id)
            return <div key={s.id} className="skillLine"><button onClick={()=>inspect(s)}><b>{s.title} <ChevronRight/></b><small>{s.description}</small></button>
              <button aria-label={(added?'Remove ':'Add ')+s.title} className={added?'on':'soft'} disabled={!added&&team.length===6} onClick={()=>added?changeTeam(team.filter(t=>t.skill.id!==s.id)):add(s)}>{added?<Check/>:<Plus/>}</button></div>
          })}{!found.length&&category!==myFlows&&!(showFlows&&matchingFlows.length)&&<p>No skills match your search.</p>}</div>
        </>}
        <div className="dialogFoot flex between"><span>{team.length} of 6 agents selected</span>
          {detail?<button className="dark" disabled={team.length===6||team.some(t=>t.skill.id===detail.id)} onClick={()=>add(detail)}>Add to workflow</button>:
          <button className="dark" onClick={()=>open('steps')} disabled={!team.length}>Review agents <ArrowRight/></button>}</div>
      </>}
      {modal==='steps'&&<>
        <div className="dialogScroll"><p>Agents run in order. Each receives the brief, brand profile and earlier drafts. The last agent prepares the final document.</p>
        {team.map((t,i)=><div className="stepLine" key={t.skill.id}><i>{i+1}</i><div><b>{t.skill.title}</b><small>{t.skill.description}</small>
          <button className="link" onClick={()=>selectProvider(i)}><Cpu/>{labelFor(providers,t.target??defaultTarget)}{!t.target?' · Default':''}<ChevronDown/></button>
          {t.target&&<button onClick={()=>setTeam(team.map((task,j)=>i===j?{skill:t.skill}:task))}>Reset</button>}</div>
          {[-1,1].map(n=><button className="icon" key={n} aria-label={(n<0?'Move up ':'Move down ')+t.skill.title} disabled={!team[i+n]} onClick={()=>{const list=[...team];list[i]=list[i+n];list[i+n]=t;changeTeam(list)}}>{n<0?<ArrowUp/>:<ArrowDown/>}</button>)}
          <button className="icon" aria-label={'Remove '+t.skill.title} onClick={()=>changeTeam(team.filter(s=>s!==t))}><X/></button></div>)}
        <button className="soft" onClick={()=>open('library')} disabled={team.length===6}><Plus/>Add skill</button></div>
        <div className="dialogFoot flex between"><span>{team.length} of 6 agents</span><button className="dark" onClick={()=>{close();focus()}}>Done</button></div>
      </>}
      {modal==='confirm'&&<><div className="dialogScroll"><p>Each cloud step sends the brief, attached text, {v.brand.name} profile and prior agents’ drafts to its provider. This can include local output. Account limits and overage charges may apply.</p>
        {tasks.map((t,i)=>{const p=providers.find(p=>p.id===routes[i]!.id)!;return <p key={i}><b>{i+1}. {t.skill.title} · {p.local?'Local':'Cloud'}</b><br/>{p.name} · {modelLabel(p,routes[i]!.model)}</p>})}
        <details><summary>Review brief and brand</summary><p className="verbatim">{brief}</p>{brandFields.map(([k,label])=><p key={k}><b>{label}</b> {v.brand[k]}</p>)}</details></div>
        <div className="dialogFoot flex between"><button data-focus onClick={close}>Cancel</button><button className="dark" disabled={pending} onClick={()=>start(true)}>Confirm & run</button></div></>}
    </Modal>}
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
