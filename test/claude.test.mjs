import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {EventEmitter} from 'node:events'
import {providerEnvironment,launch} from '../src/providers/process.mjs'
import {claudeClient,eventHandler,configureClaudeUsage,claudeProbe} from '../src/providers/claude.mjs'
import {engine} from '../src/engine.mjs'
import {openHistory} from '../src/history.mjs'
import {mkdtempDisposableSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const subscriber={loggedIn:true,subscriptionType:'max',apiProvider:'firstParty',authMethod:'claude.ai',accountId:'user-a'}
const api={loggedIn:true,apiProvider:'firstParty',authMethod:'api_key',apiKeySource:'ANTHROPIC_API_KEY'}
function cli(){
  const calls=[]
  let status=subscriber
  const client=claudeClient((exe,args,cwd,signal,env,provider)=>{
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough()})
    const call={args,provider,input:''}
    calls.push(call)
    child.stdin.setEncoding('utf8').on('data',s=>{call.input+=s})
    child.stdin.on('end',()=>{
      if(args.includes('status'))child.stdout.end(typeof status==='string'?status:JSON.stringify(status))
      else{
        child.stdout.write(JSON.stringify({type:'rate_limit_event',rate_limit_info:{rateLimitType:'five_hour',utilization:0.1}})+'\n')
        child.stdout.end(JSON.stringify({type:'result',subtype:'success',result:'Done'})+'\n')
      }
      child.exitCode=0
      child.emit('close',0)
    })
    return child
  })
  const o={exe:'cli',signal:new AbortController().signal}
  return {calls,change:s=>{status=s},probe:()=>client.claudeProbe(o),
    run:(model,onMeters)=>client.claudeRun({...o,model,onMeters,prompt:'fixture input',emit:()=>{}})}
}

