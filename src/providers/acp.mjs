import {rpc} from './rpc.mjs'
import {launch} from './process.mjs'
export function usage(json){
  const groups=json?.command?.data?.groups
  if(!Array.isArray(groups))return []
  const meters=new Map()
  const text=v=>typeof v==='string'?v.trim():''
  for(const group of groups){
    if(!Array.isArray(group?.buckets))continue
    for(const b of group.buckets){
      if(!Number.isFinite(b?.remaining_fraction)||b.remaining_fraction<0||b.remaining_fraction>1)continue
      const name=text(group.name)||text(b.name)||'Gemini',window=text(b.window)||text(b.name)||'quota'
      const key=(text(group.id)||name)+':'+(text(b.id)||window)
      const date=/^\d{4}-\d\d-\d\dT/.test(text(b.reset_time))?Date.parse(b.reset_time):NaN
      meters.set(key,{key,label:name+' · '+window,used:100-b.remaining_fraction*100,resetsAt:Number.isFinite(date)?date:undefined})
    }
  }
  return [...meters.values()]
}
export function googleUsage(o){
  return new Promise(resolve=>{
    const child=(o.transport??launch)(o.exe,['usage','--json'],o.cwd,o.signal)
    let raw=''
    child.stderr.resume();child.stdin.end()
    child.stdout.setEncoding('utf8').on('data',s=>{if(raw.length<1500000)raw+=s})
    child.once('error',()=>resolve([]))
    child.once('close',code=>{try{resolve(code!==0||o.signal.aborted?[]:usage(JSON.parse(raw)))}catch{resolve([])}})
  })
}
export function selection(x){
  const option=x.configOptions?.find(c=>c.id==='model'||c.category==='model')
  const rows=option?.options?.flatMap(g=>g.options||[g])||x.models?.availableModels||[]
  const models=rows.map(m=>({id:m.value??m.modelId,name:m.name||m.value||m.modelId})).filter(m=>typeof m.id==='string'&&m.id)
  const chosen=option?.currentValue??x.models?.currentModelId
  if(chosen&&!models.some(m=>m.id===chosen))models.unshift({id:chosen,name:chosen})
  return {option,chosen,models}
}
async function session(o,run){
  const google=o.id==='google'
  const extra=google?{}:{VIBE_DEFAULT_APPROVAL_POLICY:'ask',VIBE_DISABLED_TOOLS:'["*"]',...(run&&o.model!=='default'?{VIBE_ACTIVE_MODEL:o.model}:{})}
  let sessionId
  const r=rpc(o,google?['acp','--sandbox']:[],extra,(method,p)=>{
    if(method==='session/update'&&p.sessionId===sessionId&&p.update?.sessionUpdate==='agent_message_chunk'&&p.update.content?.type==='text')
      o.emit?.(p.update.content.text)
  },true)
  try{
    await r.call('initialize',{protocolVersion:1,clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false},clientInfo:{name:'scabera',version:'0.3.1'}})
    const init=await r.call('session/new',{cwd:o.cwd,mcpServers:[]})
    sessionId=init.sessionId
    if(!sessionId)throw Error('No session returned by this agent.')
    const {option,chosen,models}=selection(init)
    if(!run){
      if(!models.length)models.push({id:'default',name:google?'Antigravity default':'Vibe default'})
      return {models,status:'Agent connected · '+models.length+' option'+(models.length===1?'':'s')}
    }
    if(o.model!=='default'&&chosen!==o.model){
      if(!google)throw Error('Vibe did not select this model. Choose it in Vibe and refresh.')
      if(option){
        const result=await r.call('session/set_config_option',{sessionId,configId:option.id,value:o.model})
        if(selection(result).chosen!==o.model)throw Error('Antigravity did not confirm the requested model.')
      }else await r.call('session/set_model',{sessionId,modelId:o.model})
    }
    const prompt='This is a text-only conversation. Answer directly. Do not use any tools, files or commands.\n\n'+o.prompt
    const result=await r.call('session/prompt',{sessionId,prompt:[{type:'text',text:prompt}]})
    if(result.stopReason!=='end_turn')throw Error('Agent stopped early. Check sign-in, model access and allowance.')
  }finally{r.close()}
}
export async function acpProbe(o){
  if(o.id!=='google')return session(o,false)
  const [discovery,usageData]=await Promise.all([
    session(o,false).catch(e=>({status:e.message,models:[]})),
    googleUsage(o).then(meters=>({meters,metersAt:meters.length?Date.now():undefined}))
  ])
  return {...discovery,...usageData}
}
export const acpRun=o=>session(o,true)
