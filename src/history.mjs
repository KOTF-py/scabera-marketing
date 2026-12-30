import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {writeBackup,editionName} from './backup.mjs'
import {studioStore} from './studio.mjs'
export function openHistory(path,{codec,importRows}={}){
  const db=new DatabaseSync(path,{allowExtension:false})
  const identity=x=>x
  db.function('sc_pack',{directOnly:true},codec?.pack??identity)
  db.function('sc_read',{directOnly:true},codec?.read??identity)
  let studio
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2000; PRAGMA temp_store=MEMORY; BEGIN IMMEDIATE')
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    const fresh=!tables.length
    if(codec){
      if(fresh){
        db.exec('CREATE TABLE protected_profile(edition TEXT NOT NULL, marker TEXT NOT NULL)')
        db.prepare('INSERT INTO protected_profile VALUES(?,sc_pack(?))').run(editionName,'scabera-v1')
      }
      const header=db.prepare('SELECT edition,sc_read(marker) marker FROM protected_profile').get()
      if(header?.marker!=='scabera-v1'||header.edition!==editionName)throw Error('Incorrect protected profile')
    }else if(tables.some(t=>t.name==='protected_profile'))throw Error('Protected profile requires OS storage.')
    db.exec("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,title TEXT,changed INTEGER);"+
      "CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,thread TEXT REFERENCES chats(id) ON DELETE CASCADE,role TEXT,provider TEXT,model TEXT,text TEXT,state TEXT,error TEXT,stats TEXT);"+
      "CREATE INDEX IF NOT EXISTS byThread ON messages(thread)")
    const seed=()=>{if(fresh&&importRows)importRows(db)}
    studio=studioStore(db,seed)
    for(const row of db.prepare("SELECT id,sc_read(stats) stats FROM messages WHERE state='pending'").all()){
      const stats=JSON.parse(row.stats||'{}')
      stats.trace=[...(stats.trace||[]),{state:'interrupted',at:Date.now()}]
      db.prepare("UPDATE messages SET state='stopped',error=sc_pack('Interrupted when the app closed.'),stats=sc_pack(?) WHERE id=?").run(JSON.stringify(stats),row.id)
    }
    db.exec('COMMIT')
  }catch(e){db.close();throw e}
  const run=(s,...args)=>db.prepare(s).run(...args)
  const get=id=>db.prepare("SELECT id,role,provider,model,sc_read(text) text,state,sc_read(error) error,sc_read(stats) stats FROM messages WHERE thread=? ORDER BY rowid").all(id).map(m=>({...m,stats:JSON.parse(m.stats||'{}')}))
  function begin(id,text,targets,spec){
    db.exec('BEGIN IMMEDIATE')
    try{
      if(!id){id=randomUUID();run('INSERT INTO chats VALUES(?,sc_pack(?),?)',id,text.trim().replace(/\s+/g,' ').slice(0,70),Date.now())}
      else if(!run('UPDATE chats SET changed=? WHERE id=?',Date.now(),id).changes)throw Error('This chat is unavailable.')
      if(spec)studio.insert(id,spec)
      const add=(role,p,m,t,state,stats=null)=>{
        const mid=randomUUID()
        run('INSERT INTO messages VALUES(?,?,?,?,?,sc_pack(?),?,NULL,sc_pack(?))',mid,id,role,p,m,t,state,stats?JSON.stringify(stats):null)
        return mid
      }
      add('user',null,null,text,'done')
      const pending=targets.map(t=>({...t,mid:add('assistant',t.id,t.model,'','pending',t.stats)}))
      db.exec('COMMIT')
      return {id,pending}
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  return {get,begin,studio,protectedHistory:!!codec,
    backup:(profile,folder)=>{
      if(!codec)throw Error('Protected history is required.')
      return writeBackup(db,profile,folder)
    },
    save:(mid,text,state,error=null,stats={})=>run('UPDATE messages SET text=sc_pack(?),state=?,error=sc_pack(?),stats=sc_pack(?) WHERE id=?',text,state,error,JSON.stringify(stats),mid),
    remove:id=>run('DELETE FROM chats WHERE id=?',id),
    close:()=>{db.close();codec?.close()}}
}
