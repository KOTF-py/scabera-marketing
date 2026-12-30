import {createInterface} from 'node:readline'
import {launch} from './process.mjs'
export function rpc(o,args,env,listener,acp=false){
  const proc=(o.transport??launch)(o.exe,args,o.cwd,o.signal,env)
  const pending=new Map()
  let seq=1,failure
  const label={google:'Antigravity',mistral:'Vibe',openai:'Codex'}[o.id]
  proc.stderr.resume()
  function end(e){
    if(failure)return
    failure=e
    for(const job of pending.values())job.reject(e)
    pending.clear()
    if(proc.exitCode===null&&!proc.killed)proc.kill()
    o.signal.removeEventListener('abort',cancel)
  }
  function cancel(){end(o.signal.reason)}
  o.signal.addEventListener('abort',cancel,{once:true})
  const close=()=>end(Error(label+' closed. Verify your sign-in and CLI version.'))
  proc.once('error',close)
  proc.once('close',close)
  function write(x){
    if(failure) throw failure
    proc.stdin.write(JSON.stringify(acp?{jsonrpc:'2.0',...x}:x)+'\n')
  }
  function wait(key,fn){
    if(failure)return Promise.reject(failure)
    const p=new Promise((resolve,reject)=>pending.set(key,{resolve,reject}))
    if(fn)fn()
    return p
  }
  function resolve(key,value,error){
    const job=pending.get(key)
    if(!job)return
    pending.delete(key)
    if(error)job.reject(error);else job.resolve(value)
  }
  function call(method,params={}){
    const id=seq++
    return wait(id,()=>write({id,method,params}))
  }
  createInterface({input:proc.stdout,crlfDelay:Infinity}).on('line',line=>{
    if(failure||!line.trim().startsWith('{'))return
    try{
      const m=JSON.parse(line)
      if(!m.method){
        if(m.error) {
          const reason=/auth|log.?in|sign.?in|credential/i.test(m.error.message||'')?'Sign in through the official agent.':'Check your agent version and model access.'
          resolve(m.id,null,Error(label+' rejected the request ('+Number(m.error.code)+'). '+reason))
        }else resolve(m.id,m.result)
        return
      }
      if(m.id!=null){
        const result=decline(m.method)
        write(result?{id:m.id,result}:{id:m.id,error:{code:-32601,message:'Unsupported in chat mode'}})
        return
      }
      listener(m.method,m.params||{},resolve)
    }catch{end(Error(label+' returned an invalid response.'))}
  })
  return {call,write,wait,close}
}
export function decline(method){
  switch(method){
    case 'session/request_permission':return {outcome:{outcome:'cancelled'}}
    case 'item/fileChange/requestApproval':
    case 'item/commandExecution/requestApproval':return {decision:'decline'}
    case 'item/permissions/requestApproval':return {permissions:{},scope:'turn'}
    case 'item/tool/requestUserInput':return {answers:{}}
    case 'mcpServer/elicitation/request':return {action:'decline',content:null}
  }
}
