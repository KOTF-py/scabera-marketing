import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {setStudioKey,unslothInventory,unslothProbe,unslothRun} from '../src/providers/unsloth.mjs'

async function fixture(t){
  const home=await mkdtemp(join(tmpdir(),'scabera-unsloth-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const write=async(path,data='GGUF12345678')=>{
    const file=join(home,path)
    await mkdir(dirname(file),{recursive:true})
    await writeFile(file,data)
  }
  return {home,write}
}
test('Unsloth inventory groups split files within one snapshot, deduplicates and omits auxiliary weights',async t=>{
  const {home,write}=await fixture(t)
  const repo='.cache/huggingface/hub/models--local--test/snapshots/'
  for(const name of ['a/model-A.gguf','b/model-A-00001-of-00002.gguf','b/model-A-00002-of-00002.gguf',
    'a/Q_3/model-B-00001-of-00002.gguf','a/Q_3/model-B-00002-of-00002.gguf',
    'a/model-C-00001-of-00002.gguf','b/model-C-00002-of-00002.gguf',
    'a/mmproj-model.gguf','a/dflash-model.gguf','a/model.gguf.incomplete'])await write(repo+name)
  await write(repo+'a/placeholder.gguf','version https://git-lfs.github.com/spec/v1')
  await write('.unsloth/studio/exports/model-D/model.safetensors',Buffer.alloc(64))
  await write('.unsloth/studio/exports/model-D/config.json',JSON.stringify({architectures:['ExampleForCausalLM']}))
  await write('.unsloth/studio/models/encoder/model.safetensors',Buffer.alloc(64))
  await write('.unsloth/studio/models/encoder/config.json',JSON.stringify({architectures:['BertModel']}))
  const list=await unslothInventory({home,env:{}})
  assert.deepEqual(list.map(m=>[m.name,m.source,m.sizeBytes]),[
    ['model-A.gguf','Hugging Face cache',12],['model-B.gguf','Hugging Face cache',24],
    ['model-D.safetensors','Unsloth Studio',64]])
  assert.ok(!JSON.stringify(list).includes(home))
})
test('Mac catalog discovers dedicated model folders and caches without scanning unrelated files',async t=>{
  const {home,write}=await fixture(t)
  const files=[
    ['Models/Example/tiny.gguf','Local models'],
    ['Library/Application Support/LM Studio/models/org/item/apple.gguf','LM Studio'],
    ['Library/Application Support/Unsloth Studio/models/orange.gguf','Unsloth Studio'],
    ['Library/Application Support/Scabera Personal/models/mine.gguf','Scabera'],
    ['Library/Caches/llama.cpp/one.gguf','llama.cpp'],
    ['Library/Caches/huggingface/hub/models--test--example/snapshots/version/other.gguf','Hugging Face cache'],
    ['.cache/lm-studio/models/model/old.gguf','LM Studio'],
    ['.cache/llama.cpp/two.gguf','llama.cpp'],
    ['.unsloth/models/studio.gguf','Unsloth Studio']
  ]
  for(const [path] of files)await write(path)
  await write('Documents/private.gguf')
  await write('Downloads/other.gguf')
  await write('Models/mmproj-vision.gguf')
  const list=await unslothInventory({home,env:{},platform:'darwin'})
  assert.equal(list.length,files.length)
  for(const [path,source] of files){
    const name=path.split('/').at(-1)
    const item=list.find(f=>f.name===name)
    assert.equal(item?.source,source)
    assert.equal(item?.modelId,'direct:'+name)
    assert(!('path' in item))
  }
  assert.deepEqual(await unslothInventory({home,env:{},platform:'win32'}),[])
})
const key='sk-unsloth-qa'
const health={service:'Unsloth UI Backend',status:'healthy'}
const localModel={loaded:true,owned_by:'unsloth-studio',id:'local/chat'}
async function mockStudio(t,responder){
  const {home,write}=await fixture(t)
  await write('.unsloth/studio/models/offline.gguf')
  t.mock.property(process,'env',{HOME:home,USERPROFILE:home,HF_HOME:'',HF_HUB_CACHE:'',
    HUGGINGFACE_HUB_CACHE:'',UNSLOTH_STUDIO_AUTH_TOKEN:key,SCABERA_UNSLOTH_PORT:'8888'})
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests.push({url,opts})
    return responder(url,opts)
  })
  return {requests,home}
}
test('a different service never receives the key and offline files cannot be selected',async t=>{
  const {requests,home}=await mockStudio(t,()=>Response.json({...health,service:'unrelated'}))
  const result=await unslothProbe({home})
  assert.deepEqual(result.models,[])
  assert.ok(result.inventory.some(m=>m.name==='offline.gguf'))
  assert.match(result.status,/Start Unsloth Studio/)
  assert.equal(requests.length,1)
  assert.equal(requests[0].opts.headers,undefined)
})
test('Studio filters unconfirmed, remote, cold and media models and rechecks residency before every run',async t=>{
  let loaded=true
  const {requests,home}=await mockStudio(t,url=>url.endsWith('/api/health')?Response.json(health):Response.json({data:[
    {...localModel,loaded},{...localModel,id:'cold',loaded:false},{...localModel,id:'image',task:'text-to-image'},
    {...localModel,id:'proxy',owned_by:'external'},{id:'missing'},{...localModel,id:'remote',remote_model:'cloud'}
  ]}))
  const result=await unslothProbe({home})
  assert.deepEqual(result.models,[{id:localModel.id,name:localModel.id}])
  assert.equal(JSON.stringify(result).includes(key),false)
  loaded=false
  await assert.rejects(unslothRun({model:localModel.id}),/no longer loaded/)
  assert.equal(requests.length,4)
  assert.ok(requests.every(({opts})=>!opts.method))
})
test('Studio streams a fixture response via loopback only, without redirects or authorization on health',async t=>{
  const {requests}=await mockStudio(t,url=>{
    if(url.endsWith('/api/health'))return Response.json(health)
    if(url.endsWith('/v1/models'))return Response.json({data:[localModel]})
    return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n')
  })
  let text=''
  await unslothRun({model:localModel.id,messages:[],emit:s=>text+=s})
  assert.equal(text,'hi')
  assert.deepEqual(requests.map(r=>r.url),['/api/health','/v1/models','/v1/chat/completions'].map(s=>'http://127.0.0.1:8888'+s))
  assert.ok(requests.every(r=>r.opts.redirect==='error'))
  assert.equal(requests[0].opts.headers,undefined)
  assert.equal(requests[1].opts.headers.Authorization,'Bearer '+key)
  assert.deepEqual(JSON.parse(requests[2].opts.body),{model:localModel.id,messages:[],stream:true})
})
test('Studio drops error bodies and refuses untrusted port strings before a request',async t=>{
  const {requests,home}=await mockStudio(t,url=>url.endsWith('/api/health')?Response.json(health):new Response(key,{status:401}))
  const result=await unslothProbe({home})
  assert.match(result.status,/inference key/)
  assert.ok(!JSON.stringify(result).includes(key))
  process.env.SCABERA_UNSLOTH_PORT='8888@invalid.test'
  await assert.rejects(unslothRun({model:'ignored'}),/Invalid/)
  assert.equal(requests.length,2)
})
test('Studio prefers the loaded quantization over duplicate generic model rows',async t=>{
  const {home}=await mockStudio(t,url=>url.endsWith('/api/health')?Response.json(health):Response.json({data:[
    localModel,{...localModel,id:'local/chat:Q4',quant:'Q4'},{...localModel,id:'local/chat:Q8',quant:'Q8',loaded:false}
  ]}))
  const {models}=await unslothProbe({home})
  assert.deepEqual(models,[{id:'local/chat:Q4',name:'local/chat:Q4'}])
})
test('Studio requires an explicit API key and avoids proxy mode',async t=>{
  const {requests,home}=await mockStudio(t,()=>Response.json(health))
  delete process.env.UNSLOTH_STUDIO_AUTH_TOKEN
  const result=await unslothProbe({home})
  assert.match(result.status,/UNSLOTH_STUDIO_AUTH_TOKEN/)
  process.env.NODE_USE_ENV_PROXY='1'
  await assert.rejects(unslothRun({model:'ignored'}),/proxy mode/)
  assert.equal(requests.length,1)
})
test('GUI key stays in this process only and can be forgotten',async t=>{
  const {requests,home}=await mockStudio(t,url=>Response.json(url.endsWith('health')?health:{data:[localModel]}))
  delete process.env.UNSLOTH_STUDIO_AUTH_TOKEN
  t.after(()=>setStudioKey(''))
  assert.throws(()=>setStudioKey('not a studio key'))
  setStudioKey(key)
  const data=await unslothProbe({home})
  assert.equal(data.sessionKeySet,true)
  assert.equal(data.models[0].id,localModel.id)
  assert(!JSON.stringify(data).includes(key))
  assert.equal(requests[0].opts.headers,undefined)
  assert.equal(requests[1].opts.headers.Authorization,'Bearer '+key)
  assert.equal(process.env.UNSLOTH_STUDIO_AUTH_TOKEN,undefined)
  setStudioKey('')
  assert.deepEqual((await unslothProbe({home})).models,[])
})
