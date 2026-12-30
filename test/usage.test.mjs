import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as settle} from 'node:timers/promises'
import {engine} from '../src/engine.mjs'
import {openHistory} from '../src/history.mjs'

// Inject every driver and executable. No live agent discovery, account or model calls.
const model={id:'fixture',name:'Fixture'}
const connected=()=>({models:[model],status:'connected'})
const meter=(used,key='5h')=>({key,label:key,used})
function fixture(t,drivers,localOnly=false){
  const agents=Object.fromEntries(Object.keys(drivers).map(id=>[id,'fixture']))
  let done
  const desk=engine(openHistory(':memory:'),event=>{
    if(event.kind==='complete')done(event.view)
  },{drivers,agents,library:[{id:'one',title:'One',instructions:'First.'},{id:'two',title:'Two',instructions:'Second.'}]})
  if(!localOnly)desk.setCloudEnabled(true)
  t.after(()=>desk.close())
  const provider=id=>desk.view().providers.find(p=>p.id===id)
  const run=(...ids)=>new Promise((resolve,reject)=>{
    done=view=>{
      if(view.messages.slice(1).some(m=>m.state!=='done'))reject(Error('Fixture reply failed'))
      else resolve()
    }
    desk.start({text:'fixture',name:'Testing',brandId:desk.view().brand.id,skills:['one','two'].slice(0,ids.length),targets:ids.map(id=>({id,model:model.id})),localOnly:false,cloudConfirmed:true})
  })
  return {desk,provider,run}
}

test('Usage requires a successful check, coalesces overlapping reads and leaves discovery and chat untouched',async t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const calls=[]
  const driver=[
    ()=>{calls.push('discover');return {...connected(),meters:[meter(65)],metersAt:900}},
    ()=>calls.push('run'),
    ()=>{calls.push('usage');return [meter(15)]}
  ]
  const {desk,provider}=fixture(t,{google:driver})
  await desk.refreshUsage('google')
  assert.deepEqual(calls,[])
  await desk.check('google')
  const p=provider('google')
  assert.equal(p.meters[0].checked,900)
  now=2000
  const read=desk.refreshUsage('google')
  assert.equal(p.refreshingUsage,true)
  await Promise.all([read,desk.refreshUsage('google')])
  assert.deepEqual(calls,['discover','usage'])
  assert.equal(p.refreshingUsage,false)
  assert.deepEqual(p.meters,[{...meter(15),checked:2000}])
  assert.deepEqual(p.models,[model])
  assert.equal(p.checked,1000)
  assert.equal(p.status,'connected')
  assert.deepEqual(desk.view().chats,[])
})

test('A complete connection check supersedes an older usage read, even when the driver ignores cancellation',async t=>{
  const pending=Promise.withResolvers()
  let signal,used=40
  const {desk,provider}=fixture(t,{openai:[
    ()=>({...connected(),meters:[meter(used)]}),null,
    o=>{signal=o.signal;return pending.promise}
  ]})
  await desk.check('openai')
  const earlier=desk.refreshUsage('openai')
  used=3
  await desk.check('openai')
  assert.equal(signal.aborted,true)
  pending.resolve([meter(99)])
  await earlier
  assert.equal(provider('openai').meters[0].used,3)
  assert.equal(provider('openai').refreshingUsage,false)
})

test('A turn cancels older reads and refreshes only participating drivers with usage support',async t=>{
  const earlier=Promise.withResolvers(),latest=Promise.withResolvers()
  const calls=[]
  const reply=({emit,onMeters})=>{onMeters([meter(26)]);emit('fixture')}
  const driver=[connected,reply,({id,signal})=>{
    calls.push({id,signal})
    return calls.length===1?earlier.promise:latest.promise
  }]
  const {desk,provider,run}=fixture(t,{openai:driver,google:driver,mistral:[connected,reply]})
  for(const id of ['openai','google','mistral'])await desk.check(id)
  const old=desk.refreshUsage('openai')
  await run('openai','mistral')
  assert.equal(calls[0].signal.aborted,true)
  assert.deepEqual(calls.map(c=>c.id),['openai','openai'])
  earlier.resolve([meter(17)])
  await old
  assert.equal(provider('openai').meters[0].used,26)
  assert.equal(provider('openai').refreshingUsage,true)
  latest.resolve([meter(29)])
  await settle()
  assert.equal(provider('openai').meters[0].used,29)
  assert.equal(provider('openai').refreshingUsage,false)
  assert.equal(provider('mistral').meters[0].used,26)
})

test('Invalid and expired windows are excluded, failed reads never invent a fresh allowance',async t=>{
  t.mock.method(Date,'now',()=>1000)
  const values=[
    null,{used:1},meter(NaN),meter(Infinity),meter(-1),meter(101),
    {...meter(3,'expired'),resetsAt:999},{...meter(4,'ended'),resetsAt:1000},
    {...meter(10,'invalid'),resetsAt:NaN},meter(0),{...meter(100,'weekly'),resetsAt:1001}
  ]
  const {desk,provider}=fixture(t,{google:[
    ()=>({...connected(),meters:values}),null,()=>{throw Error('offline')}
  ]})
  await desk.check('google')
  const p=provider('google')
  assert.deepEqual(p.meters.map(m=>m.used),[0,100])
  await desk.refreshUsage('google')
  assert.deepEqual(p.meters,[])
  assert.equal(p.refreshingUsage,false)
  assert.deepEqual(p.models,[model])
})

