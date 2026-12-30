import React,{useEffect,useRef,useState} from 'react'
import {Scale} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './license.css'

export type EditionDocuments={product:string,version:string,personal:boolean,license:string,scope:string,notices:string}
const pages=[['license','License'],['scope','Source guide'],['notices','Third-party notices']] as const
type Section=(typeof pages)[number][0]

export function LicenseButton({open}:{open:()=>void}){
  return <button className="licenseLink" title="About & license" aria-label="About & license" onClick={open}>
    <Scale aria-hidden="true" size={16}/><span>License</span>
  </button>
}

export function LicensePanel(){
  const [docs,load]=useState<EditionDocuments>()
  const [problem,fail]=useState(false)
  const [page,show]=useState<Section>('license')
  const viewer=useRef<HTMLElement>(null)
  useEffect(()=>{
    let live=true
    window.relay.editionDocuments().then(d=>{if(live)load(d)},()=>{if(live)fail(true)})
    return ()=>{live=false}
  },[])
  useEffect(()=>{viewer.current?.scrollTo(0,0)},[page])
  if(problem)return <p className="legalError" role="alert">Could not read the bundled documents. Check the original installation folder.</p>
  if(!docs)return <p className="legalError" role="status">Reading local documents…</p>
  const label=pages.find(([id])=>id===page)![1]
  return <div className="licensePanel">
    <div className="licenseMeta">
      <b>{docs.product}</b><span>v{docs.version}</span>
    </div>
    <div className="licenseChoices" role="group" aria-label="Documents">
      {pages.map(([id,text])=><button type="button" aria-controls="legalDocument" aria-pressed={page===id} key={id} onClick={()=>show(id)}>{text}</button>)}
    </div>
    <section className="legalDocument" id="legalDocument" aria-label={label+' document'} tabIndex={0} ref={viewer} key={page}>
      {page==='license'?<div className="licenseText">{docs.license.split(/(\r?\n\r?\n)/).map((chunk,i)=>{
        if(i===0)return <strong className="issuedText" key={i}>{chunk}</strong>
        return /^\d+\. [^\n]+$/.test(chunk)?<strong key={i}>{chunk}</strong>:chunk
      })}</div>:<Markdown remarkPlugins={[remarkGfm]} skipHtml components={{img:()=>null,a:({children})=><span>{children}</span>}}>{docs[page]}</Markdown>}
    </section>
  </div>
}
