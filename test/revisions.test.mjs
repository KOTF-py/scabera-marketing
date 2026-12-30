import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempDisposableSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openHistory} from '../src/history.mjs'

const original='Original launch announcement'
const revised='Fresh citrus 🍋\n\nAvailable in Paris.'

function fixture(t){
  const dir=mkdtempDisposableSync(join(tmpdir(),'scabera-drafts-'))
  const path=join(dir.path,'history.sqlite')
  const db=openHistory(path)
  const brand=db.studio.workspace().brand
  const spec={brand,name:'Launch',steps:[{id:'review',title:'Review'}]}
  const {id,pending}=db.begin(null,'Write a launch email',[{id:'ollama',model:'fixture'}],spec)
  db.save(pending[0].mid,original,'done',null,{trace:[{state:'done',at:10}]})
  const key=[id,brand.id]
  const read=store=>store.studio.workspace(...key).project
  t.after(()=>dir.remove())
  return {db,key,read,path}
}

test('Review decisions stay on their version. Restores copy saved text into an unapproved version.',t=>{
  const {db,key,read,path}=fixture(t)
  const {saveDraft,draftRevision}=db.studio
  try{
    assert.equal(read(db).revision,1)
    assert.equal(draftRevision(...key,1),original)
    const approved=saveDraft(...key,original,true,0)
    assert.equal(approved.revision,1)
    assert.equal(approved.changes[0].at,approved.approved)
    assert.equal(approved.changes[0].actor,'local')
    assert.deepEqual(saveDraft(...key,original,true,1),approved)
    const edit=saveDraft(...key,revised,false,1)
    assert.equal(edit.approved,null)
    assert.equal(edit.revision,2)
    assert.equal(draftRevision(...key,2),revised)
    assert.deepEqual(saveDraft(...key,revised,false,2),edit)
    assert.throws(()=>saveDraft(...key,'Different',true,2),/before approving/)
    assert.throws(()=>saveDraft(...key,'',false,2),/characters/)
    assert.throws(()=>saveDraft(...key,'',false,2,2),/earlier/)
    assert.throws(()=>saveDraft(...key,'',true,2,1),/earlier/)
    assert.throws(()=>draftRevision(key[0],'different-brand',2),/workspace/)
    assert.throws(()=>draftRevision(...key,3),/saved version/)
    assert.throws(()=>draftRevision(...key,'1'),/saved version/)
    const accepted=saveDraft(...key,revised,true,2)
    assert.ok(accepted.approved)
    const restored=saveDraft(...key,'untrusted restore text',false,3,1)
    assert.equal(restored.draft,original)
    assert.equal(restored.approved,null)
    assert.equal(restored.revision,3)
    assert.equal(restored.changes.at(-1).source,1)
    assert.deepEqual(restored.changes.map(c=>[c.revision,c.kind]),[[1,'approve'],[2,'edit'],[2,'approve'],[3,'restore']])
    assert.ok(restored.changes.every(c=>!('body' in c)))
    assert.equal(draftRevision(...key,2),revised)
    assert.equal(draftRevision(...key,3),original)
    db.remove(key[0])
  }finally{db.close()}
  const sql=new DatabaseSync(path,{readOnly:true})
  try{assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM draft_changes').get().n,0)}finally{sql.close()}
})

test('Two connections cannot overwrite a stale review, even when the version number is unchanged',t=>{
  const {db,key,read,path}=fixture(t)
  const other=openHistory(path)
  try{
    const first=read(db)
    db.studio.saveDraft(...key,original,true,first.head)
    assert.throws(()=>other.studio.saveDraft(...key,revised,false,first.head),/Another change/)
    assert.throws(()=>other.studio.saveDraft(...key,revised,false),/Another change/)
    const approved=read(other)
    const reopened=other.studio.saveDraft(...key,original,false,approved.head)
    assert.equal(reopened.approved,null)
    assert.equal(reopened.revision,approved.revision)
    assert.equal(reopened.changes.at(-1).kind,'reopen')
    assert.throws(()=>db.studio.saveDraft(...key,original,true,approved.head),/Another change/)
    db.studio.saveDraft(...key,revised,false,reopened.head)
    assert.throws(()=>other.studio.saveDraft(...key,'',false,reopened.head,1),/Another change/)
    assert.equal(read(other).draft,revised)
  }finally{other.close();db.close()}
})

test('A failed project write rolls back its version record and leaves the approved draft intact',t=>{
  const {db,key,read,path}=fixture(t)
  const sql=new DatabaseSync(path)
  try{
    db.studio.saveDraft(...key,revised,false,0)
    const accepted=db.studio.saveDraft(...key,revised,true,1)
    sql.exec("CREATE TRIGGER fail_update BEFORE UPDATE ON projects BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
    assert.throws(()=>db.studio.saveDraft(...key,'New copy',false,2),/fixture failure/)
    assert.deepEqual(read(db),accepted)
    assert.throws(()=>db.studio.draftRevision(...key,3),/saved version/)
    sql.exec('DROP TRIGGER fail_update')
    assert.equal(db.studio.saveDraft(...key,'New copy',false,2).head,3)
  }finally{sql.close();db.close()}
})

test('A pre-history project keeps its draft and decision across upgrades without inventing an author or edit date',t=>{
  const {db,key,read,path}=fixture(t)
  db.close()
  const sql=new DatabaseSync(path)
  const when=1700000000000
  try{
    sql.exec('DROP TABLE draft_changes')
    sql.prepare('UPDATE projects SET draft=?,approved=? WHERE chat=?').run(revised,when,key[0])
  }finally{sql.close()}
  for(let n=0;n<2;n++){
    const upgraded=openHistory(path)
    try{
      const current=read(upgraded)
      assert.equal(current.draft,revised)
      assert.equal(current.approved,when)
      assert.equal(current.head,2)
      assert.deepEqual(current.changes.map(c=>[c.revision,c.kind,c.actor,c.at]),[[2,'import','unknown',null],[2,'approve','unknown',when]])
      assert.equal(upgraded.studio.draftRevision(...key,1),original)
      assert.equal(upgraded.studio.draftRevision(...key,2),revised)
      if(n===1)assert.equal(upgraded.studio.saveDraft(...key,'',false,2,1).approved,null)
    }finally{upgraded.close()}
  }
})

test('Design snapshots stay in the right brand and never change draft approval',t=>{
  const {db,key,read,path}=fixture(t)
  const {saveDesign,loadDesign}=db.studio
  const post={brand:'Example',headline:'Summer market',body:'Open all weekend',action:'Get directions',photo:'',format:'post',palette:1,style:'bloom'}
  try{
    assert.deepEqual(loadDesign(...key),{count:0,version:0,design:null})
    const before=read(db)
    for(const patch of [{headline:' '},{brand:'x'.repeat(49)},{body:'x'.repeat(161)},{action:'x'.repeat(31)},
      {palette:-1},{palette:0.5},{palette:4},{style:'url'},{format:'html'},{photo:'https://example.org/photo.jpg'}]){
      assert.throws(()=>saveDesign(...key,0,{...post,...patch}),/design fields/)
    }
    assert.throws(()=>saveDesign(key[0],'other',0,post),/workspace/)
    assert.equal(saveDesign(...key,0,post).version,1)
    assert.throws(()=>loadDesign(key[0],'other',1),/workspace/)
    assert.throws(()=>loadDesign(...key,2),/saved design/)
    assert.throws(()=>saveDesign(...key,0,post),/newer design/)
    const next={...post,style:'orbit',format:'banner',palette:2}
    assert.deepEqual(saveDesign(...key,1,{...next,unexpected:true}).design,next)
    assert.deepEqual(loadDesign(...key,1),{count:2,version:1,design:post})
    assert.deepEqual(loadDesign(...key),{count:2,version:2,design:next})
    assert.deepEqual(read(db),before)
    db.remove(key[0])
  }finally{db.close()}
  const sql=new DatabaseSync(path,{readOnly:true})
  try{assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM designs').get().n,0)}finally{sql.close()}
})

test('Image exports reject non-PNG bytes and unsupported canvas sizes',async()=>{
  const {validPNG}=await import('../src/designs.mjs')
  assert.throws(()=>validPNG('data:image/png;base64,abc'),/valid design/)
  assert.throws(()=>validPNG(Buffer.alloc(12)),/valid design/)
  assert.throws(()=>validPNG(Buffer.alloc(60)),/supported design/)
  const bytes=Buffer.alloc(64)
  bytes.write('89504e470d0a1a0a0000000d49484452',0,'hex')
  bytes.writeUInt32BE(1080,16)
  bytes.writeUInt32BE(9999,20)
  assert.throws(()=>validPNG(bytes),/supported design/)
})

test('Explicit creative sizes win over generic names and labelled headlines retain full sentences',async()=>{
  const {designFrom}=await import('../ui/artwork.ts')
  const copy='Headline: Bring a print. Take one home. Body: Sunday afternoon CTA: Join us'
  for(const [prompt,format] of [
    ['A square cover for a print swap','post'],['A vertical cover','story'],['Instagram story','story'],
    ['A landscape cover','banner'],['Affiche carrée','post'],['Make a 1:1 banner','post'],
    ['Cover 1600 × 900','banner'],['9:16 social post','story'],['Create a social post','post'],
    ['1080x1920 banner','story'],['A cover card','post'],['16:9','banner']
  ]){
    const d=designFrom(copy,'Paper Club',prompt)
    assert.equal(d.format,format,prompt)
    assert.equal(d.headline,'Bring a print. Take one home.')
    assert.equal(d.body,'Sunday afternoon')
    assert.equal(d.action,'Join us')
  }
})
