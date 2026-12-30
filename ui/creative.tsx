import React,{useEffect,useRef,useState} from 'react'
import {ArrowDownToLine,Check,ChevronDown,ImagePlus,MessagesSquare,PanelsTopLeft,RotateCcw,Save,X} from 'lucide-react'
import {api,err} from './studio-types'
import {copyFrom,designFrom,draw,palettes,sizes,uploadPhoto,type Design,type Snapshot} from './artwork'
import './creative.css'

type Offer={text:string}
export type WorkingCopy={snapshot:Snapshot,design:Design,undo?:Design}
type Props={id:string,brandId:string,brand:string,prompt:string,offer:Offer,initial:string,
  working:Map<string,WorkingCopy>,close:()=>void,revise:(text:string)=>void,canAsk:boolean}

export function Creative({id,brandId,brand,prompt,offer,initial,working,close,revise,canAsk}:Props){
  const canvas=useRef<HTMLCanvasElement>(null),upload=useRef<HTMLInputElement>(null)
  const [work,set]=useState(working.get(id))
  const [issue,fail]=useState(''),[note,tell]=useState(''),[busy,lock]=useState(false)
  const [ready,rendered]=useState<Design>()
  const [zoom,enlarge]=useState(false)
  const top=useRef<HTMLDivElement>(null)
  const first=useRef(initial)
  const update=(copy:WorkingCopy)=>{working.set(id,copy);set(copy)}
  const d=work?.design
  const loaded=!!work
  useEffect(()=>{
    if(loaded)return
    let stale=false
    api.loadDesign(id,brandId).then(snapshot=>{
      if(!stale)update({snapshot,design:snapshot.design??designFrom(first.current,brand,prompt)})
    }).catch(e=>{if(!stale)fail(err(e))})
    return ()=>{stale=true}
  },[id,brandId,loaded])
  useEffect(()=>{
    if(!work||!offer.text)return
    const copy=copyFrom(offer.text)
    if(!copy.headline){fail('No headline found. Paste the words you want into the editor.');return}
    const next={...work.design,...copy}
    if(Object.entries(copy).some(([k,v])=>v!==work.design[k as keyof Design])){
      update({...work,design:next,undo:work.design})
      tell('Applied reply');fail('')
    }
    top.current?.scrollTo(0,0)
  },[offer,loaded])
  useEffect(()=>{
    if(!d)return
    let stale=false
    async function paint(design:Design){
      let img:HTMLImageElement|undefined
      if(design.photo){img=new Image();img.src=design.photo;await img.decode()}
      await Promise.all([document.fonts.load('600 64px Poppins'),document.fonts.load('400 36px Poppins')])
      if(stale||!canvas.current)return
      draw(canvas.current,design,img)
      rendered(design)
    }
    paint(d).catch(()=>{if(!stale){fail('Could not render the design. Remove the photo or shorten the text.');rendered(undefined)}})
    return ()=>{stale=true}
  },[d])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&!busy&&!document.querySelector('dialog[open]'))zoom?enlarge(false):close()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[busy,zoom,close])
  useEffect(()=>{
    if(!note)return
    const handle=setTimeout(()=>tell(''),2600)
    return ()=>clearTimeout(handle)
  },[note])
  const heading=<div className="designHead flex">
    <PanelsTopLeft/><h3>Design</h3>
    <button className="icon" aria-label="Close design" disabled={busy} onClick={close}><X/></button>
  </div>
  if(!work||!d)return <section className="artPanel">{heading}<p role="status">{issue||'Opening design…'}</p></section>
  const {snapshot,undo}=work
  const edited=!snapshot.design||Object.keys(d).some(k=>d[k as keyof Design]!==snapshot.design?.[k as keyof Design])
  const patch=(data:Partial<Design>)=>{
    fail('');tell('');update({...work,design:{...d,...data}})
  }
  async function run(task:()=>Promise<void>){
    lock(true);fail('');tell('')
    try{await task()}catch(e){fail(err(e))}finally{lock(false)}
  }
  const exportImage=()=>run(async()=>{
    const blob=await new Promise<Blob|null>(resolve=>canvas.current!.toBlob(resolve,'image/png'))
    if(!blob)throw Error('PNG export failed.')
    if(await api.exportDesign(new Uint8Array(await blob.arrayBuffer())))tell('PNG exported')
  })
  const save=()=>run(async()=>{
    const saved=await api.saveDesign(id,brandId,snapshot.count,d)
    update({design:saved.design!,snapshot:saved})
    tell('Saved version '+saved.version)
  })
  const select=(version:number)=>run(async()=>{
    const saved=await api.loadDesign(id,brandId,version)
    update({snapshot:saved,design:saved.design!,undo:d})
    top.current?.scrollTo(0,0)
  })
  const uploadFile=(file:File)=>run(async()=>patch({photo:await uploadPhoto(file)}))
  const valid=!!d.headline.trim()&&ready===d&&!busy
  const text=(key:'headline'|'brand'|'body'|'action',label:string,max:number)=><label className="artText">
    <span>{label}</span>
    {key==='body'||key==='headline'?<textarea aria-label={label} rows={2} value={d[key]} maxLength={max} onChange={e=>patch({[key]:e.target.value})}/>:
      <input aria-label={label} value={d[key]} placeholder="Optional" maxLength={max} onChange={e=>patch({[key]:e.target.value})}/>}
  </label>
  return <section className={'artPanel'+(zoom?' enlarged':'')} aria-label="Design workspace">
    {heading}
    <div className="artScroll" ref={top}>
      <div className="artPreview">
        <button type="button" className="artZoom" aria-label={zoom?'Fit preview':'Enlarge preview'} onClick={()=>enlarge(!zoom)}>
          <canvas ref={canvas} aria-label={d.headline||'Poster preview'}/>
        </button>
        <div className="artCaption">{sizes[d.format].join(' × ')} px · {edited?'Unsaved':('Version '+snapshot.version)}</div>
      </div>
      <fieldset disabled={busy} className="artFields">
        <div className="artFormats flex">{(['post','story','banner'] as const).map(f=><button key={f} onClick={()=>patch({format:f})}
          aria-pressed={d.format===f} title={sizes[f].join(' × ')}><i className={f}/>{f==='post'?'Post':f==='story'?'Story':'Banner'}</button>)}</div>
        <div className="artStyle flex">
          <label><select aria-label="Art direction" disabled={!!d.photo} value={d.style} onChange={e=>patch({style:e.target.value as Design['style']})}>
            <option value="bloom">Bloom</option><option value="orbit">Orbit</option><option value="dusk">Dusk</option>
          </select><ChevronDown/></label>
          {palettes.map(([name,base,,accent],i)=><button key={name} title={name} aria-label={name} aria-pressed={d.palette===i}
            style={{background:'linear-gradient(125deg,'+base+' 50%,'+accent+' 50%)'}} onClick={()=>patch({palette:i})}/>)}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden ref={upload}
            onChange={e=>{const f=e.target.files?.[0];if(f)uploadFile(f);e.target.value=''}}/>
          <button className="icon" title={d.photo?'Remove photo':'Use a local photo'} aria-label={d.photo?'Remove photo':'Use a local photo'}
            onClick={()=>d.photo?patch({photo:''}):upload.current?.click()}>{d.photo?<X/>:<ImagePlus/>}</button>
        </div>
        {text('headline','Headline',86)}
        {text('body','Supporting copy',160)}
        <div className="artPair">{text('brand','Brand',48)}{text('action','Call to action',30)}</div>
        <div className="flex artVersions">
          <button className="link" disabled={!canAsk} onClick={()=>revise(
            'Revise the following design copy. Reply with three short lines labelled Headline, Body and CTA. Keep the facts unchanged.\n\nHeadline: '+d.headline+'\nBody: '+d.body+'\nCTA: '+d.action+'\n\nChange requested: ')}>
            <MessagesSquare/>Ask for changes</button>
          {snapshot.count>0&&<select aria-label="Design versions" value={snapshot.version} onChange={e=>select(Number(e.target.value))}>
            {Array.from({length:snapshot.count},(_,i)=>snapshot.count-i).map(n=><option key={n} value={n}>Version {n}</option>)}
          </select>}
        </div>
        <small>Saved designs stay in this project. Photos stay on this device. Ask for changes puts the copy in chat for you to edit.</small>
      </fieldset>
    </div>
    {issue&&<p role="alert" className="artError">{issue}</p>}
    <div className="artActions flex">
      {undo&&<button className="icon" aria-label="Undo replacement" title="Undo replacement" disabled={busy}
        onClick={()=>{update({design:undo,snapshot});tell('Restored');fail('')}}><RotateCcw/></button>}
      <button className="soft" disabled={!valid||(!edited&&snapshot.version===snapshot.count)} onClick={save}><Save/>Save version</button>
      <button className="dark" disabled={!valid} onClick={exportImage}><ArrowDownToLine/>Export PNG</button>
    </div>
    {note&&<div className="artNote flex" role="status"><Check/>{note}</div>}
  </section>
}
