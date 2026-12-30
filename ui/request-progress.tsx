import React,{useEffect,useState} from 'react'
import {Check,Clock3,LoaderCircle} from 'lucide-react'
import './request-progress.css'

type Event={state:string,at:number}
type Props={trace?:Event[],handoff?:string}
function elapsed(ms:number){
  const s=Math.floor(Math.max(0,ms)/1000)
  return s>=60?Math.floor(s/60)+'m '+s%60+'s':s+'s'
}

// Only advance on recorded events. A connection alone says nothing about model progress.
export function RequestProgress({trace=[],handoff}:Props){
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[])
  const last=trace.at(-1)
  if(!last)return null
  const queue=last.state==='queued',stream=last.state==='streaming',working=last.state==='processing'
  const step=queue?0:stream?2:1
  const ms=now-last.at
  const detail=queue?(handoff?'Waiting for '+handoff+' to finish.':'This request is waiting in line.'):
    working?'The model has started processing. No reply text has arrived yet.':
    'Request sent. Waiting for the model to respond.'
  const phases=['Queued',working?'Processing':'Requested','Receiving text']
  return <div className={'requestProgress'+(stream?' receiving':'')}>
    <div className="requestPhases" aria-label="Request progress">
      {phases.map((label,i)=>{
        const Icon=i<step?Check:i>step||queue?Clock3:LoaderCircle
        return <span key={i} aria-current={i===step?'step':undefined} className={i<step?'past':''}>
          <Icon aria-hidden="true" size={14} className={i===step&&!queue?'spin':''}/>{label}
        </span>
      })}
      <time aria-live="off" title="Time in the current step">{elapsed(ms)}</time>
    </div>
    <div role="status">{!stream&&<div>{detail}</div>}
      {!stream&&!queue&&ms>=20000&&<div className="longWait">Still waiting for the first text. You can stop this run and try a smaller model.</div>}
    </div>
  </div>
}

export function RequestTimes({trace=[]}:Props){
  const start=trace.find(t=>t.state==='running'),first=trace.find(t=>t.state==='streaming')
  if(!start||!first)return null
  const queued=start.at-trace[0].at
  const interval=(ms:number)=>ms<1000?'<1s':elapsed(ms)
  return <p className="requestTimes">{queued>=1000?'In queue '+interval(queued)+' · ':''}First text {interval(first.at-start.at)} after request</p>
}
