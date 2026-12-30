import {open,readdir,realpath} from 'node:fs/promises'
import {homedir} from 'node:os'
import {isAbsolute,join,relative,sep} from 'node:path'
import {assertDirect,readStream} from './local.mjs'

// Model files are inventory only. A shared Hugging Face cache cannot tell us
// which application downloaded a file, or whether the model is loaded.
async function entries(dir){
  try{return await readdir(dir,{withFileTypes:true})}catch{return []}
}
async function inspectFile(path,root,bytes){
  let handle
  try{
    const target=await realpath(path)
    const delta=relative(root,target)
    if(isAbsolute(delta)||delta==='..'||delta.startsWith('..'+sep))return null
    handle=await open(target,'r')
    const info=await handle.stat()
    if(!info.isFile()||!info.size)return null
    const buffer=Buffer.alloc(Math.min(bytes,info.size))
    await handle.read(buffer,0,buffer.length,0)
    return {size:info.size,buffer}
  }catch{return null}finally{await handle?.close()}
}
async function chatConfig(dir,root){
  const file=await inspectFile(join(dir,'config.json'),root,256*1024)
  if(!file||file.size>file.buffer.length)return false
  try{
    const config=JSON.parse(file.buffer.toString())
    return Array.isArray(config.architectures)&&config.architectures.some(a=>/ForCausalLM$|ForConditionalGeneration$/.test(a))
  }catch{return false}
}
export async function localWeights({home=homedir(),env=process.env,signal,platform=process.platform}={}){
  const found=new Map()
  // macOS resolves /var through /private/var. Keep the containment check
  // relative to the resolved root, including user-selected cache volumes.
  const canonical=async root=>platform==='darwin'?realpath(root).catch(()=>null):root
  async function scan(dir,root,repo,source,depth){
    signal?.throwIfAborted()
    if(!root)return
    const children=await entries(dir)
    const groups=new Map()
    let chat
    for(const entry of children){
      signal?.throwIfAborted()
      if(entry.name.startsWith('.'))continue
      const path=join(dir,entry.name)
      if(entry.isDirectory()){
        if(depth>0)await scan(path,root,repo||entry.name,source,depth-1)
        continue
      }
      if(!entry.isFile()&&!entry.isSymbolicLink())continue
      const match=entry.name.match(/^(.+?)(?:-(\d{5})-of-(\d{5}))?\.(gguf|safetensors)$/i)
      if(!match||/(^|[-_. ])(mmproj|dflash|draft|mtp|projector|embedding[s]?|reranker|lora|adapter)([-_. ]|$)/i.test(match[1]))continue
      const [,base,index='1',total='1',ext]=match
      if(+index<1||+index>+total)continue
      const gguf=ext.toLowerCase()==='gguf'
      if(!gguf&&(base!=='model'||!(chat??=await chatConfig(dir,root))))continue
      const file=await inspectFile(path,root,8)
      if(!file||file.size<=8)continue
      if(gguf?file.buffer.toString('ascii',0,4)!=='GGUF':file.buffer.readBigUInt64LE(0)>BigInt(file.size-8))continue
      const key=[base,ext,total].join('/')
      if(!groups.has(key))groups.set(key,{base,ext,total:+total,parts:new Map()})
      groups.get(key).parts.set(+index,{path,size:file.size})
    }
    // Never combine partial shards from different snapshots. A merged copy
    // and a split copy of the same quantization are one inventory entry.
    for(const {base,ext,total,parts} of groups.values()){
      if(parts.size!==total)continue
      const id=[source,repo,base,ext].join('/').toLowerCase()
      const name=(base==='model'&&repo?repo:base)+'.'+ext
      const direct=ext.toLowerCase()==='gguf'
      if(!found.has(id)||total===1)found.set(id,{id,name,source,direct,path:parts.get(1).path,
        sizeBytes:[...parts.values()].reduce((a,b)=>a+b.size,0)})
    }
  }
  const hubs=new Set([env.HF_HUB_CACHE,env.HUGGINGFACE_HUB_CACHE,
    env.HF_HOME&&join(env.HF_HOME,'hub'),join(home,'.cache','huggingface','hub')])
  if(platform==='darwin')hubs.add(join(home,'Library','Caches','huggingface','hub'))
  const safe=p=>p&&isAbsolute(p)&&!/^[/\\]{2}/.test(p)
  for(const hub of hubs){
    if(!safe(hub))continue
    for(const repo of await entries(hub)){
      signal?.throwIfAborted()
      if(!repo.isDirectory()||!repo.name.startsWith('models--'))continue
      const root=await canonical(join(hub,repo.name))
      if(!root)continue
      const snapshots=join(root,'snapshots')
      for(const revision of await entries(snapshots)){
        if(revision.isDirectory())await scan(join(snapshots,revision.name),root,repo.name.slice(8).replaceAll('--','/'),'Hugging Face cache',2)
      }
    }
  }
  const studio=join(home,'.unsloth','studio')
  const studioRoot=await canonical(studio)
  for(const folder of ['models','exports','library'])await scan(join(studio,folder),studioRoot,'','Unsloth Studio',3)
  const roots=[[join(home,'.lmstudio','models'),'LM Studio'],[join(home,'LocalAI','models'),'LocalAI']]
  if(platform==='darwin'){
    const support=join(home,'Library','Application Support')
    roots.push([join(home,'Models'),'Local models'],[join(home,'.unsloth','models'),'Unsloth Studio'],
      [join(home,'.cache','lm-studio','models'),'LM Studio'],[join(support,'LM Studio','models'),'LM Studio'],
      [join(support,'Unsloth Studio','models'),'Unsloth Studio'],[join(support,'Scabera Personal','models'),'Scabera'],
      [join(home,'Library','Caches','llama.cpp'),'llama.cpp'],[join(home,'.cache','llama.cpp'),'llama.cpp'])
  }
  for(const [root,source] of roots){
    await scan(root,await canonical(root),'',source,4)
  }
  const weights=[...found.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
  for(const entry of weights){
    if(!entry.direct)continue
    const base=entry.name.toLowerCase()
    entry.modelId='direct:'+(weights.some(w=>w!==entry&&w.name.toLowerCase()===base)?entry.id:base)
  }
  return weights
}
export async function unslothInventory(options){
  return (await localWeights(options)).map(({path,...visible})=>visible)
}

// The Studio API can also advertise remote providers and unloaded models.
// Verify the service without credentials before using the optional local key.
let sessionKey=''
export function setStudioKey(value){
  if(typeof value!=='string'||value.length>1024||(value&&!/^sk-unsloth-[!-~]+$/.test(value)))throw Error('Invalid Studio key.')
  sessionKey=value
}
async function connection(signal){
  assertDirect('Unsloth Studio')
  const port=process.env.SCABERA_UNSLOTH_PORT||'8888'
  if(!/^\d{1,5}$/.test(port)||+port<1||+port>65535)throw Error('Invalid SCABERA_UNSLOTH_PORT.')
  const url='http://127.0.0.1:'+port
  const opts={signal,redirect:'error',credentials:'omit'}
  let health
  try{
    const response=await fetch(url+'/api/health',opts)
    if(response.ok)health=await response.json()
  }catch{}
  if(health?.service!=='Unsloth UI Backend'||health.status!=='healthy')throw Error('Start Unsloth Studio on port '+port+', then refresh.')
  const key=sessionKey||process.env.UNSLOTH_STUDIO_AUTH_TOKEN?.trim()
  if(!key)throw Error('Connect with an inference-only key below or set UNSLOTH_STUDIO_AUTH_TOKEN.')
  async function request(path,data){
    let response
    try{
      response=await fetch(url+path,{...opts,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        ...(data?{method:'POST',body:JSON.stringify(data)}:{})})
    }catch{throw Error('Unsloth Studio connection failed. Refresh to retry.')}
    if(!response.ok)throw Error([401,403].includes(response.status)?'Check your Unsloth Studio inference key.':'Unsloth Studio returned HTTP '+response.status+'.')
    return response
  }
  const response=await request('/v1/models')
  const list=await response.json().catch(()=>null)
  if(!Array.isArray(list?.data))throw Error('Unexpected Unsloth Studio model list.')
  const loaded=list.data.filter(m=>m?.loaded===true&&m.owned_by==='unsloth-studio'&&!m.remote_host&&!m.remote_model&&
    (!m.task||['chat','text-generation','image-text-to-text'].includes(m.task))&&typeof m.id==='string'&&m.id&&m.id!=='default')
  // Studio can list both the generic id and a pinned id for the same resident model.
  const pinned=new Set(loaded.filter(m=>typeof m.quant==='string'&&m.quant&&m.id.endsWith(':'+m.quant))
    .map(m=>m.id.slice(0,-m.quant.length-1)))
  const models=loaded.filter(m=>!pinned.has(m.id))
    .map(m=>({id:m.id,name:typeof m.display_name==='string'&&m.display_name&&!m.quant?m.display_name:m.id}))
  return {models,request}
}
export async function unslothProbe({signal,home}={}){
  const timeout=AbortSignal.timeout(3000)
  const [inventory,server]=await Promise.all([unslothInventory({signal,home}),
    connection(signal?AbortSignal.any([signal,timeout]):timeout).catch(e=>({models:[],status:e.message}))])
  signal?.throwIfAborted()
  const {models,status}=server
  return {inventory,models,sessionKeySet:!!sessionKey,status:status||(models.length?'Loaded in Unsloth Studio.':'Load a local chat model in Unsloth Studio, then refresh.')}
}
export async function unslothRun({model,messages,signal,emit,onProcessing}){
  const {models,request}=await connection(signal)
  if(!models.some(m=>m.id===model))throw Error('Model no longer loaded in Unsloth Studio. Refresh and retry.')
  const response=await request('/v1/chat/completions',{model,messages,stream:true})
  try{return await readStream(response.body,false,emit,onProcessing)}catch{throw Error('Unsloth Studio did not finish a text reply.')}
}
