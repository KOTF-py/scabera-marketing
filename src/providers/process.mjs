import {spawn} from 'node:child_process'
import {accessSync,constants,openSync,readSync,closeSync,realpathSync,statSync,readdirSync} from 'node:fs'
import {win32,posix} from 'node:path'
import {homedir} from 'node:os'

function directories(root){
  try{return readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)}catch{return []}
}
function executable(path){
  try{
    if(!statSync(path,{throwIfNoEntry:false})?.isFile())return
    accessSync(path,constants.X_OK)
    const target=realpathSync.native(path),header=Buffer.alloc(1024)
    const fd=openSync(path,'r')
    try{return {target,header:header.subarray(0,readSync(fd,header,0,header.length,0))}}
    finally{closeSync(fd)}
  }catch{return}
}

// A GUI launch can have a minimal PATH, even when an installed CLI relies on
// #!/usr/bin/env. Check interpreters against the same path the child will see.
export function providerSearch({platform,arch,home,cwd,env,dirs,file}){
  const win=platform==='win32',paths=win?win32:posix
  const {join,normalize,delimiter,sep}=paths
  const key=p=>win?normalize(p).toLowerCase():normalize(p)
  const work=[cwd,env.INIT_CWD].filter(p=>p&&paths.isAbsolute(p)&&key(p)!==key(home)&&key(p)!==key(paths.parse(p).root))
    .map(p=>key(p).replace(/[\\/]$/,''))
  const safe=p=>{
    if(!p||!paths.isAbsolute(p)||p.includes(delimiter)||/[\0\r\n"]/.test(p))return false
    if(win&&(!/^[a-z]:[\\/]/i.test(p)||p.slice(2).includes(':')))return false
    const clean=key(p)
    return clean!==key(paths.parse(p).root)&&!work.some(w=>clean===w||clean.startsWith(w+sep))&&
      !/(?:^|[\\/])(?:node_modules[\\/]\.bin|\.venv|\.git|WindowsApps)(?:[\\/]|$)/i.test(clean)
  }
  const local=win&&(safe(env.LOCALAPPDATA)?env.LOCALAPPDATA:join(home,'AppData','Local'))
  const npm=win?[env.NPM_CONFIG_PREFIX,join(safe(env.APPDATA)?env.APPDATA:join(home,'AppData','Roaming'),'npm'),
    join(home,'Tools','Node'),join(local,'Programs','nodejs'),env.ProgramFiles&&join(env.ProgramFiles,'nodejs')]:[]
  const defaults=win?[join(local,'agy','bin'),join(local,'Microsoft','WinGet','Links'),...npm]:
    [join(home,'.antigravity','bin'),join(home,'.npm-global','bin'),join(home,'.cargo','bin'),
      ...(platform==='darwin'?['/opt/homebrew/bin']:[]),'/usr/local/bin','/usr/bin','/bin']
  const listed=(env.PATH??env.Path??'').split(delimiter).map(p=>p.trim().replace(/^"([^"]+)"$/,'$1'))
  const localBin=join(home,'.local','bin')
  const bins=[...new Set([localBin,...defaults,...listed].filter(safe).map(p=>normalize(p)))]
  const native=f=>{
    if(!f||!safe(f.target)||f.header.length<4)return false
    if(win){
      const offset=f.header.length>=64&&f.header.readUInt32LE(60)
      return /\.exe$/i.test(f.target)&&f.header.readUInt16LE(0)===0x5a4d&&offset>=64&&
        offset+4<=f.header.length&&f.header.readUInt32LE(offset)===0x4550
    }
    const magic=f.header.readUInt32BE(0)
    return platform==='darwin'?[0xcffaedfe,0xfeedfacf,0xcafebabe,0xcafebabf].includes(magic):magic===0x7f454c46
  }
  const usable=path=>{
    if(!safe(path)||(win&&!/\.exe$/i.test(path)))return false
    const f=file(path)
    if(native(f))return true
    if(win||!f||!safe(f.target))return false
    const spec=/^#![ \t]*(\/[^ \t\r\n]+)(?:[ \t]+([a-z0-9.]+))?[ \t]*\n/.exec(f.header.toString())
    if(!spec||!safe(spec[1])||!native(file(spec[1])))return false
    const runner=/^(?:node|python(?:\d+(?:\.\d+)?)?)$/
    if(!spec[2])return runner.test(paths.basename(spec[1]))
    if(!['/usr/bin/env','/bin/env'].includes(spec[1])||!runner.test(spec[2]))return false
    for(const dir of bins){
      const interpreter=file(join(dir,spec[2]))
      if(interpreter)return native(interpreter)
    }
    return false
  }
  function agents(){
    const children=(path,pattern)=>dirs(path).filter(s=>pattern.test(s)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true})).map(s=>join(path,s))
    const managed=win&&safe(local)?children(join(local,'Claude-Data'),/^claude_[a-z0-9]+$/i)
      .flatMap(p=>children(join(p,'claude-code'),/^\d+(?:\.\d+)+$/))
      .flatMap(p=>children(p,/^[\w-]+$/)).map(p=>join(p,'claude.exe')):[]
    // npm's .cmd and .ps1 shims never run. Use the architecture-specific
    // native binary in the nested, hoisted or legacy vendor layout.
    const cpu={x64:'x86_64',arm64:'aarch64'}[arch]
    const codex=win&&cpu?bins.flatMap(p=>{
      const scope=join(p,'node_modules','@openai'),pkg='codex-win32-'+arch
      const names=dirs(scope)
      if(!names.includes('codex')&&!names.includes(pkg))return []
      return [join(scope,'codex','node_modules','@openai',pkg),join(scope,pkg),join(scope,'codex')].flatMap(root=>
        ['bin','codex'].map(folder=>join(root,'vendor',cpu+'-pc-windows-msvc',folder,'codex.exe')))
    }):[]
    const find=(name,preferred=[])=>[...preferred,...bins.map(dir=>join(dir,name+(win?'.exe':'')))].find(usable)??null
    return {claude:find('claude',win?[join(localBin,'claude.exe'),...managed]:[]),
      openai:find('codex',codex),google:find('agy'),mistral:find('vibe-acp')}
  }
  return {agents,usable,path:bins.join(delimiter)}
}
const search=(options={})=>providerSearch({platform:process.platform,arch:process.arch,home:homedir(),cwd:process.cwd(),
  env:process.env,dirs:directories,file:executable,...options})
