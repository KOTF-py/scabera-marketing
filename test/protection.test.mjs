import {test} from 'node:test'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {openHistory} from '../src/history.mjs'
import {openDesktopHistory} from '../src/protected-history.mjs'
import {prepareProject} from '../src/studio.mjs'

// Simulated safeStorage with opaque handles. The packaged app still requires
// on-device testing with the real OS account and Keychain or Windows keystore.
const wrapped=new Map()
const os={
  isAsyncEncryptionAvailable:async()=>true,
  async encryptStringAsync(value){
    const handle=randomBytes(48)
    wrapped.set(handle.toString('hex'),value)
    return handle
  },
  decryptStringAsync:async b=>({result:wrapped.get(b.toString('hex'))})
}
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'scabera-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return {dir,old:join(dir,'history.sqlite'),db:join(dir,'history.protected.sqlite'),key:join(dir,'history.key')}
}
test('Marketing keeps history on migration and protects content on disk',async t=>{
  const {dir,old,db,key}=setup(t)
  const plain=openHistory(old)
  const brand=plain.studio.workspace().brand
  plain.studio.saveBrand({...brand,name:'PrivateMarkerBrand'})
  const spec=prepareProject(plain,[],{skills:['studio'],name:'PrivateMarkerSpec',brandId:brand.id},[{}])
  const {id,pending}=plain.begin(null,'PrivateMarkerBrief',[{id:'ollama',model:'fixture'}],spec)
  plain.save(pending[0].mid,'PrivateMarkerReply','done','PrivateMarkerError',{input:'PrivateMarkerTrace'})
  plain.studio.saveDraft(id,brand.id,'PrivateMarkerDraft',false,0)
  plain.studio.saveDraft(id,brand.id,'PrivateMarkerDraft',true,1)
  const design={brand:'PrivateMarkerLogo',headline:'PrivateMarkerHeadline',body:'PrivateMarkerCopy',action:'Open',style:'orbit',palette:1,format:'post',photo:''}
  plain.studio.saveDesign(id,brand.id,0,design)
  const expected=plain.get(id),workspace=plain.studio.workspace(id,brand.id)
  plain.close()
  const original=readFileSync(old)
  assert.ok(original.includes('PrivateMarker'))
  for(let n=0;n<2;n++){
    const loaded=await openDesktopHistory(dir,os)
    try{
      assert.equal(loaded.protectedHistory,true)
      assert.equal(loaded.studio.workspace().chats.length,1)
      assert.deepEqual(loaded.get(id),expected)
      assert.deepEqual(loaded.studio.workspace(id,brand.id),workspace)
      assert.equal(loaded.studio.draftRevision(id,brand.id,2),'PrivateMarkerDraft')
      assert.deepEqual(loaded.studio.loadDesign(id,brand.id),{design,count:1,version:1})
      for(const f of readdirSync(dir).filter(f=>f.startsWith('history.protected')))
        assert.ok(!readFileSync(join(dir,f)).includes('PrivateMarker'),f)
    }finally{loaded.close()}
  }
  assert.deepEqual(readFileSync(old),original)
  assert.throws(()=>openHistory(db),/requires .*storage/)
  const foreign=new DatabaseSync(db)
  try{
    const set=foreign.prepare('UPDATE protected_profile SET edition=?')
    set.run('different')
    await assert.rejects(openDesktopHistory(dir,os),/Incorrect protected profile/)
    set.run('marketing')
  }finally{foreign.close()}
  renameSync(key,key+'.fixture')
  await assert.rejects(openDesktopHistory(dir,os),/missing/)
  writeFileSync(key,Buffer.alloc(32,42).toString('base64'))
  await assert.rejects(openDesktopHistory(dir,os))
  assert.deepEqual(readFileSync(old),original)
})
test('Workflow preferences are protected, scoped to a brand and never included in a project',async t=>{
  const {dir,old}=setup(t)
  const plain=openHistory(old)
  const brand=plain.studio.workspace().brand
  const library=[{id:'PrivateMarkerPlan'},{id:'PrivateMarkerEdit'}]
  const skills=library.map(s=>s.id)
  const steps=skills.map(()=>({id:'ollama',model:'fixture'}))
  const spec=prepareProject(plain,library,{skills,name:'Example',brandId:brand.id},steps)
  for(let i=0;i<3;i++){
    const run=plain.begin(null,'PrivateMarkerBrief',steps,spec)
    for(const result of run.pending)plain.save(result.mid,'Reply','done')
  }
  assert.deepEqual(plain.studio.workspace(null,brand.id,library.slice(1)).suggestedWorkflows,[])
  plain.studio.hideWorkflow(brand.id,skills,library)
  plain.close()
  const restored=await openDesktopHistory(dir,os)
  try{
    const view=restored.studio.workspace(null,brand.id,library)
    assert.equal(view.hiddenWorkflowCount,1)
    assert.deepEqual(view.suggestedWorkflows,[])
    assert.deepEqual(view.brand,brand)
    assert.deepEqual(prepareProject(restored,library,{skills,name:'Example',brandId:brand.id},steps),spec)
    assert.deepEqual(restored.studio.resetHiddenWorkflows(brand.id,library),[{ids:skills,count:3}])
    restored.studio.hideWorkflow(brand.id,skills,library)
    for(const file of readdirSync(dir).filter(name=>name.startsWith('history.protected')))
      assert.ok(!readFileSync(join(dir,file)).includes('PrivateMarker'))
  }finally{restored.close()}
})