test('Partial updates replace one named window and keep unrelated observation times',async t=>{
  let now=1000,late
  t.mock.method(Date,'now',()=>now)
  const {desk,provider,run}=fixture(t,{openai:[
    ()=>({...connected(),meters:[meter(5),meter(8,'weekly'),{...meter(6,'other'),resetsAt:1200}]}),
    ({emit,onMeters})=>{
      late=onMeters
      onMeters([{...meter(21),label:'updated window'}])
      emit('fixture')
    }
  ]})
  await desk.check('openai')
  now=2000
  await run('openai')
  late([meter(90)])
  assert.deepEqual(provider('openai').meters,[
    {...meter(21),label:'updated window',checked:2000},
    {...meter(8,'weekly'),checked:1000}
  ])
})

test('Claude sign-in checks keep reply timestamps for the same owner only and never expose the owner',async t=>{
  let now=1000,owner='owner-a'
  t.mock.method(Date,'now',()=>now)
  const {desk,provider,run}=fixture(t,{claude:[
    ()=>({...connected(),meterOwner:owner}),
    ({emit,onMeters,onMeterOwner})=>{
      onMeterOwner(owner)
      onMeters([{label:'five hour',used:10}])
      onMeters([{label:'seven day',used:20}])
      emit('fixture')
    }
  ]})
  await desk.check('claude')
  now=2000
  await run('claude')
  const p=provider('claude')
  assert.equal(p.canRefreshUsage,false)
  assert.equal(JSON.stringify(p).includes(owner),false)
  now=3000
  await desk.check('claude')
  assert.equal(p.checked,3000)
  assert.deepEqual(p.meters.map(m=>[m.used,m.checked]),[[10,2000],[20,2000]])
  owner='owner-b'
  await desk.check('claude')
  assert.deepEqual(p.meters,[])
  await run('claude')
  assert.equal(p.meters.length,2)
  owner=null
  await desk.check('claude')
  assert.deepEqual(p.meters,[])
})

test('Claude restoration retains original observation times and a recheck does not refresh them',async t=>{
  t.mock.method(Date,'now',()=>4000)
  let initial=true
  const {desk,provider}=fixture(t,{claude:[()=>{
    const restored={...connected(),meterOwner:'same',meters:initial?[
      {label:'five hour',used:13,checked:1500,resetsAt:6000},
      {label:'seven day',used:32,checked:2500,resetsAt:20000}
    ]:undefined}
    initial=false
    return restored
  }]})
  for(let i=0;i<2;i++){
    await desk.check('claude')
    assert.deepEqual(provider('claude').meters.map(m=>m.checked),[1500,2500])
    assert.equal(provider('claude').canRefreshUsage,false)
  }
})
test('Local-only sessions cannot discover subscription providers or request plan limits',async t=>{
  const calls=[]
  const record=({id})=>{calls.push(id);return connected()}
  const driver=[record,record,record]
  const {desk}=fixture(t,{openai:driver,google:driver,ollama:driver},true)
  for(const id of ['openai','google','ollama']){
    await desk.check(id)
    await desk.refreshUsage(id)
  }
  assert.deepEqual(calls,['ollama'])
  assert.deepEqual(desk.view().providers.map(p=>p.id),['ollama','lmstudio','unsloth'])
  assert.ok(desk.view().providers.every(p=>p.local&&!p.canRefreshUsage))
})

test('Checking a subscription and approving a specific send are separate actions',async t=>{
  const calls=[]
  const probe=({id})=>{calls.push('check '+id);return connected()}
  const drive=({id,prompt,emit})=>{calls.push({id,prompt});emit(id+' answer')}
  const fake=[probe,drive]
  const finish=Promise.withResolvers()
  const desk=engine(openHistory(':memory:'),e=>{if(e.kind==='complete')finish.resolve(e.view)},{
    drivers:{ollama:fake,openai:fake,google:fake,claude:fake,mistral:fake},
    agents:{openai:'test',claude:'test',google:'test',mistral:'test'},
    library:[{id:'one',title:'One',instructions:'Write.'},{id:'two',title:'Two',instructions:'Shorten.'}]
  })
  t.after(()=>desk.close())
  await desk.check('openai')
  assert.deepEqual(calls,[])
  assert.throws(()=>desk.setCloudEnabled('true'),/connection mode/)
  assert.deepEqual(desk.setCloudEnabled(true).filter(p=>!p.local).map(p=>p.id),['openai','claude','google','mistral'])
  assert.deepEqual(calls,[])
  for(const id of ['ollama','openai'])await desk.check(id)
  const request={name:'Draft',text:'Write the homepage',brandId:desk.view().brand.id,skills:['one','two'],
    targets:['ollama','openai'].map(id=>({id,model:model.id}))}
  for(const confirmation of [{},{localOnly:false},{cloudConfirmed:true},{localOnly:true,cloudConfirmed:true},{localOnly:false,cloudConfirmed:1}]){
    assert.throws(()=>desk.start({...request,...confirmation}),/confirmation/)
    assert.throws(()=>desk.start({...request,conversation:true,targets:[request.targets[1]],...confirmation}),/confirmation/)
  }
  assert.deepEqual(calls,['check ollama','check openai'])
  assert.deepEqual(desk.view().chats,[])
  desk.start({...request,localOnly:false,cloudConfirmed:true})
  const result=await finish.promise
  assert.deepEqual(result.messages.slice(1).map(m=>m.text),['ollama answer','openai answer'])
  assert.match(calls[3].prompt,/ollama answer/)
  assert.equal(calls[3].prompt,result.messages[2].stats.input)
  assert.deepEqual(desk.setCloudEnabled(false).map(p=>p.id),['ollama','lmstudio','unsloth'])
  await desk.check('openai')
  assert.throws(()=>desk.start({...request,localOnly:false,cloudConfirmed:true}),/connection/)
  assert.equal(calls.length,4)
  assert.deepEqual(desk.setCloudEnabled(true).find(p=>p.id==='openai').models,[])
})