export const findAgents=options=>search(options).agents()

// Pass Claude Code’s own launch settings only to the discovered Claude executable.
// Cloud-specific credentials are needed only for a matching CLI provider, never
// by other agents or for checking sign-in.
const base=/^(APPDATA|LOCALAPPDATA|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|USERDOMAIN|USERNAME|COMPUTERNAME|SystemRoot|SystemDrive|WINDIR|COMSPEC|PATHEXT|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|PROGRAMW6432|TEMP|TMP|LANG|LC_ALL|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|OS)$/i
const claudeConfig=/^(?:CLAUDE_CONFIG_DIR|CLAUDE_CODE_(?:GIT_BASH_PATH|OAUTH_TOKEN|USE_(?:ANTHROPIC_AWS|ANTHROPIC_GOOGLE_CLOUD|BEDROCK|MANTLE|VERTEX|FOUNDRY)|SKIP_(?:ANTHROPIC_AWS|ANTHROPIC_GOOGLE_CLOUD|BEDROCK|MANTLE|VERTEX|FOUNDRY)_AUTH)|ANTHROPIC_(?:API_KEY|AUTH_TOKEN|BASE_URL|PROFILE|CONFIG_DIR|CUSTOM_HEADERS|FEDERATION_RULE_ID|ORGANIZATION_ID|WORKSPACE_ID|MODEL|DEFAULT_[A-Z]+_MODEL|AWS_(?:API_KEY|BASE_URL|WORKSPACE_ID)|BEDROCK_(?:BASE_URL|MANTLE_BASE_URL|REGION_PREFIX)|GOOGLE_CLOUD_(?:BASE_URL|LOCATION|PROJECT|WORKSPACE_ID)|FOUNDRY_(?:API_KEY|AUTH_TOKEN|BASE_URL|RESOURCE)|VERTEX_(?:BASE_URL|PROJECT_ID))|VERTEX_REGION_CLAUDE_[A-Z0-9_]+|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/i
const aws=/^AWS_(?:REGION|DEFAULT_REGION|PROFILE|DEFAULT_PROFILE|CONFIG_FILE|SHARED_CREDENTIALS_FILE|WEB_IDENTITY_TOKEN_FILE|ROLE_ARN|ROLE_SESSION_NAME|ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|BEARER_TOKEN_BEDROCK|CA_BUNDLE)$/i
const google=/^(?:GOOGLE_(?:APPLICATION_CREDENTIALS|CLOUD_PROJECT|CLOUD_QUOTA_PROJECT)|GCLOUD_PROJECT|CLOUDSDK_CONFIG|CLOUD_ML_REGION)$/i
const azure=/^AZURE_(?:CLIENT_ID|TENANT_ID|CLIENT_SECRET|CLIENT_CERTIFICATE_PATH|CLIENT_CERTIFICATE_PASSWORD|AUTHORITY_HOST|FEDERATED_TOKEN_FILE|CONFIG_DIR)$/i
const platformEnv=new Map([['bedrock',aws],['mantle',aws],['anthropicAws',aws],['vertex',google],['anthropicGoogleCloud',google],['foundry',azure]])
export function providerEnvironment(source,claudeProvider){
  const env={}
  for(const name of Object.keys(source)){
    if(base.test(name)||claudeProvider&&(claudeConfig.test(name)||platformEnv.get(claudeProvider)?.test(name)))
      env[name]=source[name]
  }
  return env
}

export function launch(exe,args,cwd,signal,extraEnv={},claudeProvider) {
  const providers=search()
  if(!providers.usable(exe)||claudeProvider&&exe!==providers.agents().claude)throw Error('Provider executable unavailable.')
  signal?.throwIfAborted()
  const env=providerEnvironment(process.env,claudeProvider)
  const child=spawn(exe,args,{cwd,stdio:'pipe',shell:false,windowsHide:true,env:{...env,NO_COLOR:'1',PYTHONUTF8:'1',...extraEnv,PATH:providers.path}})
  child.stdin.on('error',()=>{})
  const abort=()=>{if(child.exitCode===null && !child.killed) child.kill()}
  signal?.addEventListener('abort',abort,{once:true})
  child.once('close',()=>signal?.removeEventListener('abort',abort))
  return child
}
