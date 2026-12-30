import {PassThrough,Writable} from 'node:stream'
import {EventEmitter} from 'node:events'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {acpProbe,acpRun,googleUsage} from '../src/providers/acp.mjs'
import {codexProbe,codexRun,codexUsage} from '../src/providers/codex.mjs'
function fixture(id,handler) {
  const calls=[]
  let output=''
  function transport(exe,args,cwd,signal,env){
    const c=new EventEmitter()
    c.exitCode=null
    c.stdout=new PassThrough()
    c.stderr=new PassThrough()
    c.kill=()=>{c.stdout.end();c.stderr.end();c.exitCode=0;c.emit('close',0)}
    const send=x=>c.stdout.write(JSON.stringify(x)+'\n')
    c.stdin=new Writable({write(data,_,callback){
      const m=JSON.parse(data.toString())
      calls.push(m)
      queueMicrotask(()=>handler(m,result=>send({id:m.id,result}),send,env))
      callback()
    }})
    return c
  }
  return {calls,read:()=>output,options:{id,exe:'fixture',cwd:'unused',model:'test-x',signal:AbortSignal.timeout(2500),transport,emit:chunk=>output+=chunk,prompt:'fixture'}}
}
test('Codex usage authenticates and reads limits without listing models or starting work',async()=>{
  const mock=fixture('openai',(m,reply)=>{
    if(m.method==='initialize')reply({})
    if(m.method==='account/read')reply({account:{type:'chatgpt'}})
    if(m.method==='account/rateLimits/read')reply({rateLimits:{limitId:'special',primary:{usedPercent:72}}})
  })
  const meters=await codexUsage(mock.options)
  assert.deepEqual(mock.calls.map(m=>m.method),['initialize','initialized','account/read','account/rateLimits/read'])
  assert.equal(meters[0].key,'special:primary')
  assert.equal(meters[0].used,72)
  const bad=fixture('openai',(m,reply)=>{if(m.id)reply({account:{type:'apiKey'}})})
  await assert.rejects(codexUsage(bad.options),/ChatGPT/)
  assert.deepEqual(bad.calls.map(m=>m.method),['initialize','initialized','account/read'])
})
test('Codex model discovery never advances the quota observation time',async t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const mock=fixture('openai',(m,reply)=>{
    if(m.method==='initialize')reply({})
    if(m.method==='account/read')reply({account:{type:'chatgpt'}})
    if(m.method==='account/rateLimits/read')reply({rateLimits:{primary:{usedPercent:50}}})
    if(m.method==='model/list'){now=3500;reply({data:[{id:'sample'}]})}
  })
  const probe=await codexProbe(mock.options)
  assert.equal(probe.metersAt,1000)
  assert.equal(probe.models.length,1)
  assert.equal(now,3500)
})
function googleFixture(raw,code=0){
  return (exe,args)=>{
    assert.deepEqual(args,['usage','--json'])
    const child=new EventEmitter()
    child.stdin=new PassThrough()
    child.stdout=new PassThrough()
    child.stderr=new PassThrough()
    queueMicrotask(()=>{child.stdout.end(raw);child.emit('close',code)})
    return child
  }
}
const usageJSON=JSON.stringify({command:{data:{groups:[{name:'Gemini',buckets:[{id:'test',window:'5h',remaining_fraction:0.25}]}]}}})
test('Google usage-only command never opens a session or treats invalid CLI results as fresh allowance',async()=>{
  const options={id:'google',signal:AbortSignal.timeout(2500)}
  const meters=await googleUsage({...options,transport:googleFixture(usageJSON)})
  assert.equal(meters[0].used,75)
  assert.deepEqual(await googleUsage({...options,transport:googleFixture(usageJSON,1)}),[])
  assert.deepEqual(await googleUsage({...options,transport:googleFixture('unexpected output')}),[])
})
test('Google usage is timestamped before slower ACP discovery completes',async t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const mock=fixture('google',(m,reply)=>{
    if(m.method==='initialize')reply({})
    if(m.method==='session/new')setImmediate(()=>{now=4800;reply({sessionId:'s'})})
  })
  const transport=(exe,args,...rest)=>(args[0]==='usage'?googleFixture(usageJSON):mock.options.transport)(exe,args,...rest)
  const probe=await acpProbe({...mock.options,transport})
  assert.equal(probe.metersAt,1000)
  assert.equal(probe.meters[0].used,75)
  assert.equal(now,4800)
})
test('Codex stream over offline RPC honors ChatGPT-only login and single final result',async()=>{
  const mock=fixture('openai',(m,reply,send)=>{
    if(m.method==='initialize')reply({})
    if(m.method==='account/read')reply({account:{type:'chatgpt'}})
    if(m.method==='thread/start'){
      assert(m.params.ephemeral);assert.equal(m.params.sandbox,'read-only')
      reply({model:'test-x',modelProvider:'openai',thread:{id:'t'}})
    }
    if(m.method==='turn/start'){
      reply({turn:{id:'turn'}})
      send({method:'account/rateLimits/updated',params:{rateLimits:{limitId:'other',secondary:{usedPercent:30}}}})
      send({method:'item/agentMessage/delta',params:{threadId:'t',delta:'text'}})
      send({method:'item/completed',params:{threadId:'t',item:{type:'agentMessage',text:'text'}}})
      send({method:'turn/completed',params:{threadId:'t',turn:{status:'completed'}}})
    }
  })
  let changed
  await codexRun({...mock.options,onMeters:meters=>changed=meters})
  assert.equal(changed[0].key,'other:secondary')
  assert.equal(mock.read(),'text')
  const bad=fixture('openai',(m,reply)=>{if(m.id)reply({account:{type:'apiKey'}})})
  await assert.rejects(codexRun(bad.options),/ChatGPT/)
  assert(!bad.calls.some(m=>m.method==='turn/start'))
})
for(const id of ['google','mistral'])test(id+' ACP chat with offline stream, tool request and no model preference writes for Vibe',async()=>{
  const mock=fixture(id,(m,reply,send,env)=>{
    if(m.method==='initialize')reply({protocolVersion:1})
    if(m.method==='session/new')reply({sessionId:'s',configOptions:[{id:'model',currentValue:env.VIBE_ACTIVE_MODEL||'old'}]})
    if(m.method==='session/set_config_option')reply({configOptions:[{id:'model',currentValue:m.params.value}]})
    if(m.method==='session/prompt'){
      send({id:900,method:'session/request_permission',params:{}})
      send({method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'hidden'}}}})
      send({method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'reply'}}}})
      reply({stopReason:'end_turn'})
    }
  })
  await acpRun(mock.options)
  assert.equal(mock.read(),'reply')
  assert.equal(mock.calls.some(m=>m.method==='session/set_config_option'),id==='google')
  assert.deepEqual(mock.calls.find(m=>m.id===900).result,{outcome:{outcome:'cancelled'}})
})
