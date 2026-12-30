import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight} from 'lucide-react'
import './usage.css'

type Meter={key?:string,label:string,used:number,checked:number,resetsAt?:number}
export type UsageProvider={status?:string,id:string,name:string,installed:boolean,local:boolean,checked:number,checking?:boolean,
  meters:Meter[],models:unknown[],canRefreshUsage?:boolean,refreshingUsage?:boolean}

export function currentMeters(p:UsageProvider,now:number){
  return p.meters.filter(m=>m.resetsAt==null||m.resetsAt>now)
}
const resetTime=(t:number)=>new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const checkedTime=(t:number)=>new Date(t).toDateString()===new Date().toDateString()?new Date(t).toLocaleTimeString('en-GB'):resetTime(t)
export function percent(value:number,rounded=Math.round(value)){
  if(value>0&&value<1)return '<1%'
  if(value<100&&value>99)return '>99%'
  return rounded+'%'
}

// Only providers explicitly checked in this session support background reads.
// Keep model discovery and inference entirely separate from these reads.
export function useUsageRefresh(providers:UsageProvider[],open:boolean,blocked:boolean){
  const [,tick]=useState(0)
  const now=Date.now()
  const ref=useRef(providers)
  ref.current=providers
  const next=providers.reduce((time,p)=>currentMeters(p,now).reduce((t,m)=>Math.min(t,m.resetsAt??Infinity),time),Infinity)
  useEffect(()=>{
    function resume(){
      tick(n=>n+1)
      if(!open||blocked||document.hidden)return
      for(const p of ref.current){
        if(!p.canRefreshUsage||p.checking||p.refreshingUsage)continue
        void window.relay.refreshUsage(p.id).catch(()=>{})
      }
    }
    const timer=open&&!blocked?window.setInterval(resume,60000):undefined
    window.addEventListener('focus',resume)
    document.addEventListener('visibilitychange',resume)
    if(open&&!blocked)resume()
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('focus',resume)
      document.removeEventListener('visibilitychange',resume)
    }
  },[open,blocked])
  useEffect(()=>{
    if(!Number.isFinite(next)||next-Date.now()>2147483000)return
    const timer=window.setTimeout(()=>{
      tick(n=>n+1)
      if(!open||blocked||document.hidden)return
      for(const p of ref.current){
        if(p.canRefreshUsage&&p.meters.some(m=>m.resetsAt===next))void window.relay.refreshUsage(p.id).catch(()=>{})
      }
    },Math.max(0,next-Date.now()+100))
    return ()=>clearTimeout(timer)
  },[next,open,blocked])
  return now
}
export function UsageMeters({p,now,empty}:{p:UsageProvider,now:number,empty?:string}){
  const rows=currentMeters(p,now)
  const waiting=p.checking||p.refreshingUsage
  const [unavailable,fail]=useState(false)
  const otherBilling=p.id==='claude'&&!!p.models.length&&!!p.status&&!p.status.startsWith('Claude subscription')
  const dashboard=p.id==='claude'&&!otherBilling?window.relay.openClaudeUsage:undefined
  const hint=otherBilling?p.status! : p.id==='claude'&&p.checked&&p.models.length?'No current reading. Claude may report limits with a reply. Checking sign-in does not update usage.':
    p.id==='mistral'&&p.checked&&p.models.length?'Vibe does not report plan limits.':
    p.canRefreshUsage?'No current limit reported. Refresh to try again.':empty
  return <>
    {waiting&&!p.local&&<p className="note usageStatus" role="status">{p.checking?'Checking connection…':'Refreshing limits…'}</p>}
    {!!rows.length&&p.id==='google'&&<p className="note usageStatus">Antigravity plan · Includes its own partner model limits.</p>}
    {rows.map(m=><div className="meter" key={m.key||m.label}>
      <div className="quotaLine"><span>{m.label}</span>
        <span className="quotaValue" title={(100-m.used).toFixed(2)+'% left · '+m.used.toFixed(2)+'% used'}>
          <b>{percent(100-m.used)} left</b> · {percent(m.used,100-Math.round(100-m.used))} used
        </span>
      </div>
      <progress aria-label={m.label+' remaining'} value={100-m.used} max={100}/>
      <div className="quotaLine quotaTime"><small>{m.resetsAt?'Resets '+resetTime(m.resetsAt):'No reset reported'}</small>
        <small title={new Date(m.checked).toLocaleString()}>{p.id==='claude'?'Last reported':'Checked'} {checkedTime(m.checked)}</small></div>
    </div>)}
    {!waiting&&hint&&!rows.length&&<p className="note usageStatus">{hint}</p>}
    {dashboard&&<div className="claudeUsage">
      <button className="link" title="Open the usage page for the Claude account signed in to your browser" onClick={async()=>{
        fail(false)
        try{await dashboard()}catch{fail(true)}
      }}>Open Claude usage <ArrowUpRight size={14} aria-hidden="true"/></button>
      {unavailable&&<span role="alert">Couldn’t open the browser. Type /usage in Claude Code.</span>}
    </div>}
  </>
}
