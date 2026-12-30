import {backup,DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {constants,createReadStream} from 'node:fs'
import {copyFile,lstat,mkdir,mkdtemp,open,readFile,readdir,realpath,rmdir,unlink,writeFile} from 'node:fs/promises'
import path from 'node:path'

export const editionName='marketing'
const database='history.protected.sqlite',key='history.key',manifest='manifest.json'
const state='Local State'
// The v1 Windows layout is also readable by older Windows releases. Mac
// snapshots depend on the original app's Keychain entry, never Local State.
function layout(){
  if(process.platform==='win32')return {format:'scabera-history-v1',platform:'win32',payload:[database,key,state]}
  if(process.platform==='darwin')return {format:'scabera-history-v2',platform:'darwin',payload:[database,key]}
  throw Error('Protected profile backups support Windows and macOS only.')
}
// Electron on Windows needs its profile-specific wrapped key as well as history.key.
// Rebuild the minimum Local State for this app. Never include other preferences.
async function keyState(dir,strict=false){
  const filename=path.join(dir,state)
  await regular(filename,2*1024*1024)
  const raw=await readFile(filename,'utf8')
  const {encrypted_key,audit_enabled}=JSON.parse(raw).os_crypt??{}
  if(typeof encrypted_key!=='string'||encrypted_key.length<64||encrypted_key.length>65536||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(encrypted_key))throw Error('Windows profile key unavailable.')
  const minimal=JSON.stringify({os_crypt:{encrypted_key,audit_enabled:audit_enabled===true}})
  if(strict&&raw!==minimal)throw Error('Unexpected profile settings in backup.')
  return minimal
}
function absolute(name){
  if(typeof name!=='string'||!path.isAbsolute(name)||name.split(/[\\/]/).includes('..')||
    (path.sep==='\\'&&!/^[A-Za-z]:[\\/][^:]*$/.test(name)))throw Error('Use an absolute local path.')
  return path.resolve(name)
}
async function directory(name){
  const dir=absolute(name)
  if(!(await lstat(dir)).isDirectory()||path.relative(dir,await realpath(dir)))throw Error('Choose a directory without links.')
  return dir
}
async function regular(name,max=Infinity){
  const s=await lstat(name)
  if(!s.isFile()||s.nlink!==1||!s.size||s.size>max)throw Error('Missing or invalid backup file.')
}
async function fingerprint(file){
  const digest=createHash('sha256')
  for await(const chunk of createReadStream(file))digest.update(chunk)
  return digest.digest('hex')
}
async function hashes(dir,payload){
  const result={}
  for(const name of payload){
    const file=path.join(dir,name)
    await regular(file,name===database?Infinity:131072)
    result[name]=await fingerprint(file)
  }
  return result
}
function edition(db){
  const row=db.prepare('SELECT edition FROM protected_profile').get()
  if(row?.edition!==editionName)throw Error('Expected a protected Scabera Marketing profile.')
  return row.edition
}
async function verifyDatabase(file){
  // A standalone snapshot must not require SQLite sidecars or create them on read.
  const source=await open(file,'r')
  try{
    const header=Buffer.alloc(20)
    await source.read(header,0,20,0)
    if(header[18]!==1||header[19]!==1)throw Error('Invalid standalone SQLite history.')
  }finally{await source.close()}
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    if(db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
      throw Error('History integrity check failed.')
    return edition(db)
  }finally{db.close()}
}
async function validate(dir,{platform,format,payload}){
  await regular(path.join(dir,manifest),8192)
  const data=JSON.parse(await readFile(path.join(dir,manifest),'utf8'))
  // Old v1 snapshots predate platform metadata and were always Windows-only.
  const source=data?.platform===undefined&&data?.format==='scabera-history-v1'?'win32':data?.platform
  if(source!==platform)throw Error('Restore on the original operating system. Cross-platform restores are unsupported.')
  if(data?.format!==format||!data.sha256||Object.keys(data.sha256).length!==payload.length)
    throw Error('Unsupported backup manifest.')
  const files=(await readdir(dir)).sort()
  if(JSON.stringify(files)!==JSON.stringify([...payload,manifest].sort()))throw Error('Unexpected or missing backup files.')
  const actual=await hashes(dir,payload)
  if(payload.some(name=>actual[name]!==data.sha256[name]))throw Error('Backup checksum mismatch.')
  if(platform==='win32')await keyState(dir,true)
  if(data.edition!==await verifyDatabase(path.join(dir,database)))throw Error('Backup edition mismatch.')
  return data
}

export async function writeBackup(db,profile,folder){
  const spec=layout()
  const {format,platform,payload}=spec
  const base=await directory(folder)
  const source=await directory(profile)
  const dbFile=path.join(source,database),keyFile=path.join(source,key)
  if(!db.location()||path.relative(dbFile,db.location()))throw Error('Back up only the open protected profile.')
  await regular(dbFile)
  await regular(keyFile,65536)
  const settings=platform==='win32'?await keyState(source):null
  const app=edition(db)
  const target=await mkdtemp(path.join(base,'Scabera-'+app+'-backup-'))
  const snapshot=path.join(target,database)
  // SQLite online backup includes committed WAL pages while the live app remains open.
  await backup(db,snapshot)
  const copy=new DatabaseSync(snapshot,{allowExtension:false})
  try{copy.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE')}finally{copy.close()}
  await copyFile(keyFile,path.join(target,key),constants.COPYFILE_EXCL)
  if(settings!==null)await writeFile(path.join(target,state),settings,{flag:'wx',flush:true,mode:0o600})
  const data={format,platform,edition:app,created:new Date().toISOString(),sha256:await hashes(target,payload)}
  await writeFile(path.join(target,manifest),JSON.stringify(data,null,2)+'\n',{flag:'wx',flush:true,mode:0o600})
  await validate(target,spec)
  return target
}

export async function restoreBackup(snapshotFolder,newFolder){
  const spec=layout()
  const {payload}=spec
  const base=await directory(snapshotFolder)
  const dest=absolute(newFolder)
  const parent=await directory(path.dirname(dest))
  if(!path.relative(parent,base))throw Error('Restore outside the backup directory.')
  const data=await validate(base,spec)
  await mkdir(dest,{mode:0o700})
  const created=[]
  try{
    for(const name of payload){
      const target=path.join(dest,name)
      await copyFile(path.join(base,name),target,constants.COPYFILE_EXCL)
      created.push(target)
    }
    const restored=await hashes(dest,payload)
    if(payload.some(name=>restored[name]!==data.sha256[name])||await verifyDatabase(path.join(dest,database))!==data.edition)
      throw Error('Restored history verification failed.')
    return dest
  }catch(error){
    for(const target of created)await unlink(target).catch(()=>{})
    await rmdir(dest).catch(()=>{})
    throw error
  }
}