test('Plans, API keys, profiles and provider sign-ins use the user’s Claude Code CLI',async()=>{
  for(const [status,label] of [
    [subscriber,'subscription'],[{...subscriber,subscriptionType:'future'},'subscription'],
    [api,'API key'],[{...api,authMethod:'api_key_helper',apiKeySource:'apiKeyHelper'},'API key'],
    [{...api,authMethod:'oauth_token'},'CLI token'],
    [{loggedIn:true,apiProvider:'firstParty',authMethod:'profile'},'CLI billing'],
    ...['bedrock','foundry','vertex','anthropicGoogleCloud','anthropicAws','mantle'].map((apiProvider,i)=>
      [{loggedIn:true,apiProvider,authMethod:'third_party'},['Bedrock','Foundry','Vertex','Google Cloud','AWS','Mantle'][i]])
  ]){
    const c=cli(),meters=[]
    c.change({...status,email:'example@invalid.test',orgId:'hidden-organization'})
    const probe=await c.probe()
    assert.equal(c.calls.length,1)
    assert.equal(c.calls[0].input,'')
    assert.deepEqual(c.calls[0].args.slice(-3),['auth','status','--json'])
    assert.equal(probe.models[1].name,'Sonnet · '+label)
    assert.equal(!!probe.meterOwner,label==='subscription')
    assert.doesNotMatch(JSON.stringify(probe),/example@|hidden-organization|user-a|apiKeySource|identity/)
    await c.run(probe.models[1].id,rows=>meters.push(...rows))
    assert.equal(c.calls.length,3)
    const send=c.calls[2]
    assert.equal(send.provider,status.apiProvider)
    assert.equal(send.input,'fixture input')
    assert.deepEqual(send.args.slice(-2),['--model','sonnet'])
    assert.ok(send.args.includes('--strict-mcp-config'))
    assert.ok(send.args.includes('--no-session-persistence'))
    assert.equal(send.args[send.args.indexOf('--tools')+1],'')
    for(const {args} of c.calls){
      assert.ok(args.includes('--safe-mode'))
      assert.equal(args.includes('--restricted'),false)
      assert.equal(args[args.indexOf('--setting-sources')+1],'user')
      assert.equal(args.includes('fixture input'),false)
    }
    assert.equal(meters.length,label==='subscription'?1:0)
  }
})
test('Changed account, provider, billing method or sign-out blocks the prompt until checked again',async()=>{
  for(const next of [api,{...subscriber,accountId:'user-b'},{...subscriber,orgId:'org-b'},
    {...subscriber,apiKeySource:'ANTHROPIC_API_KEY'},{...subscriber,loggedIn:false},
    {loggedIn:true,apiProvider:'bedrock',authMethod:'third_party'},'invalid JSON']){
    const c=cli()
    const {models}=await c.probe()
    c.change(next)
    await assert.rejects(c.run(models[0].id),/billing route changed/)
    c.change(subscriber)
    await assert.rejects(c.run(models[0].id),/billing route changed/)
    assert.equal(c.calls.every(v=>v.args.includes('status')&&!v.input),true)
  }
  const c=cli()
  await c.probe()
  c.change(api)
  const {models}=await c.probe()
  await assert.rejects(c.run('default'),/Choose a model/)
  assert.equal(c.calls.every(v=>v.args.includes('status')&&!v.input),true)
  await c.run(models[0].id)
  assert.ok(c.calls.at(-1).args.includes('-p'))
  assert.ok(!c.calls.at(-1).args.includes('--model'))
})
test('Sign-in checks return no models for malformed or unconfigured CLI responses',async()=>{
  const c=cli()
  for(const status of [undefined,null,{},'not JSON',{...subscriber,authMethod:'none'},
    {...subscriber,authMethod:null},{...subscriber,apiProvider:''},{...subscriber,loggedIn:'true'}]){
    c.change(status)
    assert.deepEqual((await c.probe()).models,[])
  }
})
test('Cloud credentials stay confined to the matching client and Claude provider',()=>{
  const source={HOME:'profile',NODE_OPTIONS:'other',OTHER_API_KEY:'other',ANTHROPIC_ADMIN_KEY:'other',
    ANTHROPIC_API_KEY:'cli',CLAUDE_CONFIG_DIR:'cli',CLAUDE_CODE_USE_VERTEX:'1',AWS_PROFILE:'aws',
    GOOGLE_APPLICATION_CREDENTIALS:'google',AZURE_CLIENT_ID:'azure',CLAUDE_CODE_OAUTH_TOKEN:'cli',
    ANTHROPIC_PROFILE:'work',CLAUDE_CODE_RESTRICTED:'1'}
  assert.deepEqual(providerEnvironment(source),{HOME:'profile'})
  const inherited={HOME:'profile',ANTHROPIC_API_KEY:'cli',CLAUDE_CONFIG_DIR:'cli',CLAUDE_CODE_USE_VERTEX:'1',
    CLAUDE_CODE_OAUTH_TOKEN:'cli',ANTHROPIC_PROFILE:'work'}
  assert.deepEqual(providerEnvironment(source,'status'),inherited)
  assert.deepEqual(providerEnvironment(source,'firstParty'),inherited)
  assert.deepEqual(providerEnvironment(source,'vertex'),{...inherited,GOOGLE_APPLICATION_CREDENTIALS:'google'})
  assert.deepEqual(providerEnvironment(source,'bedrock'),{...inherited,AWS_PROFILE:'aws'})
  assert.deepEqual(providerEnvironment(source,'foundry'),{...inherited,AZURE_CLIENT_ID:'azure'})
  assert.throws(()=>launch(process.execPath,[],tmpdir(),new AbortController().signal,{},'status'),/unavailable/)
})

test('streamed response is not duplicated and rate events are scaled once',()=>{
  let t='',meters
  const read=eventHandler({emit:s=>t+=s,onMeters:v=>meters=v})
  read({type:'stream_event',event:{delta:{type:'text_delta',text:'Hi'}}})
  read({type:'rate_limit_event',rate_limit_info:{utilization:.25,resetsAt:30}})
  assert(read({type:'result',subtype:'success',result:'Hi'}))
  assert.equal(t,'Hi')
  assert.equal(meters[0].used,25)
  assert.equal(meters[0].resetsAt,30000)
  assert.throws(()=>read({type:'result',subtype:'success',is_error:true}))
})

test('Status-only or malformed rate events never create a numeric allowance',()=>{
  const rows=[]
  const receive=eventHandler({emit:()=>{},onMeters:meters=>rows.push(...meters)})
  const event=info=>receive({type:'rate_limit_event',rate_limit_info:info})
  for(const utilization of [undefined,NaN,null,'0.5',-0.1,1.1])
    event({status:'allowed',rateLimitType:'five_hour',utilization,resetsAt:99})
  for(const resetsAt of ['99',{},Infinity,-2,1e16])event({utilization:0.1,resetsAt})
  assert.deepEqual(rows,[])
  event({utilization:0,rateLimitType:'five_hour'})
  event({utilization:1,rateLimitType:'seven_day',resetsAt:99})
  assert.deepEqual(rows,[{label:'five hour',used:0,resetsAt:undefined},{label:'seven day',used:100,resetsAt:99000}])
})

