import {execFile,spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {accessSync,constants,existsSync,realpathSync,statSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {homedir,freemem,totalmem,availableParallelism} from 'node:os'
import {join,dirname,delimiter,posix} from 'node:path'
import {createServer} from 'node:net'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {localWeights} from './providers/unsloth.mjs'
import {assertDirect,readStream} from './providers/local.mjs'

const exec=promisify(execFile)
const root=join(homedir(),'.unsloth')
const windowsServer=join(root,'llama.cpp','build','bin','Release','llama-server.exe')
const torch=join(root,'studio','unsloth_studio','Lib','site-packages','torch','lib')
const system=join(process.env.SystemRoot||'C:\\Windows','System32')
const MiB=1048576
const idle={state:'idle',message:'Choose a GGUF to load. No Studio sign-in needed.'}
const tag=()=>randomBytes(24).toString('hex')
const errMemory='There is not enough free memory. Unload a model in another app or choose a smaller file.'
const errMetal='Metal was unavailable to the installed llama.cpp engine.'
const missing=process.platform==='darwin'?
  'Direct GGUF loading needs llama-server from llama.cpp. Reopen this app after installation, or use Ollama or LM Studio.':
  'Direct GGUF loading needs the Unsloth Studio llama.cpp runtime. You can also use Ollama or LM Studio.'

// Finder does not inherit a shell's PATH. Only accept executables in known
// installation trees, including Homebrew links into the same formula's Cellar.
export function macServer({arch=process.arch,home=homedir(),resolve=realpathSync,stat=statSync,access=accessSync}={}){
  const prefixes=arch==='arm64'?['/opt/homebrew','/usr/local']:['/usr/local']
  const candidates=[]
  for(const prefix of prefixes){
    const cellar=prefix+'/Cellar/llama.cpp/'
    for(const dir of ['/bin','/opt/llama.cpp/bin'])candidates.push([prefix+dir+'/llama-server',cellar])
  }
  if(posix.isAbsolute(home)){
    const bin=posix.join(home,'.unsloth/llama.cpp/build/bin')
    candidates.push([bin+'/llama-server',bin+'/'],[bin+'/Release/llama-server',bin+'/'])
  }
  for(const [path,tree] of candidates){
    try{
      const file=resolve(path)
      if(file!==path&&(!file.startsWith(tree)||posix.basename(file)!=='llama-server'))continue
      const info=stat(file)
      if(!info.isFile()||(info.mode&0o002))continue
      access(file,constants.X_OK)
      return file
    }catch{}
  }
  return null
}
const locateServer=()=>process.platform==='darwin'?macServer():process.platform==='win32'&&existsSync(windowsServer)?windowsServer:null
export const installed=()=>!!locateServer()

export function macMemory({stats='',free=freemem(),physical=totalmem(),arch=process.arch}={}){
  // Count idle file-backed pages conservatively. macOS can include inactive
  // pages in reported free memory, so never add the two estimates together.
  const pageSize=Number(stats.match(/page size of (\d+) bytes/i)?.[1])||0
  const pages=key=>Number(stats.match(new RegExp('^'+key+':\\s*(\\d+)','im'))?.[1])||0
  const reclaimable=Math.min(pages('Pages inactive'),pages('File-backed pages'))/2
  const estimate=(pages('Pages free')+reclaimable)*pageSize
  const ram=Math.floor(Math.min(physical,Math.max(free,estimate))/MiB)
  return {platform:'darwin',metal:arch==='arm64',ram}
}

// On Windows, CUDA may report the whole WDDM budget as free even with another
// process occupying several GiB. Measure live headroom before assigning layers.
export async function machine(signal,{platform=process.platform,run=exec}={}){
  const opts={windowsHide:true,signal,timeout:8500,maxBuffer:64000}
  if(platform==='darwin'){
    const result=await run('/usr/bin/vm_stat',[],{...opts,env:{LC_ALL:'C'}}).catch(()=>null)
    signal?.throwIfAborted()
    return macMemory({stats:result?.stdout})
  }
  if(platform!=='win32')throw Error(missing)
  const [g,c]=await Promise.all([
    run(join(system,'nvidia-smi.exe'),['--query-gpu=memory.free','--format=csv,noheader,nounits'],opts).catch(()=>null),
    run(join(system,'WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',
      '$m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory; if($m){[int](($m.CommitLimit-$m.CommittedBytes)/1MB)}'],opts).catch(()=>null)
  ])
  signal?.throwIfAborted()
  const free=g?.stdout.trim().split(/\r?\n/).map(Number)||[]
  const commit=Number(c?.stdout?.trim())
  return {free:free.every(x=>Number.isFinite(x)&&x>=0)?free:[],ram:Math.floor(freemem()/MiB),
    commit:commit>0?commit:Math.floor(freemem()/MiB)}
}
async function inspect(model){
  const h=await open(model.path,'r')
  try{
    const b=Buffer.alloc(262144)
    await h.read(b,0,b.length,0)
    if(b.toString('ascii',0,4)!=='GGUF')throw Error('The model file is no longer available.')
    const key=Buffer.from('.block_count')
    const offset=b.indexOf(key)
    if(offset<0||offset+key.length+8>b.length)return 0
    const n=b.readUInt32LE(offset+key.length+4)
    return b.readUInt32LE(offset+key.length)===4&&n>0&&n<=512?n:0
  }finally{await h.close()}
}
export function placement(sizeBytes,blocks,{free,commit,ram,platform,metal},reduced=false){
  const size=Math.ceil(sizeBytes/MiB)
  if(platform==='darwin'){
    // Both CPU and Metal draw from the same headroom on Apple Silicon.
    // Admission estimate only. Allow 12% over weight size and keep at least
    // 1.5 GiB for the OS, context and compute buffers. Real allocations vary.
    const spare=ram-Math.ceil(size*1.12)
    if(!Number.isFinite(spare)||size<=0||ram<2400||spare<1536)throw Error(errMemory)
    const gpu=metal&&!reduced?(blocks?blocks+1:999):0
    return {platform,gpu,context:reduced||spare<3072?2048:spare<5120?4096:8192}
  }
  if(commit<2400||ram<1200)throw Error(errMemory)
  const splits=free.map(m=>Math.max(0,Math.floor(m-1600)))
  const total=splits.reduce((a,b)=>a+b,0)
  const allowance=Math.max(0,Math.min(total,commit-4000))*(reduced ? .66 : .94)
  const gpu=blocks&&total>0?Math.min(blocks+1,Math.floor(allowance/size*blocks)):0
  const context=reduced||commit<9500?4096:8192
  return {gpu,splits,context}
}
export function workerEnv(secret,serverPath,{platform=process.platform,source=process.env}={}){
  if(platform==='darwin'){
    const env=Object.fromEntries(Object.entries(source).filter(([k])=>/^(HOME|USER|LOGNAME|TMPDIR|LANG|LC_ALL|LC_CTYPE|__CF_USER_TEXT_ENCODING)$/.test(k)))
    return {...env,PATH:posix.dirname(serverPath)+':/usr/bin:/bin:/usr/sbin:/sbin',
      LLAMA_API_KEY:secret,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}
  }
  const allowed=/^(?:SystemRoot|SystemDrive|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i
  const env=Object.fromEntries(Object.entries(source).filter(([k])=>allowed.test(k)))
  return {...env,Path:[dirname(serverPath),torch,join(root,'llama-cuda'),system].join(delimiter),
    LLAMA_API_KEY:secret,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',CUDA_DEVICE_ORDER:'PCI_BUS_ID'}
}
async function pickPort(){
  const s=createServer()
  await new Promise((ok,no)=>s.once('error',no).listen(0,'127.0.0.1',ok))
  const {port}=s.address()
  await new Promise(resolve=>s.close(resolve))
  return port
}
function failure(log,plan){
  if(plan.platform==='darwin'){
    if(plan.gpu&&/failed to (?:init|load).*metal|metal.*(?:not available|not supported)|no metal device/i.test(log))return Error(errMetal)
    if(/bad cpu type|incompatible architecture|library not loaded|dyld:/i.test(log))return Error('Install llama.cpp for this Mac and check its libraries, or select Ollama or LM Studio.')
  }
  if(/out of memory|failed to allocate|memory allocation|unable to allocate|allocation failed|cudaMalloc|paging file|insufficient memory/i.test(log))return Error(errMemory)
  if(/unknown model architecture|unsupported model|unknown pre-tokenizer|unsupported.*architecture|unknown tensor type/i.test(log))return Error('This model format is unsupported by the installed llama.cpp engine.')
  if(/failed to bind|address already in use/i.test(log))return Error('The local port was busy. Try loading again.')
  if(/invalid argument|unknown argument/i.test(log))return Error('The installed llama.cpp engine rejected a startup option. Check its version.')
  return Error('The llama.cpp engine could not load this file. Check model compatibility and available memory.')
}
export function flags({model,alias,port,plan,help=''}){
  const {gpu,splits,context}=plan
  const base=['--model',model.path,'--alias',alias,'--host','127.0.0.1','--port',String(port)]
  const limits=['--threads',String(Math.min(8,Math.max(1,availableParallelism()-2))),
    '--parallel','1','--ctx-size',String(context)]
  if(plan.platform==='darwin'){
    // Stock llama.cpp and the Windows build ship different feature sets.
    // Keep isolation mandatory and negotiate only optional performance flags.
    const options=new Set(help.match(/--[a-z][a-z0-9-]*/gi)||[])
    const required=['--offline','--no-webui','--no-slots']
    if(required.some(arg=>!options.has(arg))||!options.has('--api-key')||
      (options.has('--agent')&&!options.has('--no-agent')))
      throw Error('This llama-server lacks required local-only options. Update llama.cpp or select Ollama or LM Studio.')
    const optional=['--no-agent','--no-mmproj','--no-warmup','--no-cache-prompt'].filter(arg=>options.has(arg))
    return [...base,...required,...optional,'--gpu-layers',String(gpu),
      ...(!gpu&&options.has('--device')?['--device','none']:[]),
      ...(options.has('--fit')?['--fit','off']:[]),...limits,'--batch-size','256','--ubatch-size','128']
  }
  return [...base,
    '--offline','--no-webui','--no-agent','--no-slots','--no-mmproj','--no-warmup',
    '--load-mode','mmap','--no-repack','--fit','off','--gpu-layers',String(gpu),
    ...(gpu?['--split-mode','layer','--tensor-split',splits.join(',')]:['--device','none']),
    ...limits,'--flash-attn','on','--cache-ram','0','--ctx-checkpoints','0',
    '--batch-size','256','--ubatch-size','128','--no-cache-prompt','--reasoning','off']
}
async function launch(model,plan,signal,unexpected){
  assertDirect('the local model')
  signal.throwIfAborted()
  const serverPath=locateServer()
  if(!serverPath)throw Error(missing)
  const cwd=dirname(serverPath)
  let help=''
  if(plan.platform==='darwin'){
    try{
      const {stdout,stderr}=await exec(serverPath,['--help'],{cwd,env:workerEnv('',serverPath),
        signal,timeout:10000,maxBuffer:512*1024})
      help=stdout+'\n'+stderr
    }catch{
      signal.throwIfAborted()
      throw Error('Could not start llama-server. Check that llama.cpp supports this Mac or select Ollama or LM Studio.')
    }
  }
  const port=await pickPort(),secret=tag(),alias='scabera-'+tag()
  signal.throwIfAborted()
  const args=flags({model,plan,alias,port,help})
  const child=spawn(serverPath,args,{env:workerEnv(secret,serverPath),cwd,windowsHide:true,shell:false,stdio:['ignore','ignore','pipe']})
  let log='',ending=false,exited=false,ready=false
  child.stderr.setEncoding('utf8').on('data',s=>{if(!ready)log=(log+s).slice(-20000)})
  child.once('error',()=>{})
  const exit=new Promise(resolve=>child.once('close',()=>{
    exited=true;resolve()
    if(ready&&!ending)unexpected()
  }))
  const stop=async()=>{
    ending=true
    if(!exited&&!child.killed)child.kill()
    if(plan.platform==='darwin'&&!exited){
      const force=setTimeout(()=>{if(!exited)child.kill('SIGKILL')},5000)
      try{await exit}finally{clearTimeout(force)}
    }else await exit
  }
  async function request(path,signal,data){
    if(exited||ending)throw Error('The local model stopped.')
    return fetch('http://127.0.0.1:'+port+path,{signal,redirect:'error',credentials:'omit',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},
      ...(data?{method:'POST',body:JSON.stringify(data)}:{})})
  }
  async function verify(signal){
    const res=await request('/v1/models',signal)
    const result=await res.json().catch(()=>null)
    return res.ok&&Array.isArray(result?.data)&&result.data.some(x=>x?.id===alias)
  }
  try{
    while(!exited){
      signal.throwIfAborted()
      const valid=await verify(AbortSignal.any([signal,AbortSignal.timeout(1800)])).catch(()=>false)
      if(valid&&!exited){
        // A service accepting unauthenticated inference must not be used.
        const check=await fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{method:'POST',body:'{}',
          headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})
        await check.body?.cancel()
        if(![401,403].includes(check.status))throw Error('Local engine did not enforce authentication.')
        signal.throwIfAborted()
        ready=true;log=''
        return {stop,model,plan,async chat({messages,emit,onProcessing,signal}){
          if(!await verify(signal))throw Error('Unexpected local engine. Reload the model.')
          const response=await request('/v1/chat/completions',signal,{model:alias,messages,stream:true,stream_options:{include_usage:true}})
          if(!response.ok){
            const detail=await response.json().catch(()=>({}))
            if(/context|too long|too many tokens/i.test(detail?.error?.message||''))throw Error('This input exceeds the local context. Shorten it or omit earlier messages.')
            throw Error('Local model returned HTTP '+response.status+'. Check the model and request length.')
          }
          return readStream(response.body,false,emit,onProcessing)
        }}
      }
      await delay(350,undefined,{signal})
    }
    throw failure(log,plan)
  }catch(e){await stop();throw e}
}

export function createRuntime(notify,deps={}){
  const weights=deps.weights||localWeights, start=deps.launch||launch
  const available=deps.installed||installed
  const measure=deps.machine||machine,blocks=deps.inspect||inspect
  const initial=()=>available()?idle:{state:'unavailable',message:missing}
  let state=initial()
  let worker=null,task=null,closed=false
  const publish=next=>{state=next;notify({...state})}
  const readyState=()=>worker?{state:'ready',name:worker.model.name,modelId:worker.model.modelId,detail:worker.detail}:idle
  const release=async()=>{
    const old=worker
    if(old){worker=null;await old.stop()}
  }
  async function ensure(id,stopSignal){
    if(!available()){publish(initial());throw Error(missing)}
    if(worker?.model.modelId===id)return
    if(typeof id!=='string'||!id.startsWith('direct:'))throw Error('Choose a local GGUF from the model list.')
    const model=(await weights({signal:stopSignal})).find(f=>f.direct&&f.modelId===id)
    if(!model)throw Error('Model file unavailable. Refresh the installed models.')
    const count=await blocks(model)
    stopSignal.throwIfAborted()
    const base={name:model.name,modelId:id,started:Date.now()}
    const limit=AbortSignal.timeout(240000)
    const signal=AbortSignal.any([limit,stopSignal])
    try{
      publish({...base,state:'loading',message:worker?'Releasing the previous model…':'Checking available memory…'})
      await release()
      signal.throwIfAborted()
      for(const retry of [false,true]){
        const memory=await measure(signal)
        const plan=placement(model.sizeBytes,count,memory,retry)
        const mac=plan.platform==='darwin'
        const device=plan.gpu?(mac?'Metal requested':plan.gpu+' GPU layers'):'CPU only'
        const detail=device+' · '+plan.context.toLocaleString('en-US')+' token context'
        publish({...base,state:'loading',message:retry?(mac?'Retrying on CPU…':'Retrying with fewer GPU layers…'):'Loading weights into memory…',detail})
        try{
          const next=await start(model,plan,signal,()=>{
            if(worker===next){
              worker=null
              publish({...base,state:'error',message:'Local engine stopped. Load the model again.'})
            }
          })
          worker=Object.assign(next,{detail})
          signal.throwIfAborted()
          publish(readyState())
          return
        }catch(e){
          if(signal.aborted||retry||![errMemory,errMetal].includes(e.message)||!plan.gpu)throw e
          await delay(600,undefined,{signal})
        }
      }
    }catch(e){
      await release()
      const problem=limit.aborted?'Local load timed out. Try a smaller model.':stopSignal.aborted?'Load canceled.':e.message
      publish(stopSignal.aborted?idle:{...base,state:'error',message:problem})
      throw Error(problem)
    }
  }
  function own(action,external){
    if(closed)return Promise.reject(Error('The local engine is closing.'))
    if(task)return Promise.reject(Error('The local engine is busy in Scabera. Wait for it to finish.'))
    const ctrl=new AbortController()
    const signal=external?AbortSignal.any([ctrl.signal,external]):ctrl.signal
    const done=Promise.resolve().then(()=>{signal.throwIfAborted();return action(signal)}).finally(()=>{task=null})
    task={ctrl,done}
    return done
  }
  return {
    status:()=>({...state}),
    load:id=>own(signal=>ensure(id,signal)),
    cancel:()=>{if(state.state==='loading')task?.ctrl.abort()},
    unload:()=>own(async()=>{
      if(worker)publish({...state,state:'unloading',message:'Releasing model…'})
      await release()
      publish(initial())
    }),
    run:request=>own(async signal=>{
      await ensure(request.model,signal)
      signal.throwIfAborted()
      publish({...readyState(),state:'busy',started:Date.now(),message:'Generating a reply…'})
      try{return await worker.chat({...request,signal})}
      finally{if(worker)publish(readyState())}
    },request.signal),
    async close(){closed=true;task?.ctrl.abort();await task?.done.catch(()=>{});await release()}
  }
}
