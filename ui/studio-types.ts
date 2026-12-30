import type {UsageProvider} from './usage'
import type {LocalProvider} from './local-models'
export type Skill={id:string,title:string,category:string,description:string,author:string,source:string,license:string,instructions:string}
export type Brand={id?:string,name:string,offer:string,audience:string,voice:string,evidence:string}
export type DraftChange={seq:number,revision:number,kind:'edit'|'restore'|'approve'|'reopen'|'import',
  at:number|null,source:number|null,actor:'local'|'unknown'}
export type Project={conversation?:boolean,name:string,steps:Skill[],brand:Brand,draft:string|null,approved:number|null,
  revision:number,head:number,changes:DraftChange[]}
export type Target={id:string,model:string}
export type Provider=LocalProvider&UsageProvider
export type Trace={state:string,at:number}[]
export type Message={id:string,role:string,state:string,model:string,provider:string,text:string,error?:string,stats:{conversation?:boolean,contextCount?:number,tokens?:number,speed?:number,trace:Trace,input?:string}}
export type Thread={conversation?:boolean,id:string,title:string,changed:number,workflow:string,state:string,approved:number|null}
export type SuggestedWorkflow={ids:string[],count:number}
export type View={suggestedWorkflows:SuggestedWorkflow[],hiddenWorkflowCount:number,personal?:boolean,protectedHistory?:boolean,legacyHistory?:boolean,brand:Brand,brands:{id:string,name:string}[],project:Project|null,chats:Thread[],id:string|null,messages:Message[],providers:Provider[],busy:boolean}
type Update={kind:'trace',mid:string,trace:Trace,input?:string}|{kind:'started'|'complete',view:View}|{kind:'providers',providers:Provider[]}|{kind:'delta',mid:string,chunk:string}|{kind:'finished',mid:string}&Pick<Message,'text'|'state'|'error'|'stats'>
declare global { interface Window {relay:StudioBridge} }
type StudioBridge={
  theme:(dark:boolean)=>Promise<void>,
  editionDocuments:()=>Promise<import('./license').EditionDocuments>,
  loadModel:(id:string)=>Promise<void>,unloadModel:()=>Promise<void>,cancelLoad:()=>Promise<void>,
  studioKey:(key:string)=>Promise<void>,
  setCloudEnabled:(enabled:boolean)=>Promise<Provider[]>,refreshUsage:(id:string)=>Promise<void>,openClaudeUsage:()=>Promise<void>,
  backup:()=>Promise<string|null>,
  catalog:()=>Promise<Skill[]>,open:(id?:string,brandId?:string)=>Promise<View>,probe:(id:string)=>Promise<void>,
  copy:(text:string)=>Promise<void>,remove:(id:string,brandId:string)=>Promise<Thread[]|null>,stop:()=>Promise<void>,
  saveBrand:(data:Brand)=>Promise<View>,
  hideWorkflow:(brandId:string,ids:string[])=>Promise<SuggestedWorkflow[]>,
  resetHiddenWorkflows:(brandId:string)=>Promise<SuggestedWorkflow[]>,
  saveDraft:(id:string,brandId:string,text:string,approve:boolean,expectedHead:number,restoreFrom?:number)=>Promise<Project>,
  draftRevision:(id:string,brandId:string,revision:number)=>Promise<string>,
  loadDesign:(id:string,brand:string,version?:number)=>Promise<import('./artwork').Snapshot>,
  saveDesign:(id:string,brand:string,head:number,design:import('./artwork').Design)=>Promise<import('./artwork').Snapshot>,
  exportDesign:(png:Uint8Array)=>Promise<boolean>,
  exportDraft:(text:string)=>Promise<boolean>,subscribe:(cb:(e:Update)=>void)=>()=>void,
  send:(args:{brandId:string,text:string,name?:string,skills?:string[],conversation?:boolean,id?:string|null,history?:boolean,targets:Target[],cloudConfirmed:boolean,localOnly:boolean})=>Promise<string>
}
export const api=window.relay
export const clock=(time:number)=>new Date(time).toLocaleTimeString('en-GB',{hour12:false})
export const stamp=(time:number)=>new Date(time).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const clientNames:Record<string,string>={openai:'ChatGPT',claude:'Claude',google:'Gemini',mistral:'Mistral'}
export const providerName=(providers:Provider[],id:string)=>providers.find(p=>p.id===id)?.name??clientNames[id]??id
export const status:Record<string,string>={queued:'Waiting',running:'Running',processing:'Processing',streaming:'Writing',skipped:'Skipped',interrupted:'Interrupted',done:'Finished',error:'Failed',stopped:'Stopped',pending:'In progress'}
export const short=(s:string)=>s.replace(/:latest$/,'')
export const err=(e:unknown)=>String(e).replace(/^.*?Error: (?:Error: )?/,'').slice(0,320)
export const blank:Brand={name:'',offer:'',audience:'',voice:'',evidence:''}
export const brandFields=[
  ['name','Brand name','Company or client name',60],
  ['offer','Offer','What do you sell and why do people choose it?',1500],
  ['audience','Audience','Who are you trying to reach?',1200],
  ['voice','Voice & style','Tone, language, examples and words to avoid',1200],
  ['evidence','Evidence & limits','Approved claims, sources, pricing and restrictions',2500]
] as const
export const workflows=[
  {name:'Campaign launch',ids:['campaign-plan','ad-creative','brand-review'],description:'From launch plan to finished ads',hint:'Introduce [product] to [audience] on [channels]. Plan a launch and write the ads. The goal is '},
  {name:'Brand strategy',ids:['customer-research','product-marketing'],description:'Find your audience and voice',hint:'Build a positioning guide for [brand]. Our customers say…'},
  {name:'Prospect pitch',ids:['prospecting','cro','sales-enablement'],description:'Turn evidence into a proposal',hint:'Prepare a tailored proposal and a short outreach email. Here are my notes about the prospect and their current customer journey…'},
  {name:'Content week',ids:['creative-brief','social'],description:'A week of posts for your brand',hint:'Write seven days of posts for [channel] around [topic]. Include hooks, copy and visual direction. The audience is '}
]
export const general:Skill={id:'studio',title:'Marketing assistant',author:'Scabera',category:'General',instructions:'Complete the marketing brief using the supplied brand. Ask for essential missing information. Make the work practical, specific and suitable for human review.',source:'',license:'',description:'Work from your brief and brand profile.'}
