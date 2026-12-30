import {launch} from './process.mjs'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const env={CLAUDE_CODE_SAFE_MODE:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'}
// Restricted mode would discard user auth settings. Keep user and managed settings,
// disable customizations and use an empty tool list for each reply.
const settings=['--safe-mode','--setting-sources','user']
const aliases=['default','sonnet','opus','haiku'].map(id=>({id,name:id==='default'?'Claude default':id[0].toUpperCase()+id.slice(1)}))
let usage
// Only known, expiring quota windows may survive a restart. No CLI output,
// conversation or account details belong in this file.
const windows=new Set(['five hour','seven day','seven day opus','seven day sonnet','seven day oauth apps','overage'])
function snapshot({label,used,checked,resetsAt},now){
  if(windows.has(label)&&Number.isFinite(used)&&used>=0&&used<=100&&
    Number.isSafeInteger(checked)&&checked>0&&checked<=now&&
    Number.isSafeInteger(resetsAt)&&resetsAt>now&&resetsAt<=8640000000000000)
    return {label,used,checked,resetsAt}
}
export function configureClaudeUsage(profile){
  if(!profile){usage=undefined;return}
  const file=join(profile,'claude-usage.json')
  let owner,rows=[],retry=false
  function save(){
    const temp=file+'.'+process.pid+'.tmp'
    try{
      if(!rows.length){unlinkSync(file);return}
      writeFileSync(temp,JSON.stringify({owner,rows}),{mode:0o600,flag:'wx'})
      try{renameSync(temp,file)}catch{unlinkSync(temp)}
    }catch{} // A read-only profile must still allow replies.
  }
  usage={
    probeFailed(){retry=true},
    connect(identity,emptyView=false){
      const next=typeof identity==='string'&&/^[a-f0-9]{64}$/.test(identity)?identity:null
      // Local-only mode and failed probes clear the engine's meters. Restore from memory only
      // after verifying the same account, never by rereading an older file.
      const restore=retry||emptyView
      retry=false
      if(owner===next){
        if(!restore||!owner)return
        const now=Date.now()
        rows=rows.filter(m=>m.checked<=now&&m.resetsAt>now)
        return rows.length?rows:undefined
      }
      owner=next;rows=[]
      try{
        const stat=lstatSync(file)
        if(!stat.isFile()||stat.size>8192)return
        const data=JSON.parse(readFileSync(file,'utf8'))
        if(!owner||data?.owner!==owner){save();return}
        if(!Array.isArray(data.rows)||data.rows.length>windows.size)return
        const now=Date.now()
        rows=data.rows.map(row=>row&&snapshot(row,now)).filter(Boolean)
        if(rows.length!==data.rows.length)save()
        if(rows.length)return rows
      }catch{}
    },
    report(identity,meter){
      if(!owner||identity!==owner||!windows.has(meter.label))return
      const now=Date.now()
      rows=rows.filter(m=>m.label!==meter.label&&m.resetsAt>now)
      const row=snapshot({...meter,checked:now},now)
      if(row)rows.push(row)
      save()
    }
  }
  return usage
}
const cloudNames=new Map([['bedrock','Bedrock'],['mantle','Mantle'],['vertex','Vertex'],['foundry','Foundry'],
  ['anthropicAws','AWS'],['anthropicGoogleCloud','Google Cloud']])
const hash=fields=>createHash('sha256').update(JSON.stringify(fields)).digest('hex')

// Claude Code decides authentication. Keep its credentials and login flow in
// the CLI and return only a billing hint and an account-scoped meter key.
function connection(a){
  const method=a?.authMethod,provider=a?.apiProvider
  if(a?.loggedIn!==true||typeof method!=='string'||!method.trim()||method==='none'||
    typeof provider!=='string'||!provider.trim())return null
  const plan=method==='claude.ai'&&provider==='firstParty'&&!a.apiKeySource
  const key=a.accountId||a.email
  const meterOwner=plan&&key?hash([key,a.orgId,a.subscriptionType]):null
  const identity=hash([provider,method,a.apiKeySource,key,a.orgId,a.subscriptionType])
  const label=cloudNames.get(provider)??(plan?'subscription':
    method==='oauth_token'?'CLI token':a.apiKeySource||method==='api_key'||method==='api_key_helper'?'API key':'CLI billing')
  const prefix=plan?'':label.toLowerCase().replaceAll(' ','-')+':'
  const models=aliases.map(({id,name})=>({id:prefix+id,name:name+' · '+label}))
  const status=plan?'Claude subscription · check usage and overages in Claude Code.':
    'Claude Code · '+label+' · check your billing settings before sending.'
  return {models,status,provider,identity,meterOwner,plan}
}

function signedIn({exe,cwd,signal},start){
  return new Promise((resolve,reject)=>{
    const child=start(exe,[...settings,'auth','status','--json'],cwd,signal,env,'status')
    let raw=''
    child.stderr.resume()
    child.stdout.setEncoding('utf8').on('data',s=>{if(raw.length<64000)raw+=s})
    child.once('error',()=>reject(Error('Claude Code could not start.')))
    child.once('close',code=>{
      if(signal.aborted)return reject(signal.reason)
      try{resolve(code===0?connection(JSON.parse(raw)):null)}catch{resolve(null)}
    })
    child.stdin.end()
  })
}

export function claudeClient(start=launch){
  let checked
  async function claudeProbe(o){
    checked=null
    let account
    try{account=await signedIn(o,start)}
    catch(error){usage?.probeFailed();throw error}
    const meters=usage?.connect(account?.meterOwner,o.restoreUsage)
    if(!account)return {models:[],status:'Sign in or configure a provider in Claude Code, then check again.'}
    const {identity,models,status,meterOwner}=account
    checked={identity,exe:o.exe}
    return {models,status,meterOwner,meters}
  }

  async function claudeRun(o){
    const account=await signedIn(o,start)
    usage?.connect(account?.meterOwner)
    o.onMeterOwner?.(account?.meterOwner)
    if(!account||checked?.identity!==account.identity||checked.exe!==o.exe){
      checked=null
      throw Error('Claude Code sign-in or billing route changed. Check the connection and choose a model again.')
    }
    const index=account.models.findIndex(m=>m.id===o.model)
    if(index<0)throw Error('Choose a model for your current Claude Code connection.')
    return respond(o,account,aliases[index].id,start)
  }
  return {claudeProbe,claudeRun}
}
export const {claudeProbe,claudeRun}=claudeClient()

export function eventHandler({emit,onMeters}){
  let streamed=false,result=false
  return x=>{
    if(x.type==='stream_event'&&x.event?.delta?.type==='text_delta'&&x.event.delta.text){
      streamed=true;emit(x.event.delta.text)
    }
    if(x.type==='rate_limit_event'){
      const m=x.rate_limit_info
      if(m&&Number.isFinite(m.utilization)&&m.utilization>=0&&m.utilization<=1){
        const label=typeof m.rateLimitType==='string'&&m.rateLimitType?m.rateLimitType.replaceAll('_',' '):'Plan'
        const resetsAt=m.resetsAt==null?undefined:m.resetsAt*1000
        if(resetsAt===undefined||(typeof m.resetsAt==='number'&&Number.isSafeInteger(resetsAt)&&resetsAt>=0&&resetsAt<=8640000000000000))
          onMeters?.([{label,used:m.utilization*100,resetsAt}])
      }
    }
    if(x.type==='result'){
      if(x.is_error||x.subtype!=='success')throw Error('Claude returned an error. Check access, model availability and plan limits in Claude Code.')
      if(!streamed&&x.result)emit(x.result)
      result=true
    }
    return result
  }
}
async function respond(o,account,model,start){
  const args=[...settings,'-p','--tools','','--disable-slash-commands','--strict-mcp-config','--disallowedTools','mcp__*','--permission-mode','dontAsk','--no-session-persistence','--output-format','stream-json','--verbose','--include-partial-messages']
  if(model!=='default')args.push('--model',model)
  const c=start(o.exe,args,o.cwd,o.signal,env,account.provider)
  c.stderr.resume()
  let ok=false
  const exit=new Promise(resolve=>{
    c.once('error',()=>resolve(-1));c.once('close',resolve)
  })
  const read=eventHandler({...o,onMeters:rows=>{
    if(o.signal.aborted||!account.plan)return
    o.onMeters?.(rows)
    for(const row of rows)usage?.report(account.meterOwner,row)
  }})
  const lines=createInterface({input:c.stdout,crlfDelay:Infinity})
  c.stdin.end(o.prompt)
  try{
    for await(const line of lines){
      if(!line.startsWith('{'))continue
      ok=read(JSON.parse(line))
    }
    if(await exit!==0||!ok) throw Error('Claude Code did not complete. Check sign-in and CLI version.')
  }finally{if(c.exitCode===null)c.kill()}
}
