import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {engine} from '../src/engine.mjs'
import {openHistory} from '../src/history.mjs'

const targets=['alpha','beta'].map(model=>({id:'ollama',model}))
const states=row=>row.stats.trace.map(t=>t.state)
async function setup(t,run,path=':memory:'){
  const events=[]
  const driver=[async()=>({models:targets.map(({model})=>({id:model,name:model}))}),run]
  let finished
  const desk=engine(openHistory(path),e=>{
    events.push(structuredClone(e))
    if(e.kind==='complete')finished.resolve(e.view)
  },{drivers:{ollama:driver},library:[{id:'draft',title:'Draft',instructions:'Draft.'},{id:'edit',title:'Edit',instructions:'Edit.'}]})
  let open=true
  const close=()=>{if(open){desk.close();open=false}}
  t.after(close)
  await desk.check('ollama')
  function start(options={}){
    finished=Promise.withResolvers()
    const id=desk.start({text:'Write the headline',targets,brandId:desk.view().brand.id,name:'Headline review',skills:['draft','edit'],...options})
    return {id,done:finished.promise}
  }
  return {desk,start,events,close}
}

test('A workflow traces each step in order and includes the earlier draft for review',async t=>{
  const firstText=Promise.withResolvers(),release=Promise.withResolvers()
  const calls=[]
  const {start,desk,events}=await setup(t,async ({model,emit,messages})=>{
    calls.push({model,messages})
    emit('')
    emit('First')
    if(model==='alpha'){
      firstText.resolve()
      await release.promise
    }
    emit(' reply')
    return {tokens:2,speed:5}
  })
  const {id,done}=start()
  assert.deepEqual(events.find(e=>e.kind==='started').view.messages.slice(1).map(states),[['queued'],['queued']])
  await firstText.promise
  assert.deepEqual(calls.map(c=>c.model),['alpha'])
  const [,running,queued]=desk.view(id).messages
  assert.deepEqual(states(running),['queued','running','streaming'])
  assert.equal(running.text,'First')
  assert.deepEqual(states(queued),['queued'])
  release.resolve()
  const results=(await done).messages.slice(1)
  assert.deepEqual(calls.map(c=>c.model),['alpha','beta'])
  for(const [index,row] of results.entries()){
    assert.deepEqual(states(row),['queued','running','streaming','done'])
    assert.equal(row.stats.contextCount,index)
    assert.equal(row.stats.input,calls[index].messages[0].content)
    assert.equal(row.stats.tokens,2)
    assert.equal(row.stats.speed,5)
    assert.equal(row.text,'First reply')
    assert(row.stats.trace.every(({at})=>Number.isSafeInteger(at)&&at>0))
    const steps=events.filter(e=>e.mid===row.id&&e.kind==='trace')
    assert.deepEqual(steps.map(e=>e.trace.at(-1).state),['running','streaming','done'])
    assert.deepEqual(steps.at(-1).trace,row.stats.trace)
  }
  assert.match(calls[1].messages[0].content,/First reply/)
  const next=await start({id,conversation:true,history:true,targets:targets.slice(1),text:'Follow up'}).done
  assert.equal(next.messages.at(-1).stats.contextCount,0)
  assert.equal(calls.at(-1).messages.length,2)
  assert.match(calls.at(-1).messages[0].content,/First reply/)
  assert.deepEqual(desk.view(id).messages,next.messages)
})

test('Stop preserves the partial reply and never starts a queued model',async t=>{
  const ready=Promise.withResolvers(),calls=[]
  const {desk,start}=await setup(t,async({model,emit,signal})=>{
    calls.push(model)
    emit('Partial')
    ready.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    emit(' ignored')
  })
  const {done}=start()
  await ready.promise
  desk.stop()
  const [,active,queued]=(await done).messages
  assert.deepEqual(calls,['alpha'])
  assert.deepEqual(states(active),['queued','running','streaming','stopped'])
  assert.equal(active.text,'Partial')
  assert.deepEqual(states(queued),['queued','stopped'])
  assert.equal(queued.text,'')
})

test('Failure before first text does not create a streaming milestone',async t=>{
  const {start}=await setup(t,async()=>{throw Error('Local server unavailable')})
  const response=(await start({targets:targets.slice(0,1),skills:['draft']}).done).messages.at(-1)
  assert.deepEqual(states(response),['queued','running','error'])
  assert.equal(response.error,'Local server unavailable')
  assert.equal(response.text,'')
})

test('Restart marks active and queued models interrupted once and keeps persisted text',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'scabera-trace-'))
  const path=join(dir.path,'history.sqlite')
  const ready=Promise.withResolvers()
  const {start,close}=await setup(t,async({emit,signal})=>{
    emit('Checkpoint')
    ready.resolve()
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  },path)
  try{
    const {id}=start()
    await ready.promise
    close()
    for(let i=0;i<2;i++){
      const restored=openHistory(path)
      try{
        const [,active,queued]=restored.get(id)
        assert.deepEqual(states(active),['queued','running','streaming','interrupted'])
        assert.deepEqual(states(queued),['queued','interrupted'])
        assert.equal(active.text,'Checkpoint')
        assert.equal(active.state,'stopped')
        assert.equal(queued.state,'stopped')
      }finally{restored.close()}
    }
  }finally{close();dir.remove()}
})
