import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {existsSync,mkdirSync,mkdtempDisposableSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openDesktopHistory} from '../src/protected-history.mjs'
import {writeBackup,restoreBackup} from '../src/backup.mjs'
import {prepareProject} from '../src/studio.mjs'

// Test-only handles simulate an account-specific OS key store. They are
// deliberately useless in a new account. No actual user credentials are read.
function account(){
  const keys=new Map()
  return {
    isAsyncEncryptionAvailable:async()=>true,
    async encryptStringAsync(value){
      const handle=randomBytes(48)
      keys.set(handle.toString('hex'),value)
      return handle
    },
    async decryptStringAsync(data){
      const result=keys.get(data.toString('hex'))
      if(!result)throw Error('Missing OS key')
      return {result}
    }
  }
}
const fakeStorage=account()
const nativeOS=process.platform
const scratch=realpathSync(tmpdir())
const filename='history.protected.sqlite'
async function profileFor(t,platform=nativeOS==='win32'?'win32':'darwin'){
  const temp=mkdtempDisposableSync(join(scratch,'snapshot-test-'))
  let override
  function select(platform){
    override?.mock.restore()
    override=platform===nativeOS?undefined:t.mock.property(process,'platform',platform)
  }
  select(platform)
  const root=temp.path,profile=join(root,'source')
  mkdirSync(profile)
  const db=await openDesktopHistory(profile,fakeStorage)
  if(platform==='win32')writeFileSync(join(profile,'Local State'),JSON.stringify({os_crypt:{encrypted_key:'A'.repeat(96),audit_enabled:true,extra:'PrivateMarkerSetting'},other:'PrivateMarkerOther'}))
  t.after(()=>{db.close();temp.remove()})
  return {root,profile,db,select}
}
for(const platform of ['darwin','win32'])test(platform+' Marketing backs up an open protected profile and restores the correct revision',async t=>{
  const {root,profile,db,select}=await profileFor(t,platform)
  if(platform==='darwin')writeFileSync(join(profile,'Local State'),'PrivateMarkerMacPreferences')
  const brand=db.studio.workspace().brand
  db.studio.saveBrand({...brand,name:'PrivateMarkerBrand'})
  const spec=prepareProject(db,[],{skills:['studio'],name:'PrivateMarkerSpec',brandId:brand.id},[{}])
  const {id,pending}=db.begin(null,'PrivateMarkerBrief',[{id:'ollama',model:'fixture'}],spec)
  db.save(pending[0].mid,'PrivateMarkerResponse','done')
  db.studio.saveDraft(id,brand.id,'PrivateMarkerDraft',false,0)
  const messages=db.get(id)
  const workspace=db.studio.workspace(id,brand.id)
  for(const name of ['history.sqlite','settings.json','private.log'])writeFileSync(join(profile,name),'PrivateMarkerOld')
  assert.ok(existsSync(join(profile,filename+'-wal')))
  const snapshot=await db.backup(profile,root)
  const files=platform==='win32'?['Local State','history.key',filename]:['history.key',filename]
  const expected=[...files,'manifest.json']
  const info=JSON.parse(readFileSync(join(snapshot,'manifest.json')))
  assert.equal(info.platform,platform)
  assert.equal(info.edition,'marketing')
  assert.equal(info.format,platform==='win32'?'scabera-history-v1':'scabera-history-v2')
  assert.deepEqual(Object.keys(info.sha256).sort(),files)
  assert.deepEqual(readdirSync(snapshot).sort(),expected)
  for(const name of expected)assert.ok(!readFileSync(join(snapshot,name)).includes('PrivateMarker'))
  assert.deepEqual(readFileSync(join(snapshot,'history.key')),readFileSync(join(profile,'history.key')))
  db.studio.saveDraft(id,brand.id,'A later edit',false,1)
  assert.notEqual(await db.backup(profile,root),snapshot)
  const dest=join(root,'restored profile')
  const opposite=platform==='win32'?'darwin':'win32'
  select(opposite)
  try{
    await assert.rejects(restoreBackup(snapshot,dest),/Cross-platform/)
    assert.equal(existsSync(dest),false)
  }finally{select(platform)}
  if(platform===nativeOS){
    const output=execFileSync(process.execPath,['scripts/restore-backup.mjs',snapshot,dest],{windowsHide:true,encoding:'utf8'})
    assert.match(output,platform==='darwin'?/Keychain/:/Windows account/)
  }else assert.equal(await restoreBackup(snapshot,dest),dest)
  assert.deepEqual(readdirSync(dest).sort(),files)
  await assert.rejects(openDesktopHistory(dest,account()),/Missing OS key/)
  assert.deepEqual(readdirSync(dest).sort(),files)
  assert.deepEqual(readFileSync(join(dest,filename)),readFileSync(join(snapshot,filename)))
  const restored=await openDesktopHistory(dest,fakeStorage)
  try{
    assert.deepEqual(restored.get(id),messages)
    assert.deepEqual(restored.studio.workspace(id,brand.id),workspace)
  }finally{restored.close()}
  assert.equal(db.studio.workspace(id,brand.id).project.draft,'A later edit')
})
test('Restore rejects malformed input, altered payloads and corrupt databases even with recomputed hashes',async t=>{
  const {root,profile,db}=await profileFor(t)
  const snapshot=await db.backup(profile,root)
  const dest=join(root,'new profile')
  const manifest=join(snapshot,'manifest.json')
  const info=JSON.parse(readFileSync(manifest))
  const original=readFileSync(join(snapshot,'history.key'))
  writeFileSync(join(snapshot,'history.key'),'modified')
  await assert.rejects(restoreBackup(snapshot,dest),/checksum/)
  writeFileSync(join(snapshot,'history.key'),original)
  const damaged=readFileSync(join(snapshot,filename))
  damaged.fill(0,0,16)
  writeFileSync(join(snapshot,filename),damaged)
  info.sha256[filename]=createHash('sha256').update(damaged).digest('hex')
  writeFileSync(manifest,JSON.stringify(info))
  await assert.rejects(restoreBackup(snapshot,dest),/database|invalid|malformed/i)
  writeFileSync(join(snapshot,'extra.txt'),'extra')
  await assert.rejects(restoreBackup(snapshot,dest),/Unexpected/)
  assert.ok(!existsSync(dest))
})
test('No relative paths, existing destinations, nested restore or mismatched profiles',async t=>{
  const {root,profile,db}=await profileFor(t)
  await assert.rejects(db.backup(profile,'relative'),/absolute/)
  await assert.rejects(db.backup(root,root),/protected profile/)
  const snapshot=await db.backup(profile,root)
  await assert.rejects(restoreBackup(snapshot,'relative'),/absolute/)
  await assert.rejects(restoreBackup(snapshot,join(snapshot,'nested')),/outside/)
  await assert.rejects(restoreBackup(snapshot,profile),{code:'EEXIST'})
  const empty=join(root,'existing')
  mkdirSync(empty)
  await assert.rejects(restoreBackup(snapshot,empty),{code:'EEXIST'})
  const plain=new DatabaseSync(join(profile,'history.sqlite'))
  try{await assert.rejects(writeBackup(plain,profile,root),/protected profile/)}finally{plain.close()}
})

