import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createConnection} from 'node:net'
import {copyFile,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {build} from 'esbuild'
import {createHostClient,identify,hostEnv,socketAddress} from '../src/host-client.mjs'

test('Mac host uses a short stable socket and filters service credentials from its environment',()=>{
  const tmp='/private/var/folders/'+'a'.repeat(180)
  const env=hostEnv({HOME:'/profiles/test',TMPDIR:tmp,PATH:'untrusted',HF_HOME:'/models',HF_TOKEN:'excluded',
    NODE_OPTIONS:'excluded',DYLD_INSERT_LIBRARIES:'excluded',UNSLOTH_STUDIO_AUTH_TOKEN:'excluded'},'darwin')
  assert.equal(env.TMPDIR,tmp)
  assert.equal(env.HF_HOME,'/models')
  assert.equal(env.ELECTRON_RUN_AS_NODE,'1')
  assert(!JSON.stringify(env).includes('excluded'))
  assert(!env.PATH.includes('untrusted'))
  const secret='a'.repeat(64),path=socketAddress(secret,'darwin')
  assert(Buffer.byteLength(path)<100)
  assert.match(path,/^\/tmp\/scabera-host-v1-[0-9a-f]{32}\/host\.sock$/)
  assert.equal(path,socketAddress(secret,'darwin'))
  assert.notEqual(path,socketAddress('b'.repeat(64),'darwin'))
  assert.match(socketAddress(secret,'win32'),/^\\\\\.\\pipe\\scabera-host-v1-/)
})

const fake=String.raw`
import {writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
let state='idle',model=null,loading
export function createRuntime(notify){
  const status=()=>({pid:process.pid,state,model})
  function mark(s){state=s;notify(status())}
  return {status,
    async load(id){
      if(id==='simulate-crash')process.exit(23)
      loading=new AbortController()
      mark('loading')
      try{await delay(id==='slow'?3000:25,null,{signal:loading.signal});model=id}
      finally{mark(model?'loaded':'idle')}
    },
    cancel(){loading?.abort()},
    async unload(){model=null;mark('idle')},
    async run({model:id,messages,signal,emit,onProcessing}){
      if(id!==model)throw Error('wrong model')
      mark('running')
      try{
        onProcessing()
        emit('hello 🌱')
        await delay(messages[0].content==='slow'?3000:240,null,{signal})
        emit(' more')
        return {tokens:2}
      }finally{mark('loaded')}
    },
    async close(){await delay(80);await writeFile('closed-'+process.pid,'closed')}
  }
}
`
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'scabera-host-test-'))
  const entry=join(dir,'local-host.cjs')
  for(const name of ['local-host.mjs','host-client.mjs'])await copyFile(new URL('../src/'+name,import.meta.url),join(dir,name))
  await writeFile(join(dir,'runtime.mjs'),fake)
  await build({entryPoints:[join(dir,'local-host.mjs')],platform:'node',bundle:true,format:'cjs',outfile:entry})
  const peers=[]
  const client=()=>{
    const events=[]
    const c=createHostClient({entry,dir,notify:e=>events.push(e)})
    peers.push(c)
    return {...c,events}
  }
  t.after(async()=>{
    peers.forEach(c=>c.close())
    await delay(1550)
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:120})
  })
  return {client,dir}
}
async function waitFor(fn){
  for(let n=0;n<150;n++){
    if(await fn())return
    await delay(40)
  }
  assert.fail('Timed out waiting for shared runtime test')
}
const messages=[{role:'user',content:'hello'}]
test('Two clients share one authenticated broker and isolate per-request streams',async t=>{
  const {client,dir}=await fixture(t)
  const a=client(),b=client()
  const [s1,s2]=await Promise.all([a.connect(),b.connect()])
  assert.equal(s1.pid,s2.pid)
  assert.notEqual(s1.pid,process.pid)
  const foreign=createConnection(identify(dir).address)
  foreign.on('error',()=>{})
  const closed=once(foreign,'close').catch(()=>{})
  const [greeting]=await once(foreign,'data')
  assert.deepEqual(Object.keys(JSON.parse(greeting)),['challenge'])
  foreign.write('{"op":"load","model":"unauthorized","id":1}\n')
  await closed
  assert.equal((await a.connect()).state,'idle')
  await a.load('tiny')
  await waitFor(()=>b.events.at(-1)?.model==='tiny')
  const chunks=[]
  const output=a.run({model:'tiny',messages,onProcessing:()=>chunks.push('started'),emit:s=>chunks.push(s)})
  await waitFor(()=>b.events.at(-1)?.state==='running')
  await assert.rejects(b.unload(),/using the local engine/)
  b.close()
  assert.deepEqual(await output,{tokens:2})
  assert.deepEqual(chunks,['started','hello 🌱',' more'])
  assert(!JSON.stringify(b.events).includes('hello'))
  a.close()
  const c=client()
  assert.equal((await c.connect()).pid,s1.pid)
  await c.load('second')
  assert.equal((await c.connect()).model,'second')
  await c.unload()
  assert.equal((await c.connect()).state,'idle')
  c.close()
  await waitFor(()=>readFile(join(dir,'closed-'+s1.pid),'utf8').then(s=>s==='closed',()=>false))
})
test('Bounded input, active cancellation and fresh requests after a broker interruption',async t=>{
  const {client}=await fixture(t)
  const a=client(),b=client()
  const first=await a.connect()
  await b.connect()
  await assert.rejects(a.run({model:'x',messages:[{role:'user',content:'x'.repeat(180001)}]}),/Invalid local chat/)
  const slow=a.load('slow')
  await waitFor(()=>b.events.at(-1)?.state==='loading')
  b.cancel()
  await assert.rejects(slow,/abort/i)
  await a.load('fast')
  const ctrl=new AbortController()
  const run=a.run({model:'fast',messages:[{role:'user',content:'slow'}],signal:ctrl.signal})
  await waitFor(()=>b.events.at(-1)?.state==='running')
  ctrl.abort()
  await assert.rejects(run,/abort/i)
  await waitFor(()=>b.events.at(-1)?.state==='loaded')
  const ongoing=a.run({model:'fast',messages:[{role:'user',content:'slow'}]})
  await waitFor(()=>b.events.at(-1)?.state==='running')
  a.close()
  await assert.rejects(ongoing,/disconnected/)
  await waitFor(()=>b.events.at(-1)?.state==='loaded')
  await assert.rejects(b.load('simulate-crash'),/disconnected/)
  await waitFor(()=>b.events.at(-1)?.state==='idle')
  assert(b.events.some(e=>e.state==='unavailable'))
  assert.notEqual((await b.connect()).pid,first.pid)
})
