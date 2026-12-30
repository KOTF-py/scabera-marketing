const base={ollama:'http://127.0.0.1:11434',lmstudio:'http://127.0.0.1:1234'}
export function assertDirect(service){
  if(process.env.NODE_USE_ENV_PROXY==='1'||process.execArgv.some(arg=>/^--use[-_]env[-_]proxy$/.test(arg))||
    /(?:^|\s)--use[-_]env[-_]proxy(?:$|\s)/.test((process.env.NODE_OPTIONS||'').replaceAll('"',''))){
    throw Error('Disable Node proxy mode to connect directly to '+service+'.')
  }
}
// JSON syntax errors include response fragments. Keep them out of saved errors and the UI.
function decode(text){
  let value
  try{value=JSON.parse(text)}catch{}
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('The local server returned an invalid response.')
  return value
}
function remote(x){
  return !!(x.remote_host || x.remote_model || x.type==='cloud' || /(?:-cloud|:cloud)(?:$|[-:])/i.test(x.name||x.id||''))
}
async function request(id,path,signal,data) {
  if(!Object.hasOwn(base,id)) throw Error('Unknown local service')
  assertDirect(id==='ollama'?'Ollama':'LM Studio')
  const opts={signal,redirect:'error',headers:{'Content-Type':'application/json'}}
  if(data) Object.assign(opts,{method:'POST',body:JSON.stringify(data)})
  let res
  try { res=await fetch(base[id]+path,opts) } catch(err){
    if(signal?.aborted) throw err
    throw Error(id==='ollama'?'Start Ollama on port 11434, then refresh.':'Start the LM Studio server on port 1234, then refresh.')
  }
  if(!res.ok) throw Error((id==='ollama'?'Ollama':'LM Studio')+' returned HTTP '+res.status+'. Check the model and local server.')
  return res
}
export async function localProbe({id,signal}){
  const ollama=id==='ollama'
  const response=await request(id,ollama?'/api/tags':'/v1/models',signal)
  const json=decode(await response.text())
  const list=ollama?json.models:json.data
  const models=(list||[]).filter(x=>!remote(x)&&(!x.type||x.type==='llm'||x.type==='model'))
    .map(x=>({id:ollama?x.name:x.id,name:ollama?x.name:x.id})).filter(x=>typeof x.id==='string'&&!/embed(?:ding)?[-:_]/i.test(x.id))
  return {models,status: models.length ? models.length+' local model'+(models.length===1?'':'s') : 'No chat models available. Load one, then refresh.'}
}
export async function readStream(body,ollama,emit,onProcessing) {
  let buffer='', done=false, stats={}, emitted=false,processing=false
  function line(s){
    s=s.trim()
    if(!s || done || (!ollama&&!s.startsWith('data:'))) return
    if(!ollama) s=s.slice(5).trim()
    if(s==='[DONE]'){done=true;return}
    const x=decode(s)
    if(x.error) throw Error('Local inference failed. Check the server and available memory.')
    if(!processing&&!emitted&&(ollama?x.message?.thinking:x.choices?.[0]?.delta?.reasoning_content)){
      processing=true
      onProcessing?.()
    }
    const delta=ollama?x.message?.content:x.choices?.[0]?.delta?.content
    if(typeof delta==='string'&&delta){emit(delta);emitted=true}
    const reason=ollama?x.done_reason:x.choices?.[0]?.finish_reason
    if(reason&&reason!=='stop'){
      if(['length','max_tokens','limit'].includes(reason))
        throw Error('The model reached its token limit. The reply is incomplete. Shorten the request and retry.')
      throw Error('The local server stopped before completing the reply. Try another chat model.')
    }
    if(ollama && x.done) {
      done=true
      if(Number.isFinite(x.eval_count)) stats.tokens=x.eval_count
      if(x.eval_duration>0&&x.eval_count>0) stats.speed=Number((x.eval_count*1e9/x.eval_duration).toFixed(1))
    }
    if(!ollama && x.usage?.completion_tokens) stats.tokens=x.usage.completion_tokens
  }
  for await (const part of body.pipeThrough(new TextDecoderStream())) {
    buffer+=part
    const lines=buffer.split('\n');buffer=lines.pop()
    lines.forEach(line)
    if(done)break
    if(buffer.length>4_000_000)throw Error('Local server returned an oversized event.')
  }
  line(buffer)
  if(!done||!emitted) throw Error('The local server did not finish a text reply. Try another chat model.')
  return stats
}
export async function localRun({id,signal,model,messages,emit,onProcessing}){
  const ol=id==='ollama'
  if(ol) {
    const details=decode(await (await request(id,'/api/show',signal,{model})).text())
    if(remote({...details,name:model})) throw Error('Remote Ollama models are disabled.')
  }
  const res=await request(id,ol?'/api/chat':'/v1/chat/completions',signal,
    {model,messages,stream:true,...(ol?{keep_alive:'2m'}:{})})
  return readStream(res.body,ol,emit,onProcessing)
}