test('Legacy Windows v1 snapshots without platform stay recoverable only on Windows',async t=>{
  const {root,profile,db,select}=await profileFor(t,'win32')
  const snapshot=await db.backup(profile,root)
  const manifest=join(snapshot,'manifest.json')
  const legacy=JSON.parse(readFileSync(manifest))
  delete legacy.platform
  writeFileSync(manifest,JSON.stringify(legacy))
  const dest=join(root,'windows legacy')
  select('darwin')
  try{await assert.rejects(restoreBackup(snapshot,dest),/Cross-platform/)}
  finally{select('win32')}
  assert.equal(await restoreBackup(snapshot,dest),dest)
  const reopened=await openDesktopHistory(dest,fakeStorage)
  try{assert.deepEqual(reopened.studio.workspace().chats,[])}finally{reopened.close()}
  writeFileSync(join(profile,'Local State'),'{}')
  await assert.rejects(db.backup(profile,root),/Windows profile key unavailable/)
})

test('Mac restore rejects unmarked, mismatched and expanded snapshots before creating a profile',async t=>{
  const {root,profile,db}=await profileFor(t,'darwin')
  const snapshot=await db.backup(profile,root)
  const dest=join(root,'mac recovered')
  const manifest=join(snapshot,'manifest.json')
  const info=JSON.parse(readFileSync(manifest))
  for(const change of [{format:'scabera-history-v1'},{platform:null},{platform:undefined},{platform:'linux'}]){
    writeFileSync(manifest,JSON.stringify({...info,...change}))
    await assert.rejects(restoreBackup(snapshot,dest),/Cross-platform|Unsupported backup/)
    assert.equal(existsSync(dest),false)
  }
  writeFileSync(manifest,JSON.stringify(info))
  writeFileSync(join(snapshot,'Local State'),'{}')
  await assert.rejects(restoreBackup(snapshot,dest),/Unexpected/)
  assert.equal(existsSync(dest),false)
})

test('A different edition cannot be restored even with its own matching manifest and hashes',async t=>{
  const {root,profile,db}=await profileFor(t)
  const snapshot=await db.backup(profile,root)
  const dest=join(root,'new profile')
  const file=join(snapshot,filename),manifest=join(snapshot,'manifest.json')
  const info=JSON.parse(readFileSync(manifest))
  const other=new DatabaseSync(file)
  try{other.prepare('UPDATE protected_profile SET edition=?').run('different')}finally{other.close()}
  info.edition='different'
  info.sha256[filename]=createHash('sha256').update(readFileSync(file)).digest('hex')
  writeFileSync(manifest,JSON.stringify(info))
  await assert.rejects(restoreBackup(snapshot,dest),/Expected a protected/)
  assert.equal(existsSync(dest),false)
})
