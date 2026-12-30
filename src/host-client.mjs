import {createConnection} from 'node:net'
import {spawn} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync,linkSync,unlinkSync,lstatSync} from 'node:fs'
import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto'
import {join,isAbsolute,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

const MAX_FRAME=1024*1024
export const nonce=()=>randomBytes(32).toString('hex')
export const valid=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
export const mac=(secret,text)=>createHmac('sha256',secret).update(text).digest('hex')
export const matches=(a,b)=>valid(a)&&valid(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
export function socketAddress(secret,platform=process.platform){
  const id='scabera-host-v1-'+mac(secret,'pipe').slice(0,32)
  // macOS TMPDIR can exceed the native socket path limit all by itself.
  return platform==='win32'?'\\\\.\\pipe\\'+id:'/tmp/'+id+'/host.sock'
}
function privateSocketFolder(address){
  const dir=dirname(address)
  try{mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  const info=lstatSync(dir)
  if(!info.isDirectory()||info.uid!==process.getuid()||(info.mode&0o077))
    throw Error('Cannot create a private local runtime socket directory.')
}
export function identify(dir,create=false){
  if(!isAbsolute(dir))throw Error('Missing local runtime directory.')
  const file=join(dir,'host-v1.key')
  if(create)mkdirSync(dir,{recursive:true,mode:0o700})
  let secret
  try{secret=readFileSync(file,'utf8')}catch(e){
    if(e.code!=='ENOENT'||!create)throw e
    // Atomically publish one complete key, even if both applications start together.
    const temp=join(dir,'host-'+nonce()+'.tmp')
    writeFileSync(temp,nonce(),{mode:0o600,flag:'wx'})
    try{linkSync(temp,file)}catch(err){if(err.code!=='EEXIST')throw err}finally{unlinkSync(temp)}
    secret=readFileSync(file,'utf8')
  }
  if(!valid(secret))throw Error('Invalid local runtime identity.')
  const address=socketAddress(secret)
  if(process.platform!=='win32')privateSocketFolder(address)
  return {secret,address}
}

// One JSON frame per line. A blocked or malformed peer cannot grow memory indefinitely.
export function channel(socket,receive){
  let pending=''
  socket.setEncoding('utf8')
  socket.on('error',()=>socket.destroy())
  socket.on('data',chunk=>{
    pending+=chunk
    try{
      let i
      while((i=pending.indexOf('\n'))>=0){
        if(i>MAX_FRAME)throw Error()
        const frame=pending.slice(0,i)
        pending=pending.slice(i+1)
        if(Buffer.byteLength(frame)>MAX_FRAME)throw Error()
        receive(JSON.parse(frame))
        if(socket.destroyed)return
      }
      if(pending.length>MAX_FRAME)throw Error()
    }catch{socket.destroy()}
  })
  return packet=>{
    if(socket.destroyed)return false
    const frame=JSON.stringify(packet)+'\n'
    if(Buffer.byteLength(frame)>MAX_FRAME||socket.writableLength>4*MAX_FRAME){
      socket.destroy()
      return false
    }
    socket.write(frame)
    return true
  }
}

export function hostEnv(source=process.env,platform=process.platform){
  if(platform==='darwin'){
    const env=Object.fromEntries(Object.entries(source).filter(([key])=>
      /^(HOME|USER|LOGNAME|TMPDIR|LANG|LC_ALL|LC_CTYPE|__CF_USER_TEXT_ENCODING|HF_HOME|HF_HUB_CACHE|HUGGINGFACE_HUB_CACHE)$/.test(key)))
    return {...env,PATH:'/usr/bin:/bin:/usr/sbin:/sbin',ELECTRON_RUN_AS_NODE:'1'}
  }
  const env=Object.fromEntries(Object.entries(source).filter(([key])=>
    /^(Path|APPDATA|LOCALAPPDATA|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|USERNAME|COMPUTERNAME|SystemRoot|SystemDrive|WINDIR|COMSPEC|PATHEXT|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|PROGRAMW6432|TEMP|TMP|LANG|LC_ALL|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|OS|CUDA_VISIBLE_DEVICES|HF_HOME|HF_HUB_CACHE|HUGGINGFACE_HUB_CACHE|OLLAMA_MODELS)$/i.test(key)))
  return {...env,ELECTRON_RUN_AS_NODE:'1'}
}
function launch(entry,dir){
  if(!isAbsolute(entry))throw Error('Missing runtime entry.')
  const child=spawn(process.execPath,[entry,dir],{cwd:dir,env:hostEnv(),
    detached:true,windowsHide:true,stdio:'ignore',shell:false})
  child.on('error',()=>{}) // The pipe retry loop reports a bounded startup error to both apps.
  child.unref()
}

export function createHostClient({entry,notify=()=>{},dir}){
  let ready=false,closed=false,opening=null,socket=null,send=null,state,serial=0
  const requests=new Map()
  const gone=()=>Error('The local model service disconnected. Your request was not repeated.')
  function dial({address,secret}){
    return new Promise((resolve,reject)=>{
      const peer=createConnection(address)
      socket=peer
      let challenge,reply
      const timer=setTimeout(()=>peer.destroy(),1800)
      peer.once('close',()=>{
        clearTimeout(timer)
        if(socket!==peer)return
        const lost=ready
        socket=null;ready=false;send=null
        reject(gone())
        for(const req of [...requests.values()])req.finish(gone())
        if(lost&&!closed){
          notify({state:'unavailable',message:'Scabera lost its local engine connection. Reconnecting…'})
          const retry=setTimeout(()=>connect().catch(()=>{}),250)
          retry.unref()
        }
      })
      const write=channel(peer,packet=>{
        if(!ready){
          if(!challenge){
            if(!valid(packet.challenge))return peer.destroy()
            challenge=packet.challenge;reply=nonce()
            write({reply,proof:mac(secret,'client:'+challenge+':'+reply)})
            return
          }
          if(!matches(packet.proof,mac(secret,'server:'+reply+':'+challenge)))return peer.destroy()
          clearTimeout(timer)
          ready=true;send=write;state=packet.state;resolve(state);notify(state)
          return
        }
        if(packet.kind==='state'){state=packet.state;notify(state);return}
        const request=requests.get(packet.id)
        if(!request)return
        if(packet.kind==='chunk')request.emit?.(packet.text)
        if(packet.kind==='processing')request.onProcessing?.()
        if(packet.kind==='result')request.finish(packet.error?Error(packet.error):null,packet.value)
      })
    })
  }
  async function bootstrap(){
    const identity=identify(dir,true)
    const start=Date.now()
    let lastSpawn=0
    while(!closed&&Date.now()-start<8500){
      try{return await dial(identity)}catch{}
      if(!closed&&Date.now()-lastSpawn>2600){
        launch(entry,dir)
        lastSpawn=Date.now()
      }
      await delay(110)
    }
    throw Error(closed?'Local service closed.':'Could not start the local model service. Reopen Scabera and retry.')
  }
  async function connect(){
    if(closed)throw Error('Local service closed.')
    if(ready&&socket&&!socket.destroyed)return state
    if(ready)throw gone()
    if(!opening)opening=bootstrap().finally(()=>{opening=null})
    return opening
  }
  async function request(op,{model,messages,signal,emit,onProcessing}={}){
    signal?.throwIfAborted()
    await connect()
    signal?.throwIfAborted()
    if(closed||!ready||!send||socket.destroyed)throw gone()
    if(requests.size>=8)throw Error('Too many local requests. Wait for the current one to finish.')
    const id=++serial
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{
        if(!requests.delete(id))return
        clearTimeout(timer)
        signal?.removeEventListener('abort',abort)
        if(error)reject(error)
        else resolve(value)
      }
      const abort=()=>{
        send?.({op:'abort',id})
        finish(signal?.reason||Error('Local request timed out.'))
      }
      const timer=setTimeout(abort,op==='run'?620000:360000)
      signal?.addEventListener('abort',abort,{once:true})
      requests.set(id,{finish,emit,onProcessing})
      if(!send({op,id,model,messages}))finish(gone())
    })
  }
  return {connect,
    load:model=>request('load',{model}),unload:()=>request('unload'),
    run:opts=>request('run',opts),
    cancel(){if(ready&&!closed)send?.({op:'cancel'})},
    close(){
      closed=true
      for(const req of [...requests.values()])req.finish(gone())
      socket?.destroy()
    }
  }
}
