import {PanelsTopLeft} from 'lucide-react'
import React,{useEffect,useLayoutEffect,useRef} from 'react'
import {ArrowDown,ArrowLeft,Copy,FilePenLine,MessageSquarePlus,Trash2} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {api,providerName,View,short,status,err,clock} from './studio-types'
import {RequestProgress,RequestTimes} from './request-progress'
import {modelLabel} from './local-models'

type Props={design:(reply:string)=>void,designing:boolean,
  v:View,back:()=>void,newChat:()=>void,remove:()=>void,suggest:(text:string)=>void,
  notify:(text:string)=>void,children:React.ReactNode,blocked:boolean
}

export function Conversation({design,designing,v,back,newChat,remove,suggest,notify,children,blocked}:Props){
  const project=v.project!
  const discussion=!project.conversation
  const draft=discussion?project.draft??v.messages[project.steps.length].text:''
  const rows=discussion?v.messages.slice(1+project.steps.length):v.messages
  const title=discussion?project.name:v.messages[0]?.text.trim().split(/\r?\n/,1)[0].slice(0,200)||v.chats.find(c=>c.id===v.id)?.title
  const scroll=useRef<HTMLDivElement>(null)
  const follow=useRef(true)
  const latest=rows.at(-1)
  const jump=()=>{const el=scroll.current;if(el){el.scrollTop=el.scrollHeight;follow.current=true}}
  useLayoutEffect(()=>{if(follow.current)jump()},[latest?.text,latest?.state,rows.length])
  useEffect(()=>{
    const el=scroll.current!
    const observer=new ResizeObserver(()=>{if(follow.current)jump()})
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  return <section className="conversation" aria-label="Conversation">
    <div className="chatHead flex">
      {discussion&&<button className="link" disabled={blocked} onClick={back}><ArrowLeft/>Back to project</button>}
      <b className="cut" title={title}>{title}</b>
      <button className="soft" disabled={blocked} onClick={newChat}><MessageSquarePlus/>New chat</button>
      {!discussion&&<button className="icon" aria-label="Delete chat" disabled={blocked} onClick={remove}><Trash2/></button>}
    </div>
    <div ref={scroll} className="transcript" role="log" aria-label="Messages" tabIndex={0}
      onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<70;el.classList.toggle('scrolled',!follow.current)}}>
      <div className="chatWidth">
        {discussion&&<details className="draftContext">
          <summary>Draft · Version {project.revision}{project.approved?' · Approved':''}</summary>
          <p className="verbatim">{draft}</p>
        </details>}
        {discussion&&!rows.length&&<div className="chatIntro"><h2>What would you like to change?</h2>
          <p>Ask for a second opinion or a rewrite. Your saved draft stays intact until you save an edit.</p>
        </div>}
        {rows.map(m=>{
          if(m.role==='user')return <article className="turn user" key={m.id} aria-label="You"><p className="verbatim">{m.text}</p></article>
          const provider=v.providers.find(p=>p.id===m.provider)
          const trace=m.stats.trace
          const state=trace.at(-1)?.state||m.state
          return <article className="turn assistant" key={m.id} aria-label="Marketing assistant">
            <div className="chatByline flex"><b>Scabera</b><span className="cut">{providerName(v.providers,m.provider)} · {short(modelLabel(provider,m.model))}</span></div>
            {m.text&&<div className="result"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{img:()=>null,a:({children,href})=><span title={href}>{children}</span>}}>{m.text}</Markdown></div>}
            {m.state==='pending'&&<RequestProgress trace={trace}/>}
            {m.error&&<p role="alert" className="alert">{m.error}</p>}
            {m.state!=='pending'&&<div className="chatActions flex">
              {!!m.text&&<button className="icon" title="Copy reply" aria-label="Copy reply" onClick={async()=>{try{await api.copy(m.text);notify('Reply copied.')}catch(e){notify(err(e))}}}><Copy/></button>}
              {m.state==='done'&&m.text&&<button className="link artMake" onClick={()=>design(m.text)}>
                <PanelsTopLeft/>{designing?'Use this copy':'Create design'}</button>}
              {discussion&&m.state==='done'&&m.text.length<=250000&&<button className="link" disabled={blocked} onClick={()=>suggest(m.text)}><FilePenLine/>Review as draft</button>}
              <details><summary>{status[state]||state} · Activity</summary>
                <small>{m.stats.contextCount??0} earlier chat messages used</small>
                <RequestTimes trace={trace}/>
                {trace.map((t,i)=><small key={i}>{clock(t.at)} · {status[t.state]||t.state}</small>)}
              </details>
            </div>}
          </article>
        })}
      </div>
    </div>
    <div className="chatFoot chatWidth">
      <button className="jump soft" title="Latest message" aria-label="Latest message" onClick={jump}><ArrowDown/></button>
      {children}
    </div>
  </section>
}
