import {rpc} from './rpc.mjs'
const args=['app-server','--listen','stdio://','-c','model_provider="openai"','-c','approval_policy="never"','-c','sandbox_mode="read-only"','-c','web_search="disabled"','-c','features.shell_tool=false','-c','features.apps=false','-c','features.multi_agent=false','-c','features.hooks=false','-c','mcp_servers={}']
export function limits(raw){
  const result=new Map()
  // Notifications can contain just one bucket. Full reads can repeat it in the map.
  const pairs=[['codex',raw?.rateLimits],...Object.entries(raw?.rateLimitsByLimitId??{})]
  for(const [fallback,b] of pairs){
    const id=typeof b?.limitId==='string'&&b.limitId.trim()||fallback
    const name=typeof b?.limitName==='string'&&b.limitName.trim()||(id==='codex'?'Codex':id)
    for(const slot of ['primary','secondary']){
      const m=b?.[slot]
      if(!Number.isFinite(m?.usedPercent)||m.usedPercent<0||m.usedPercent>100)continue
      const min=m.windowDurationMins
      const window=!Number.isSafeInteger(min)||min<=0?slot:min%1440===0?min/1440+'d':min%60===0?min/60+'h':min+'m'
      const key=id+':'+slot
      // The app-server reports Unix seconds. Reject malformed or already scaled dates.
      const resetsAt=Number.isSafeInteger(m.resetsAt)&&m.resetsAt>0&&m.resetsAt<253402300800?m.resetsAt*1000:undefined
      result.set(key,{key,label:name+' · '+window,used:m.usedPercent,resetsAt})
    }
  }
  return [...result.values()]
}
async function withCodex(o,mode){
  let thread,agentText='',deltas=false
  const r=rpc(o,args,{},(method,p,resolve)=>{
    if(method==='account/rateLimits/updated')o.onMeters?.(limits(p))
    if(!thread||thread!==p.threadId)return
    if(method==='item/agentMessage/delta'&&typeof p.delta==='string'){deltas=true;o.emit(p.delta)}
    if(method==='item/completed'&&p.item?.type==='agentMessage')agentText=p.item.text
    if(method==='turn/completed'){
      if(!deltas&&agentText)o.emit(agentText)
      resolve('done',p.turn)
    }
  })
  try{
    await r.call('initialize',{clientInfo:{name:'scabera',title:'Scabera',version:'0.3.1'},capabilities:{experimentalApi:true}})
    r.write({method:'initialized',params:{}})
    const {account}=await r.call('account/read',{refreshToken:false})
    if(account?.type!=='chatgpt')throw Error('Use ChatGPT sign-in in Codex. API keys are disabled.')
    if(mode==='usage')return limits(await r.call('account/rateLimits/read'))
    if(mode==='probe'){
      const meters=limits(await r.call('account/rateLimits/read').catch(()=>null))
      const metersAt=meters.length?Date.now():undefined
      const catalog=await r.call('model/list',{includeHidden:false,limit:100,modelProvider:'openai'})
      const models=catalog.data.filter(m=>!m.hidden).map(m=>({id:m.model||m.id,name:m.displayName||m.model||m.id}))
      return {models,status:'ChatGPT sign-in · '+models.length+(models.length===1?' model listed':' models listed'),meters,metersAt}
    }
    const start=await r.call('thread/start',{cwd:o.cwd,model:o.model,modelProvider:'openai',ephemeral:true,approvalPolicy:'never',sandbox:'read-only',developerInstructions:'You are in a text-only conversation. Do not call tools, access files, or run commands. Answer the message directly.'})
    if(start.modelProvider!=='openai'||!start.thread?.id||start.model!==o.model)throw Error('Codex did not select the requested OpenAI model.')
    thread=start.thread.id
    const [_,turn]=await Promise.all([r.call('turn/start',{threadId:thread,input:[{type:'text',text:o.prompt,text_elements:[]}]}),r.wait('done')])
    if(turn?.status!=='completed')throw Error('Codex did not complete the request. Check plan limits and model access.')
  }finally{r.close()}
}
export const codexProbe=o=>withCodex(o,'probe')
export const codexUsage=o=>withCodex(o,'usage')
export const codexRun=o=>withCodex(o,'run')
