import React,{useState,useRef,useMemo} from 'react'
import {ArrowRight,ArrowLeft,Check,Clipboard,FileUp,SlidersHorizontal,ShieldCheck,ChevronRight,RotateCcw} from 'lucide-react'
import {analyze,checklist,briefFor,decision,money,roles,sample,sampleDate,stateOf,sum,template,titleOf,tracks,type Options,type Opportunity,type Campaign,type Mode} from './pipeline'
import {api} from './studio-types'
import './pipeline.css'

export type Board={csv:string,options:Options,mode:Mode,index:number}
const dealCount=(n:number)=>n+(n===1?' deal':' deals')
const demo=():Board=>({csv:sample,options:{roles:roles.slice(0,3),date:sampleDate,threshold:21},mode:'buyers',index:0})
const dateNow=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
type Props={cache:Map<string,Board>,brand:string,hasBrief:boolean,hasTeam:boolean,
  prepare:(name:string,ids:string[],text:string)=>void}

export function Pipeline({cache,brand,hasBrief,hasTeam,prepare}:Props){
  const [board,set]=useState<Board>(()=>cache.get(brand)??demo())
  const {options,mode,index,csv}=board
  const report=useMemo(()=>analyze(csv,options),[csv,options])
  const [editor,edit]=useState<'import'|'rules'|'preview'|'checklist'>()
  const [draft,write]=useState(''),[rules,change]=useState(options),[error,fail]=useState(''),[copied,mark]=useState('')
  const [reading,lock]=useState(false)
  const file=useRef<HTMLInputElement>(null),scroll=useRef<HTMLDivElement>(null)
  const tab=tracks[mode],fictional=csv===sample
  const open=report.deals.filter(d=>d.stage==='open')
  const rows=mode==='buyers'?open:mode==='stalled'?open.filter(d=>d.stalled).sort((a,b)=>b.days!-a.days!):report.campaigns
  const item:Campaign|Opportunity|undefined=rows[index]
  const canDraft=!!item&&(!('touches' in item)||!item.hold)
  const text=canDraft?briefFor(mode,item,options,report.excluded,fictional):''
  function show(view?:typeof editor){
    fail('');mark('');edit(view)
    requestAnimationFrame(()=>scroll.current?.scrollTo(0,0))
  }
  function apply(next:Board){
    cache.set(brand,next);set(next)
    show()
  }
  const start=(view:'import'|'rules')=>{
    write(view==='import'&&fictional?'':csv)
    change(view==='import'&&fictional?{...options,date:dateNow()}:options)
    show(view)
  }
  const applyData=()=>{
    try{
      analyze(draft,rules)
      apply({csv:draft,options:rules,index:0,mode:editor==='rules'?mode:'buyers'})
    }catch(e){fail((e as Error).message)}
  }
  async function importFile(f:File){
    lock(true);fail('')
    try{
      if(f.size>1000000)throw Error('Use a UTF-8 CSV or TSV under 1 MB.')
      const data=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
      if(data.length>500000||data.includes('\0'))throw Error('Use plain text with up to 500,000 characters.')
      write(data)
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  const copy=async (value:string,name:string)=>{
    try{await api.copy(value);mark(name);fail('')}catch{fail('Could not copy. Select the text to copy it manually.')}
  }
  const back=<button className="link" disabled={reading} onClick={()=>show()}><ArrowLeft/>Back</button>
  const problem=error&&<p role="alert" className="pipeError">{error}</p>
  if(editor==='rules'||editor==='import')return <>
    <div ref={scroll} className="dialogScroll pipe pipeForm">
      <h3>{editor==='rules'?'Review rules':'Use your own snapshot'}</h3>
      {editor==='import'&&<>
        <p>One row per touch. Repeat the deal ID for the same opportunity. Use fictional or anonymized data you can work with. Account names are used to match holds.</p>
        <div className="flex pipeWrap">
          <button className="soft" disabled={reading} onClick={()=>file.current?.click()}><FileUp/>Choose CSV or TSV</button>
          <input type="file" ref={file} hidden accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={e=>{
            const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void importFile(f)
          }}/>
          <button className="link" onClick={()=>copy(sample,'example')}><Clipboard/>{copied==='example'?'Example copied':'Copy example CSV'}</button>
        </div>
        <textarea aria-label="Pipeline data" disabled={reading} spellCheck={false} placeholder={template} rows={5} value={draft} onChange={e=>{write(e.target.value);fail('')}}/>
        <details><summary>Column guide and example</summary>
          <pre>{sample.split('\n').slice(0,3).join('\n')}</pre>
          <p>Use the header above. Column order can vary. Extra columns are ignored. Only note is optional as a column. Use open, won or lost for stage, a decimal amount and a three-letter currency. Use a single export date.</p>
          <p>Source is the campaign credited in your records. Campaign is the touch on this row. Either may be blank. Use YYYY-MM-DD for the touch date. Signals can be meeting, reply, demo, trial, event, view, click, form or other.</p>
          <p>Role can be blank or one of the roles below. Set confirmed to yes only with evidence. A blank is unconfirmed. Set hold to yes or no on every row. One yes pauses briefs for that entire account. Limit 2,000 records, 400 characters per note.</p>
        </details>
      </>}
      <div className="flex pipeWrap">
        <label>Snapshot date<input aria-label="Snapshot date" type="date" value={rules.date} onChange={e=>change({...rules,date:e.target.value})}/></label>
        <label>Stalled after (days)<input aria-label="Stalled after (days)" type="number" min={1} max={365} value={rules.threshold||''} onChange={e=>change({...rules,threshold:Number(e.target.value)})}/></label>
      </div>
      <p>Only a meeting, reply or demo resets the clock. A deal with no direct contact stays unclassified for inactivity.</p>
      <b>Required buying roles</b>
      <div className="flex pipeWrap">{roles.map(r=><button key={r} className="soft" aria-pressed={rules.roles.includes(r)} onClick={()=>{
        const list=rules.roles.includes(r)?rules.roles.filter(k=>r!==k):[...rules.roles,r]
        change({...rules,roles:list})
      }}>{rules.roles.includes(r)&&<Check/>}{r}</button>)}</div>
      <p>Changes apply only to this snapshot. Any conflicting or invalid opportunity is excluded and listed for review.</p>
      {!fictional&&<button className="link" onClick={()=>{cache.delete(brand);set(demo());show()}}><RotateCcw/>Clear snapshot and return to example</button>}
    </div>
    {problem}
    <div className="dialogFoot flex between">{back}<button className="dark" disabled={reading} onClick={applyData}>{editor==='rules'?'Apply rules':'Review snapshot'}</button></div>
  </>
  if(editor==='checklist')return <>
    <div ref={scroll} className="dialogScroll pipe pipeForm">
      <h3>Buyer checklist</h3>
      <p>These questions use the roles you selected. Gaps come first. The starting text leaves out names, financial details, notes and model replies. Your edits last until you leave this screen.</p>
      <textarea aria-label="Buyer checklist" rows={10} value={draft} onChange={e=>{write(e.target.value);mark('')}}/>
    </div>
    {problem}
    <div className="dialogFoot flex between">{back}<button className="dark" disabled={!draft.trim()} onClick={()=>copy(draft,'checklist')}><Clipboard/>{copied==='checklist'?'Copied':'Copy checklist'}</button></div>
  </>
  if(editor==='preview')return <>
    <div ref={scroll} className="dialogScroll pipe">
      <h3>{tab.name}</h3>
      <p>For internal review. Check claims against the original records before using any draft.</p>
      <p>{tab.ids.join(' → ')}{hasTeam?' · Replaces your current steps.':''}</p>
      <pre className="pipeBrief">{text}</pre>
      <p>Review and edit in Studio before running. The selected model will receive your brief and brand context when you run it.</p>
      {hasBrief&&<p>Your existing brief will be kept above this one.</p>}
      <button className="link" onClick={()=>copy(text,'brief')}><Clipboard/>{copied==='brief'?'Copied':'Copy brief'}</button>
    </div>
    {problem}
    <div className="dialogFoot flex between">{back}<button className="dark" onClick={()=>prepare(tab.name,tab.ids,text)}>{hasBrief?'Append in Studio':'Open in Studio'}<ArrowRight/></button></div>
  </>
  return <>
    <div ref={scroll} className="dialogScroll pipe">
      <div className="flex between pipeWrap pipeTop">
        <span>{fictional?'Fictional example':'Local snapshot'} · {options.date} · {open.length} open</span>
        <div className="flex"><button className="link" onClick={()=>start('rules')}><SlidersHorizontal/>Rules</button>
          <button className="soft" onClick={()=>start('import')}><FileUp/>Import data</button></div>
      </div>
      {(report.duplicates>0||report.excluded>0)&&<details className="pipeCaution"><summary>Excluded deals · {report.excluded} | Duplicate touches skipped · {report.duplicates}</summary>
        {report.issues.map((s,i)=><div key={i}>{s}</div>)}</details>}
      <div className="pipeNav">{(Object.keys(tracks) as Mode[]).map(m=>
        <button key={m} aria-pressed={m===mode} onClick={()=>apply({...board,mode:m,index:0})}>{tracks[m].title}
          <span>{m==='buyers'?open.length:m==='stalled'?open.filter(d=>d.stalled).length:report.campaigns.length}</span></button>)}</div>
      {!item?<p>{mode==='stalled'?'No open opportunities have gone '+options.threshold+' days since a meeting, reply or demo. Deals without any direct contact are excluded.':'No open deals in this snapshot. Review closed results in Campaigns.'}</p>:
      <div className="pipeGrid">
        <div className="pipeList">{rows.map((r,i)=><button key={i} aria-pressed={index===i} onClick={()=>apply({...board,index:i})}>
          <span>{'touches' in r?<><b>{r.account}</b><small>{r.product} · {r.id}</small><em>{mode==='stalled'?r.days+' days · ':''}{stateOf(r)}</em></>:
            <><b>{titleOf(r)}</b><small>{r.currency} · {r.sourced.length} sourced</small><em>{r.assisted.length} assisted</em></>}</span>
          {i===index&&<ChevronRight/>}</button>)}</div>
        <section className="pipeSheet">
          {'touches' in item?<><div className="flex between pipeWrap"><h3>{item.account}</h3><b>{money(item.cents,item.currency)}</b></div>
            <p>{item.product} · {item.days===null?'No direct contact recorded':item.days+' days since last direct contact'}</p>
            <div className="pipeRoles">{options.roles.map(role=>{
              const known=item.known.includes(role)
              return <div key={role} className={known?'known':''}><b>{role}</b><span>{known&&<Check/>}{known?'Confirmed':'Unconfirmed'}</span></div>
            })}</div>
            <div className={'pipeCallout'+(item.hold?' hold':'')}><b>{item.hold?'Account on hold':'Next decision'}</b>{decision(item)}</div>
            <h4>Recorded activity</h4>
            <div className="pipeEvidence">{item.touches.map(t=><div className="pipeTouch" key={t.row}>
              <small>{t.date} · #{t.row}</small><span><b>{t.signal}</b>{t.campaign&&' · '+t.campaign}{t.role&&' · '+t.role}
                {t.note&&<div>{t.note}</div>}</span></div>)}</div>
          </>:<>
            <h3>{titleOf(item)}</h3><p>Each deal counts once within this campaign and currency.</p>
            <table><thead><tr><th>Stage</th><th>Sourced</th><th>Assisted</th></tr></thead>
              <tbody>{(['open','won','lost'] as const).map(stage=><tr key={stage}><th>{stage}</th>
                {[item.sourced,item.assisted].map((set,i)=><td key={i}>{money(sum(set,stage),item.currency)}<small>{dealCount(set.filter(d=>d.stage===stage).length)}</small></td>)}</tr>)}</tbody></table>
            <div className="pipeCallout"><b>How to read this</b>Source is the origin in your export. Assisted deals had another source and a recorded touch here. They can overlap across campaigns. Never add the columns or infer lift.</div>
            <details><summary>Check underlying deals</summary>
              {[...item.sourced,...item.assisted].map(d=><div key={d.id}>{d.id} · {d.account} · {d.stage} · {item.name===d.source?'sourced':'assisted'} · {money(d.cents,d.currency)}</div>)}</details>
          </>}
        </section>
      </div>}
    </div>
    <div className="dialogFoot flex between pipeFoot"><span><ShieldCheck/>Snapshot in memory only</span>
      {mode==='buyers'&&item&&'touches' in item&&<button className="soft" disabled={!canDraft} onClick={()=>{write(checklist(item,options));show('checklist')}}>Buyer checklist</button>}
      <button className="dark" disabled={!canDraft} onClick={()=>show('preview')}>{tab.action}<ArrowRight/></button></div>
  </>
}