const first='1'.repeat(64),second='2'.repeat(64)
function profile(t){
  const folder=mkdtempDisposableSync(join(tmpdir(),'scabera-usage-'))
  t.after(()=>{configureClaudeUsage(null);folder.remove()})
  return {file:join(folder.path,'claude-usage.json'),start:()=>configureClaudeUsage(folder.path)}
}
test('Only known, unexpired observations survive a restart and each retains its own date',t=>{
  let now=1000
  t.mock.method(Date,'now',()=>now)
  const {start,file}=profile(t)
  const cache=start()
  cache.connect(first)
  cache.report(first,{label:'five hour',used:28,resetsAt:3000,private:'do not save'})
  now=1500
  cache.report(first,{label:'seven day',used:5,resetsAt:9000})
  cache.report(first,{label:'unknown label',used:35,resetsAt:5000})
  cache.report(first,{label:'seven day opus',used:15})
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{
    owner:first,rows:[{label:'five hour',used:28,checked:1000,resetsAt:3000},
      {label:'seven day',used:5,checked:1500,resetsAt:9000}]
  })
  now=2000
  const next=start()
  assert.deepEqual(next.connect(first).map(m=>m.checked),[1000,1500])
  assert.equal(next.connect(first),undefined,'A probe must not replace active measurements')
  now=3000
  assert.deepEqual(start().connect(first),[{label:'seven day',used:5,checked:1500,resetsAt:9000}])
  now=10000
  assert.equal(start().connect(first),undefined)
  assert.equal(existsSync(file),false)
})
test('Retrying a failed Claude check restores the latest unexpired observations for that account',async t=>{
  let now=1000,fail=false,owner=first
  t.mock.method(Date,'now',()=>now)
  const {start,file}=profile(t)
  const cache=start()
  cache.connect(first)
  cache.report(first,{label:'five hour',used:10,resetsAt:3000})
  const earlier=readFileSync(file)
  now=1500
  cache.report(first,{label:'five hour',used:26,resetsAt:3000})
  cache.report(first,{label:'seven day',used:12,resetsAt:9000})
  // A stale disk copy must never override the newer process observation.
  writeFileSync(file,earlier)
  const probe=o=>fail?claudeProbe({...o,exe:process.execPath,signal:AbortSignal.abort()}):
    {models:[{id:'test',name:'Test'}],meterOwner:owner,meters:cache.connect(owner)}
  const desk=engine(openHistory(':memory:'),()=>{},{drivers:{claude:[probe]},agents:{claude:'fixture'}})
  desk.setCloudEnabled(true)
  t.after(()=>desk.close())
  const check=async failed=>{
    fail=failed
    await desk.check('claude')
    return desk.view().providers.find(p=>p.id==='claude')
  }
  assert.equal((await check(false)).models.length,1)
  assert.deepEqual((await check(true)).models,[])
  now=2000
  assert.deepEqual((await check(false)).meters.map(m=>[m.used,m.checked]),[[26,1500],[12,1500]])
  assert.deepEqual((await check(true)).meters,[])
  now=3000
  assert.deepEqual((await check(false)).meters.map(m=>[m.used,m.checked]),[[12,1500]])
  await check(true)
  owner=second
  assert.deepEqual((await check(false)).meters,[])
})
test('Sign-out, switching accounts and late events cannot expose a previous allowance',t=>{
  const {start,file}=profile(t)
  const c=start(),meter={label:'five hour',used:13,resetsAt:Date.now()+10000}
  c.connect(first);c.report(first,meter)
  assert.equal(c.connect(second),undefined)
  c.report(first,meter)
  assert.equal(existsSync(file),false)
  c.report(second,meter)
  assert.equal(start().connect(null),undefined)
  assert.equal(existsSync(file),false)
  assert.equal(start().connect(second),undefined)
})
test('An unreadable, malformed or future-dated observation never becomes a current reading',t=>{
  const {start,file}=profile(t)
  const row={label:'five hour',used:13,checked:Date.now(),resetsAt:Date.now()+100000}
  for(const raw of ['{',' '.repeat(9000),...[
    {...row,used:101},{...row,checked:Date.now()+50000},{...row,label:'unexpected'},{...row,resetsAt:0}
  ].map(item=>JSON.stringify({owner:first,rows:[item]}))]){
    writeFileSync(file,raw)
    assert.equal(start().connect(first),undefined)
  }
})
