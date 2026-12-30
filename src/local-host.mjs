import {createServer,createConnection} from 'node:net'
import {lstatSync,unlinkSync} from 'node:fs'
import {createRuntime} from './runtime.mjs'
import {channel,identify,mac,matches,nonce,valid} from './host-client.mjs'

if(process.platform!=='win32')process.umask(0o077)
const {address,secret}=identify(process.argv[2])
const peers=new Set(),connections=new Set()
let runtime,active,idle,closing=false
const server=createServer(socket=>{
  if(closing)return socket.destroy()
  connections.add(socket)
  const challenge=nonce()
  const deadline=setTimeout(()=>socket.destroy(),2000)
  const send=channel(socket,packet=>{
    if(!peers.has(send)){
      if(!valid(packet.reply)||!matches(packet.proof,mac(secret,'client:'+challenge+':'+packet.reply)))return socket.destroy()
      clearTimeout(deadline)
      clearTimeout(idle)
      peers.add(send)
      send({proof:mac(secret,'server:'+packet.reply+':'+challenge),state:runtime.status()})
      return
    }
    if(packet.op==='cancel'){
      if(active?.op==='load'||runtime.status().state==='loading')runtime.cancel()
      return
    }
    if(!Number.isSafeInteger(packet.id)||packet.id<1)return socket.destroy()
    if(packet.op==='abort'){
      if(active?.owner===send&&active.id===packet.id)cancelOwned(send)
      return
    }
    dispatch(send,packet).catch(()=>socket.destroy())
  })
  socket.once('close',()=>{
    clearTimeout(deadline)
    connections.delete(socket)
    if(peers.delete(send)){
      cancelOwned(send)
      if(!peers.size&&!closing)idle=setTimeout(shutdown,1200)
    }
  })
  send({challenge})
})
server.maxConnections=16

function cancelOwned(owner){
  if(active?.owner!==owner)return
  if(active.op==='run')active.ctrl.abort()
  if(active.op==='load')runtime.cancel()
}
function checkInput({op,model,messages}){
  if(!['run','load','unload'].includes(op))throw Error('Unknown local engine command.')
  if(op==='unload')return
  if(typeof model!=='string'||!model.length||model.length>2048||/[\0\r\n]/.test(model))throw Error('Choose a local model.')
  if(op!=='run')return
  if(!Array.isArray(messages)||!messages.length||messages.length>32||
    messages.some(m=>!m||!['user','assistant','system'].includes(m.role)||typeof m.content!=='string')||
    messages.reduce((total,m)=>total+m.content.length,0)>180000)throw Error('Invalid local chat request.')
}
async function dispatch(send,packet){
  const {id,op,model,messages}=packet
  const result=(value,error)=>send({id,kind:'result',value,error})
  if(active)return result(null,'A Scabera app is using the local engine. Wait for it to finish.')
  const ctrl=new AbortController()
  active={id,owner:send,op,ctrl}
  try{
    checkInput(packet)
    if(op==='load'){await runtime.load(model);result();return}
    if(op==='unload'){await runtime.unload();result();return}
    const value=await runtime.run({
      model,messages:messages.map(({role,content})=>({role,content})),signal:ctrl.signal,
      emit:text=>{if(!ctrl.signal.aborted&&typeof text==='string')send({id,kind:'chunk',text})},
      onProcessing:()=>{if(!ctrl.signal.aborted)send({id,kind:'processing'})}
    })
    result(value)
  }catch(e){
    result(null,String(e?.message||'Local runtime error.').replace(/(?:sk-|Bearer\s+|eyJ)[\w./+=_-]{10,}/gi,'[redacted]').slice(0,320))
  }finally{active=null}
}
function broadcast(state){
  for(const send of peers)send({kind:'state',state})
}
async function shutdown(){
  if(closing)return
  closing=true
  clearTimeout(idle)
  for(const socket of connections)socket.destroy()
  if(active)cancelOwned(active.owner)
  // Hold the exclusive pipe while releasing model memory. A fresh client will retry.
  try{await runtime?.close()}finally{
    server.close(()=>process.exit(0))
  }
}
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
function listen(){server.listen({path:address,exclusive:true})}
let recovered=false
server.on('error',error=>{
  if(runtime)return void shutdown()
  if(process.platform==='win32'||error.code!=='EADDRINUSE'||recovered)process.exit(1)
  // A hard exit leaves a Unix socket behind. Never unlink a listening peer,
  // a replacement inode, a regular file, a symlink or another user's socket.
  recovered=true
  try{
    const previous=lstatSync(address)
    if(!previous.isSocket()||previous.uid!==process.getuid())process.exit(1)
    const peer=createConnection(address)
    peer.setTimeout(1500,()=>process.exit(1))
    peer.once('connect',()=>process.exit(0))
    peer.once('error',e=>{
      if(e.code!=='ECONNREFUSED')process.exit(1)
      try{
        const now=lstatSync(address)
        if(!now.isSocket()||previous.dev!==now.dev||previous.ino!==now.ino||previous.ctimeMs!==now.ctimeMs)process.exit(1)
        unlinkSync(address)
        listen()
      }catch{process.exit(1)}
    })
  }catch{process.exit(1)}
})
server.once('listening',()=>{
  runtime=createRuntime(broadcast)
  idle=setTimeout(shutdown,9000)
})
listen()
