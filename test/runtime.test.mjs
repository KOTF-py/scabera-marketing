import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {createRuntime,placement,flags,macServer,macMemory,machine,workerEnv} from '../src/runtime.mjs'
import {engine} from '../src/engine.mjs'
import {openHistory} from '../src/history.mjs'

const headroom={free:[6109,5456,5643],commit:14000,ram:4700}
const a={modelId:'direct:a',path:'stub/a',name:'A',direct:true,sizeBytes:15*1024**3}
const b={...a,modelId:'direct:b',name:'B'}
const MiB=1024**2
const help='--offline --no-webui --no-slots --api-key --no-warmup --no-mmproj --no-agent --fit --device'

test('Mac discovery checks only known installation trees and executable files',()=>{
  const bin='/opt/homebrew/bin/llama-server'
  const cellar='/opt/homebrew/Cellar/llama.cpp/123/bin/llama-server'
  const intel='/usr/local/bin/llama-server'
  const local='/profiles/test/.unsloth/llama.cpp/build/bin/llama-server'
  const values=new Map([[bin,cellar],[intel,intel],[local,local]])
  const opts={home:'/profiles/test',arch:'arm64',resolve:p=>{
    if(!values.has(p))throw Error('missing')
    return values.get(p)
  },stat:()=>({mode:0o755,isFile:()=>true}),access:()=>{}}
  assert.equal(macServer(opts),cellar)
  assert.equal(macServer({...opts,arch:'x64'}),intel)
  values.set(bin,'/private/other/llama-server')
  assert.equal(macServer(opts),intel)
  values.delete(intel)
  assert.equal(macServer(opts),local)
  assert.equal(macServer({...opts,stat:()=>({mode:0o777,isFile:()=>true})}),null)
  assert.equal(macServer({...opts,access:()=>{throw Error('no permission')}}),null)
  values.clear()
  assert.equal(macServer(opts),null)
})
test('Mac measurement uses only vm_stat and avoids counting the same memory twice',async()=>{
  const stats='page size of 16384 bytes\nPages free: 131072.\nPages inactive: 262144.\nFile-backed pages: 131072.'
  const calls=[]
  const result=await machine(undefined,{platform:'darwin',run:async file=>{
    calls.push(file)
    return {stdout:stats}
  }})
  assert.deepEqual(calls,['/usr/bin/vm_stat'])
  assert.equal(result.platform,'darwin')
  const physical=8192*MiB
  assert.equal(macMemory({stats,physical,free:2048*MiB}).ram,3072)
  assert.equal(macMemory({stats,physical,free:4096*MiB}).ram,4096)
  assert.equal(macMemory({physical,free:2048*MiB}).ram,2048)
  assert.throws(()=>placement(a.sizeBytes,32,macMemory({physical,free:physical})),/memory/)
})
test('Apple Silicon requests Metal, Intel and the fallback use CPU without CUDA options',()=>{
  const free=12288*MiB
  for(const [arch,reduced,expected] of [['arm64',false,33],['arm64',true,0],['x64',false,0]]){
    const plan=placement(4096*MiB,32,macMemory({arch,free,physical:free}),reduced)
    assert.equal(plan.gpu,expected)
    const args=flags({plan,model:a,port:15743,alias:'local-test',help})
    for(const name of ['--offline','--no-webui','--no-agent','--no-mmproj','--no-slots'])assert(args.includes(name))
    for(const name of ['--tensor-split','--split-mode','--load-mode','--api-key'])assert(!args.includes(name))
    assert.equal(args[args.indexOf('--gpu-layers')+1],String(expected))
    assert.equal(args.includes('--device'),!expected)
    assert.equal(args[args.indexOf('--host')+1],'127.0.0.1')
    assert.throws(()=>flags({plan,model:a,help:'--api-key --no-slots'}),/local-only options/)
  }
  const env=workerEnv('test-key','/opt/homebrew/bin/llama-server',{platform:'darwin',
    source:{HOME:'/profiles/test',TMPDIR:'/private/tmp',PATH:'untrusted',DYLD_INSERT_LIBRARIES:'bad',HF_TOKEN:'excluded'}})
  assert.equal(env.TMPDIR,'/private/tmp')
  assert.equal(env.LLAMA_API_KEY,'test-key')
  assert.equal(env.HF_HUB_OFFLINE,'1')
  assert(!JSON.stringify(env).includes('untrusted'))
  assert(!env.DYLD_INSERT_LIBRARIES&&!env.HF_TOKEN&&!env.CUDA_DEVICE_ORDER)
})
test('Missing file runtime names the other local choices and does not launch a worker',async t=>{
  const {runtime,workers}=instance(t,{installed:()=>false})
  assert.equal(runtime.status().state,'unavailable')
  await assert.rejects(runtime.load(a.modelId),/Ollama or LM Studio/)
  await runtime.unload()
  assert.equal(runtime.status().state,'unavailable')
  assert.equal(workers.length,0)
})
test('A Metal startup failure retries once on CPU with a smaller context',async t=>{
  const plans=[]
  const {runtime,events}=instance(t,{
    machine:async()=>({platform:'darwin',metal:true,ram:24576}),
    launch:async(model,plan)=>{
      plans.push(plan)
      if(plan.gpu)throw Error('Metal was unavailable to the installed llama.cpp engine.')
      return {model,plan,stop:async()=>{}}
    }
  })
  await runtime.load(a.modelId)
  assert.deepEqual(plans.map(p=>[p.gpu,p.context]),[[53,8192],[0,2048]])
  assert.match(runtime.status().detail,/CPU only/)
  assert.ok(events.some(e=>e.message==='Retrying on CPU…'))
})
function instance(t,more={}){
  const events=[],workers=[]
  const runtime=createRuntime(s=>events.push({...s}),{
    installed:()=>true,weights:async()=>[a,b],machine:async()=>headroom,inspect:async()=>52,
    launch:async(model,plan,signal,crash)=>{
      const state={model,plan,crash}
      workers.push(state)
      return {...state,stop:async()=>{state.stopped=true},chat:async({emit,signal})=>{
        await delay(15,undefined,{signal})
        emit(model.name)
        return {tokens:1}
      }}
    },...more
  })
  t.after(()=>runtime.close())
  return {runtime,events,workers}
}
test('Direct placement uses real memory headroom instead of a WDDM free-memory estimate',()=>{
  const plan=placement(a.sizeBytes,52,headroom)
  assert(plan.gpu>0&&plan.gpu<40)
  assert.equal(plan.context,8192)
  assert(placement(a.sizeBytes,52,headroom,true).gpu<plan.gpu)
  assert.equal(placement(a.sizeBytes,52,{...headroom,free:[]}).gpu,0)
  assert.throws(()=>placement(a.sizeBytes,52,{...headroom,commit:1500}),/memory/)
  const args=flags({plan,model:a,port:15743,alias:'local-test'})
  for(const name of ['--offline','--no-webui','--no-agent','--no-mmproj','--no-slots'])assert(args.includes(name))
  assert.equal(args[args.indexOf('--host')+1],'127.0.0.1')
  assert.equal(args[args.indexOf('--model')+1],a.path)
  assert(!args.includes('--api-key'))
})
test('Switch preflights a file, releases the previous worker, and ignores old exit events',async t=>{
  const {runtime,workers}=instance(t)
  await runtime.load(a.modelId)
  await runtime.load(a.modelId)
  assert.equal(workers.length,1)
  await assert.rejects(runtime.load('direct:../../file'),/unavailable/)
  assert(!workers[0].stopped)
  await runtime.load(b.modelId)
  assert(workers[0].stopped)
  workers[0].crash()
  assert.equal(runtime.status().modelId,b.modelId)
  workers[1].crash()
  assert.equal(runtime.status().state,'error')
  await runtime.unload()
  assert.equal(runtime.status().state,'idle')
})
test('Cold runs load the selected file. A busy engine cannot be switched or unloaded',async t=>{
  const {runtime,workers,events}=instance(t)
  let text=''
  const answer=runtime.run({model:a.modelId,emit:x=>text+=x})
  await assert.rejects(runtime.unload(),/busy/)
  await assert.rejects(runtime.load(b.modelId),/busy/)
  assert.deepEqual(await answer,{tokens:1})
  assert.equal(text,'A')
  assert.deepEqual(events.slice(-3).map(e=>e.state),['ready','busy','ready'])
  await runtime.close()
  assert(workers[0].stopped)
})
test('Interrupting a load returns to idle with no automatic restart',async t=>{
  let count=0
  const started=Promise.withResolvers()
  const {runtime}=instance(t,{launch:async(m,p,signal)=>{
    count++;started.resolve();await delay(5000,undefined,{signal})
  }})
  const loading=runtime.load(a.modelId)
  await started.promise
  runtime.cancel()
  await assert.rejects(loading,/canceled/)
  assert.equal(runtime.status().state,'idle')
  assert.equal(count,1)
})
test('Engine keeps Studio optional, routes by inventory id and rejects arbitrary paths',async t=>{
  const {runtime}=instance(t)
  let studioCalls=0
  const finish=Promise.withResolvers()
  const desk=engine(openHistory(':memory:'),e=>{if(e.kind==='complete')finish.resolve(e.view)},{drivers:{
    unsloth:[async()=>({models:[],inventory:[a,b],status:'Optional Studio offline'}),async()=>{studioCalls++}]
  },host:{...runtime,connect:async()=>runtime.status()},library:[{id:'one',title:'Draft',instructions:'Draft.'},{id:'two',title:'Review',instructions:'Review.'}]})
  await desk.check('unsloth')
  const p=desk.view().providers.find(p=>p.id==='unsloth')
  assert.equal(p.studioStatus,'Optional Studio offline')
  assert.deepEqual(p.models.map(m=>m.id),[a.modelId,b.modelId])
  assert.throws(()=>desk.loadModel('C:/user/other.gguf'))
  desk.start({text:'work',brandId:desk.view().brand.id,name:'Headline review',skills:['one','two'],targets:[{id:'unsloth',model:a.modelId},{id:'unsloth',model:b.modelId}]})
  const view=await finish.promise
  assert.deepEqual(view.messages.slice(1).map(m=>m.text),['A','B'])
  assert.equal(studioCalls,0)
  desk.close()
})
