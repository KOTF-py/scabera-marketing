import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {mkdtempDisposableSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {engine} from '../src/engine.mjs'
import {openHistory} from '../src/history.mjs'

const local={id:'ollama',model:'sample'}
const skills=[{id:'plan',title:'Planner',instructions:'Outline.'},{id:'edit',title:'Editor',instructions:'Revise.'}]

// In-process model fixture. No network or provider CLI.
async function fixture(t,answer=({emit},index)=>emit('Reply '+index)){
  const temp=mkdtempDisposableSync(join(tmpdir(),'studio-conversations-'))
  const path=join(temp.path,'history.sqlite')
  const calls=[]
  const driver=[async()=>({models:[{id:'sample',name:'Sample'}]}),async input=>{
    calls.push({prompt:input.messages.map(m=>m.content).join('\n'),messages:input.messages})
    return answer(input,calls.length)
  }]
  let desk,result
  const reopen=async()=>{
    desk?.close()
    desk=engine(openHistory(path),event=>{
      if(event.kind==='complete')result.resolve(event.view)
    },{drivers:{ollama:driver},library:skills})
    await desk.check('ollama')
    return desk
  }
  t.after(()=>{desk?.close();temp.remove()})
  await reopen()
  const brand=desk.saveBrand({...desk.view().brand,name:'Harbor',voice:'Plain language'}).brand
  const send=(changes={})=>{
    result=Promise.withResolvers()
    desk.start({brandId:brand.id,conversation:true,history:true,targets:[local],text:'Suggest two headlines',...changes})
    return result.promise
  }
  const workflow={conversation:false,skills:['plan','edit'],targets:[local,local],name:'Launch'}
  return {desk,brand,calls,send,reopen,workflow}
}

test('Three finished projects suggest just their ordered skills for that brand, even after restart',async t=>{
  const {desk,brand,calls,send,reopen,workflow}=await fixture(t)
  const other=desk.saveBrand({...brand,id:undefined,name:'Another brand'}).brand
  const expected={ids:workflow.skills,count:3}
  const reverse={...workflow,skills:[...workflow.skills].reverse()}
  const first=await send(workflow)
  await send({...workflow,name:'Another name',text:'An unrelated brief'})
  await send({...workflow,brandId:other.id})
  await send(reverse)
  await send({id:first.id})
  await send({id:first.id})
  for(let n=0;n<3;n++)await send()
  for(let n=0;n<3;n++)await send({...workflow,skills:['edit'],targets:[local]})
  assert.deepEqual(desk.view(null,brand.id).suggestedWorkflows,[])
  const result=await send({...workflow,text:'Private draft'})
  assert.deepEqual(result.suggestedWorkflows,[expected])
  assert.equal(result.hiddenWorkflowCount,0)
  assert.deepEqual(desk.view(null,other.id).suggestedWorkflows,[])
  const previousCalls=calls.length
  const restarted=await reopen()
  assert.deepEqual(restarted.view().suggestedWorkflows,[expected])
  assert.equal(calls.length,previousCalls)
  await send(reverse)
  const latest=await send(reverse)
  assert.deepEqual(latest.suggestedWorkflows,[{ids:reverse.skills,count:3},expected])
  restarted.remove(first.id,brand.id)
  assert.deepEqual(restarted.view().suggestedWorkflows,[{ids:reverse.skills,count:3}])
})

test('A stopped, failed or skipped step never counts, and discussion does not undo a successful run',async t=>{
  let fail=false
  const {desk,send,workflow}=await fixture(t,({emit})=>{
    emit('Text')
    if(fail)throw Error('Failed after partial text')
  })
  const original=await send(workflow)
  await send(workflow)
  fail=true
  assert.deepEqual((await send(workflow)).messages.slice(1).map(m=>m.state),['error','skipped'])
  const stop=send(workflow)
  desk.stop()
  assert.deepEqual((await stop).messages.slice(1).map(m=>m.state),['stopped','stopped'])
  assert.deepEqual(desk.view().suggestedWorkflows,[])
  fail=false
  const expected=[{ids:workflow.skills,count:3}]
  const final=send(workflow)
  assert.deepEqual(desk.view().suggestedWorkflows,[])
  assert.deepEqual((await final).suggestedWorkflows,expected)
  fail=true
  assert.deepEqual((await send({id:original.id})).suggestedWorkflows,expected)
})

test('Hiding repeated workflows is reversible, persists per brand and only accepts eligible combinations',async t=>{
  const {desk,send,reopen,brand,workflow}=await fixture(t)
  const other=desk.saveBrand({...brand,id:undefined,name:'Other'}).brand
  for(let n=0;n<3;n++)await send(workflow)
  for(const ids of [null,[],['plan'],['plan','plan'],['edit','plan'],['plan','missing']])
    assert.throws(()=>desk.hideWorkflow(brand.id,ids))
  assert.throws(()=>desk.hideWorkflow(other.id,workflow.skills))
  assert.throws(()=>desk.hideWorkflow(undefined,workflow.skills))
  assert.deepEqual(desk.hideWorkflow(brand.id,workflow.skills),[])
  const restarted=await reopen()
  assert.equal(restarted.view().hiddenWorkflowCount,1)
  assert.deepEqual((await send(workflow)).suggestedWorkflows,[])
  for(let n=0;n<3;n++)await send({...workflow,brandId:other.id})
  assert.deepEqual(restarted.view(null,other.id).suggestedWorkflows,[{ids:workflow.skills,count:3}])
  assert.equal(restarted.view(null,other.id).hiddenWorkflowCount,0)
  assert.deepEqual(restarted.resetHiddenWorkflows(brand.id),[{ids:workflow.skills,count:4}])
  assert.equal(restarted.view().hiddenWorkflowCount,0)
  assert.equal(restarted.view().chats.length,4)
})

test('Marketing chat resumes in the saved brand after restart, with previous messages and the original voice',async t=>{
  const {desk,brand,calls,send,reopen}=await fixture(t)
  const first=await send()
  assert.equal(first.project.conversation,true)
  assert.equal(first.chats[0].conversation,true)
  assert.deepEqual(first.project.steps,[])
  assert.equal(first.project.name,'Chat')
  assert.equal(first.messages[1].stats.conversation,true)
  assert.equal(first.messages[1].stats.contextCount,0)
  assert.throws(()=>desk.saveDraft(first.id,brand.id,'Reply 1',true,0))
  assert.throws(()=>desk.draftRevision(first.id,brand.id,1))
  desk.saveBrand({...brand,voice:'Replacement voice'})
  const resumed=await reopen()
  const second=await send({id:first.id,text:'Shorten the first one'})
  assert.equal(second.id,first.id)
  assert.equal(second.chats.length,1)
  assert.deepEqual(second.messages.map(row=>row.text),['Suggest two headlines','Reply 1','Shorten the first one','Reply 2'])
  assert.equal(second.messages[3].stats.contextCount,2)
  assert.equal(second.messages[3].stats.conversation,true)
  assert.deepEqual(calls[1].messages.slice(-3),[
    {role:'user',content:'Suggest two headlines'},
    {role:'assistant',content:'Reply 1'},
    {role:'user',content:'Shorten the first one'}
  ])
  for(const payload of [calls[1].prompt,JSON.stringify(calls[1].messages)]){
    assert.match(payload,/Plain language/)
    assert.doesNotMatch(payload,/Replacement voice|Return ONLY/)
    assert.ok(!payload.includes(brand.id))
  }
  assert.deepEqual(resumed.remove(first.id,brand.id),[])
})

test('Project discussion stays local, uses the current draft and leaves the original and approvals intact',async t=>{
  const {desk,brand,calls,send,workflow}=await fixture(t)
  const {id,chats}=await send({...workflow,text:'Private workflow brief'})
  assert.equal(chats[0].conversation,false)
  desk.saveDraft(id,brand.id,'Saved revision',false,0)
  const saved=desk.saveDraft(id,brand.id,'Saved revision',true,1)
  const ask={id,text:'Critique this'}
  assert.throws(()=>send({...ask,targets:[{id:'remote',model:'sample'}]}),/connection/i)
  assert.equal(calls.length,2)
  const discussion=await send(ask)
  assert.equal(discussion.messages.length,5)
  assert.deepEqual(discussion.project,saved)
  for(const payload of [calls[2].prompt,JSON.stringify(calls[2].messages)]){
    assert.match(payload,/Private workflow brief/)
    assert.match(payload,/Saved revision/)
    assert.doesNotMatch(payload,/Reply [12]/)
  }
  const clean=await send({...ask,history:false,text:'New topic'})
  for(const payload of [calls[3].prompt,JSON.stringify(calls[3].messages)]){
    assert.match(payload,/Plain language/)
    assert.match(payload,/New topic/)
    assert.doesNotMatch(payload,/Private workflow brief|Saved revision|Critique this|Reply [123]/)
  }
  assert.deepEqual(clean.project,saved)
  assert.equal(clean.messages.at(-1).stats.contextCount,0)
  assert.equal(desk.draftRevision(id,brand.id,1),'Reply 2')
  assert.equal(desk.draftRevision(id,brand.id,2),'Saved revision')
  const restored=desk.saveDraft(id,brand.id,'',false,2,1)
  assert.equal(restored.draft,'Reply 2')
  assert.equal(restored.approved,null)
  await send({id,text:'How about another headline?'})
  assert.match(calls[4].prompt,/Reply 2/)
  assert.doesNotMatch(calls[4].prompt,/Saved revision/)
  assert.equal(desk.draftRevision(id,brand.id,1),'Reply 2')
})

test('Conversation IDs cannot cross brands, bypass a failed workflow or start multiple model requests',async t=>{
  const {desk,brand,send,calls,workflow}=await fixture(t,({emit},index)=>{
    if(index===3)throw Error('Failed to finish')
    emit('Test')
  })
  const {id}=await send()
  const other=desk.saveBrand({...brand,id:undefined,name:'Second client'}).brand
  assert.throws(()=>send({id,brandId:other.id}),/workspace/)
  assert.throws(()=>send({id,history:false,brandId:other.id}),/workspace/)
  assert.throws(()=>send({brandId:'unknown'}))
  assert.throws(()=>send({id:'missing'}))
  assert.throws(()=>send({id,targets:[local,local]}))
  assert.throws(()=>send({id,conversation:false}))
  assert.equal(desk.view(id,brand.id).messages.length,2)
  const failed=await send(workflow)
  assert.throws(()=>send({id:failed.id}),/finish/i)
  assert.equal(calls.length,3)
})

test('Failed chat exchanges stay visible but never become context or mark subsequent replies as failed',async t=>{
  const {send,calls}=await fixture(t,({emit},index)=>{
    if(index===2){emit('Partial answer');throw Error('Unavailable')}
    emit('Reply '+index)
  })
  const {id}=await send()
  const failure=await send({id,text:'Failed question'})
  assert.equal(failure.chats[0].state,'error')
  const next=await send({id,text:'Another question'})
  assert.equal(next.chats[0].state,'done')
  assert.equal(next.messages[3].text,'Partial answer')
  assert.equal(next.messages[5].stats.contextCount,2)
  assert.match(calls[2].prompt,/Reply 1/)
  assert.doesNotMatch(calls[2].prompt,/Failed question|Partial answer|Unavailable/)
  for(let i=0;i<10;i++)await send({id,text:'Follow up '+i})
  assert.doesNotMatch(calls.at(-1).prompt,/Suggest two headlines|Follow up 0/)
  assert.equal(calls.at(-1).messages.length,18)
})

test('Long replies and draft excerpts are bounded in context without shortening the saved originals',async t=>{
  const long='A'.repeat(25000)+' private tail'
  const {send,desk,brand,calls,workflow}=await fixture(t,({emit})=>emit(long))
  const {id}=await send({text:'B'.repeat(20000)})
  const next=await send({id})
  const exchange=calls.at(-1).messages.slice(1,-1)
  assert.equal(exchange.reduce((len,m)=>len+m.content.length,0),24000)
  assert.ok(exchange[1].content.endsWith(' [truncated]'))
  assert.equal(next.messages[1].text,long)
  const draft=await send(workflow)
  await send({id:draft.id})
  assert.match(calls.at(-1).prompt,/"truncated":true/)
  assert.ok(calls.at(-1).prompt.includes('A'.repeat(12000)))
  assert.doesNotMatch(calls.at(-1).prompt,/private tail/)
  assert.equal(desk.draftRevision(draft.id,brand.id,1),long)
})

test('Only the three local model services are shown on launch and unknown providers never receive a prompt',async t=>{
  let calls=0
  const remote=[async()=>{calls++;return {models:[{id:'sample',name:'Sample'}]}},async()=>{calls++}]
  const desk=engine(openHistory(':memory:'),()=>{},{drivers:{remote}})
  t.after(()=>desk.close())
  await desk.check('remote')
  const view=desk.view()
  assert.equal(view.personal,true)
  assert.deepEqual(view.providers.map(p=>p.id),['ollama','lmstudio','unsloth'])
  assert.ok(view.providers.every(p=>p.local))
  assert.throws(()=>desk.start({text:'Private',targets:[{id:'remote',model:'sample'}]}),/connection/)
  assert.equal(calls,0)
  assert.deepEqual(desk.view().chats,[])
})

test('The Marketing preload exposes only its own desktop operations',()=>{
  let bridge
  const invoke=(key,...args)=>({key,args})
  const contextBridge={exposeInMainWorld(name,api){assert.equal(name,'relay');bridge=api}}
  const preload=readFileSync(new URL('../src/preload.cjs',import.meta.url),'utf8')
  runInNewContext(preload,{require(name){
    assert.equal(name,'electron')
    return {contextBridge,ipcRenderer:{invoke}}
  }})
  assert.deepEqual(Object.keys(bridge).sort(),['backup','cancelLoad','catalog','copy','draftRevision','editionDocuments','exportDesign','exportDraft','hideWorkflow','loadDesign','loadModel','open','openClaudeUsage','probe','refreshUsage',
    'remove','resetHiddenWorkflows','saveBrand','saveDesign','saveDraft','send','setCloudEnabled','stop','studioKey','subscribe','theme','unloadModel'])
  for(const key of Object.keys(bridge))if(key!=='subscribe')assert.deepEqual(bridge[key]('test'),{key,args:['test']})
})
