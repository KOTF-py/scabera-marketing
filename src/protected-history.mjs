import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {openHistory} from './history.mjs'

// Electron safeStorage wraps the database key using the OS account. On macOS
// the original Keychain entry must remain available, including after a restore.
async function unwrap(storage,envelope,expected){
  if(!Buffer.isBuffer(envelope)||!envelope.length||envelope.length>65536)throw Error('Invalid profile key')
  const {result}=await storage.decryptStringAsync(envelope)
  if(typeof result!=='string'||result.length!==44||envelope.includes(result)||
    (expected!==undefined&&result!==expected))throw Error('System key verification failed')
  const key=Buffer.from(result,'base64')
  if(key.length!==32||key.toString('base64')!==result)throw Error('Invalid profile key')
  return key
}
async function keyFor(profile,file,storage){
  if(await storage.isAsyncEncryptionAvailable()!==true)throw Error('System encryption unavailable')
  const path=join(profile,'history.key')
  if(existsSync(path)){
    if(!existsSync(file))throw Error('Protected history database missing')
    return unwrap(storage,readFileSync(path))
  }
  if(existsSync(file))throw Error('Protected profile key missing')
  const raw=randomBytes(32).toString('base64')
  const envelope=await storage.encryptStringAsync(raw)
  const key=await unwrap(storage,envelope,raw)
  writeFileSync(path,envelope,{flag:'wx',flush:true,mode:0o600})
  return key
}

function fields(key){
  return {
    pack(text){
      if(text===null)return null
      if(typeof text!=='string')throw Error('Expected text')
      const iv=randomBytes(12)
      const cipher=createCipheriv('aes-256-gcm',key,iv)
      const body=Buffer.concat([cipher.update(text,'utf8'),cipher.final()])
      return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64')
    },
    read(value){
      if(value===null)return null
      const data=Buffer.from(value,'base64')
      if(data.length<28)throw Error('Invalid protected value')
      const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      cipher.setAuthTag(data.subarray(12,28))
      return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8')
    },
    close(){key.fill(0)}
  }
}

// Import a consistent read-only snapshot into the new database's initial
// transaction. Never copy a plain SQLite file, its WAL or its free pages.
function importLegacy(target,legacy){
  if(!existsSync(legacy))return
  const source=new DatabaseSync(legacy,{readOnly:true,allowExtension:false})
  try{
    source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
    const names=source.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name)
    if(names.includes('protected_profile')||!names.includes('messages')||!names.includes('chats')||
        !names.includes('brands')||!names.includes('projects')||source.prepare('PRAGMA quick_check').get().quick_check!=='ok')
      throw Error('Legacy profile could not be verified')
    const copy=(table,columns,sensitive)=>{
      const fields=columns.split(',')
      const params=fields.map(c=>sensitive.includes(c)?'sc_pack(?)':'?').join(',')
      const insert=target.prepare('INSERT INTO '+table+'('+columns+') VALUES('+params+')')
      const rows=source.prepare('SELECT '+columns+' FROM '+table+' ORDER BY rowid')
      let count=0
      for(const row of rows.iterate()){
        insert.run(...fields.map(c=>row[c]))
        count++
      }
      if(target.prepare('SELECT count(*) n FROM '+table).get().n!==count)throw Error('Incomplete history import')
    }
    copy('chats','id,title,changed',['title'])
    copy('messages','id,thread,role,provider,model,text,state,error,stats',['text','error','stats'])
    copy('brands','id,profile',['profile'])
    copy('projects','chat,brand,spec,draft,approved',['spec','draft'])
    if(names.includes('hidden_workflows'))copy('hidden_workflows','brand,sequence',['sequence'])
    if(names.includes('designs'))copy('designs','chat,revision,content',['content'])
    if(names.includes('draft_changes'))copy('draft_changes','chat,seq,revision,kind,at,body,source,actor',['body'])
    if(target.prepare('PRAGMA foreign_key_check').get())throw Error('Invalid linked records')
  }finally{source.close()}
}

export async function openDesktopHistory(profile,storage){
  const file=join(profile,'history.protected.sqlite')
  const codec=fields(await keyFor(profile,file,storage))
  try{
    const legacy=join(profile,'history.sqlite')
    const db=openHistory(file,{codec,importRows:db=>importLegacy(db,legacy)})
    db.legacyHistory=existsSync(legacy)
    return db
  }catch(e){codec.close();throw e}
}