test('Unavailable storage never starts a plain database',async t=>{
  const {dir}=setup(t)
  await assert.rejects(openDesktopHistory(dir,{isAsyncEncryptionAvailable:async()=>false}),/unavailable/)
  assert.deepEqual(readdirSync(dir),[])
})
test('Failed import rolls back, leaving a recoverable original for another attempt',async t=>{
  const {dir,old,db}=setup(t)
  const source=openHistory(old)
  source.begin(null,'Retry marker',[],{brand:source.studio.workspace().brand,conversation:true,name:'Chat',steps:[]})
  source.close()
  const invalid=new DatabaseSync(old)
  invalid.exec('ALTER TABLE messages RENAME TO invalid')
  invalid.close()
  const backup=readFileSync(old)
  await assert.rejects(openDesktopHistory(dir,os),/Legacy/)
  const inspect=new DatabaseSync(db,{readOnly:true})
  assert.equal(inspect.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get().n,0)
  inspect.close()
  assert.deepEqual(readFileSync(old),backup)
  const repair=new DatabaseSync(old)
  repair.exec('ALTER TABLE invalid RENAME TO messages')
  repair.close()
  const ok=await openDesktopHistory(dir,os)
  assert.equal(ok.studio.workspace().chats[0].title,'Retry marker')
  ok.close()
})
test('A missing protected database must not silently revert to an old plain recovery copy',async t=>{
  const {dir,db,old}=setup(t)
  const legacy=openHistory(old)
  legacy.begin(null,'Old',[],{brand:legacy.studio.workspace().brand,conversation:true,name:'Chat',steps:[]})
  legacy.close()
  const profile=await openDesktopHistory(dir,os)
  profile.close()
  renameSync(db,db+'.fixture')
  await assert.rejects(openDesktopHistory(dir,os),/database missing/)
})

test('A denied Mac Keychain never replaces an existing protected key or database',async t=>{
  const {dir,key,db}=setup(t)
  t.mock.property(process,'platform','darwin')
  const writer=await openDesktopHistory(dir,os)
  writer.begin(null,'Keychain marker',[],{brand:writer.studio.workspace().brand,conversation:true,name:'Chat',steps:[]})
  writer.close()
  const original=readFileSync(key),history=readFileSync(db)
  const denied={...os,decryptStringAsync:async()=>{throw Error('Keychain access denied')}}
  await assert.rejects(openDesktopHistory(dir,denied),/Keychain access denied/)
  await assert.rejects(openDesktopHistory(dir,{isAsyncEncryptionAvailable:async()=>false}),/unavailable/)
  assert.deepEqual(readFileSync(key),original)
  assert.deepEqual(readFileSync(db),history)
  const reopened=await openDesktopHistory(dir,os)
  try{assert.equal(reopened.studio.workspace().chats[0].title,'Keychain marker')}finally{reopened.close()}
})

test('A failed or plaintext safeStorage round trip cannot initialize a protected profile',async t=>{
  const {dir}=setup(t)
  t.mock.property(process,'platform','darwin')
  const plaintext={...os,encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()})}
  const wrong={...os,decryptStringAsync:async()=>({result:Buffer.alloc(32,42).toString('base64')})}
  for(const storage of [plaintext,wrong]){
    await assert.rejects(openDesktopHistory(dir,storage),/verification failed/)
    assert.deepEqual(readdirSync(dir),[])
  }
})

test('A protected Marketing profile has exactly its own history tables and edition',async t=>{
  const {dir,db}=setup(t)
  const history=await openDesktopHistory(dir,os)
  history.close()
  const snapshot=new DatabaseSync(db,{readOnly:true})
  try{
    const tables=snapshot.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name)
    assert.deepEqual(tables,['brands','chats','designs','draft_changes','hidden_workflows','messages','projects','protected_profile'])
    assert.equal(snapshot.prepare('SELECT edition FROM protected_profile').get().edition,'marketing')
  }finally{snapshot.close()}
})
