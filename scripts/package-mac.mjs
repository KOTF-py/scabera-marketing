// Private macOS packaging. Read locked inputs only. No signing or network access.
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,realpath,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import {dependencyNotices,edition,hash,json,personalBuild,licenseStatus,localFile,sourceLicense,stagedDocuments,verifyCopies,writeJSON} from './release.mjs'

process.chdir(path.resolve(import.meta.dirname,'..'))
const {values:options}=parseArgs({options:{
  out:{type:'string'},'runtime-dir':{type:'string'},arch:{type:'string',default:'both'},edition:{type:'string',default:edition}
}})
if(options.edition!==edition)throw Error('This project packages only Scabera '+edition)
if(!['arm64','x64','both'].includes(options.arch))throw Error('Choose arch from arm64, x64 or both')
const arches=options.arch==='both'?['arm64','x64']:[options.arch]
const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3')
const run=(script,...args)=>execFileSync(python,['-B','scripts/'+script,...args],{stdio:'inherit',windowsHide:true})
const external=dir=>{
  const rel=path.relative(process.cwd(),dir||'.')
  if(!dir||!path.isAbsolute(dir)||(!path.isAbsolute(rel)&&!rel.startsWith('..'+path.sep))||path.resolve(dir)===path.parse(dir).root)
    throw Error('Use --out with an absolute staging folder outside the source tree.')
}
external(options.out)
if(!options['runtime-dir'])throw Error('Use --runtime-dir with the directory of official Electron darwin ZIPs. See docs/MAC.md.')
const runtime=await realpath(options['runtime-dir'])
const pkg=await json('package.json')
const electron=pkg.devDependencies.electron
const lock=await json('package-lock.json')
const digests=await json('node_modules/electron/checksums.json')
if(!/^\d+\.\d+\.\d+$/.test(pkg.version)||lock.version!==pkg.version||lock.packages['node_modules/electron'].version!==electron||
  (await json('node_modules/electron/package.json')).version!==electron)throw Error('Version mismatch in the locked build.')
const license=await sourceLicense(process.cwd())
const licenseSHA256=createHash('sha256').update(license).digest('hex')
for(const arch of arches){
  const filename='electron-v'+electron+'-darwin-'+arch+'.zip'
  if(await hash(localFile(runtime,filename))!==digests[filename])throw Error('Electron checksum mismatch for '+filename)
}
await mkdir(options.out,{recursive:true})
const parent=await realpath(options.out)
external(parent)
const batch=await mkdtemp(path.join(parent,'Scabera-'+edition+'-Mac-'+pkg.version+'-'))
const work=path.join(batch,'intermediate'),stage=path.join(batch,'private-stage')
await mkdir(stage)
console.log(stage)
const {buildDesktop}=await import('./build.mjs')
const {files,packages}=personalBuild(await buildDesktop(work),pkg)
const artifacts=[]
const {productName}=pkg,product=productName
const resources=path.join(batch,edition,'Resources')
const app=path.join(resources,'app')
const {notices,sbom}=await dependencyNotices(packages,product,pkg.version)
await mkdir(app,{recursive:true})
await writeJSON(path.join(app,'package.json'),{name:pkg.name,productName,version:pkg.version,main:pkg.main})
for(const name of files){
  const target=localFile(path.join(app,'build'),name)
  await mkdir(path.dirname(target),{recursive:true})
  await copyFile(localFile(work,name),target)
}
await writeFile(path.join(resources,'Dependency-Licenses.txt'),notices.replace('resources/app/build/skills/','Contents/Resources/app/build/skills/'))
await writeJSON(path.join(resources,'SBOM.cdx.json'),sbom)
for(const name of stagedDocuments)await copyFile(name,path.join(resources,path.basename(name)))
await writeFile(path.join(resources,'LICENSE-Scabera'),license,{flag:'wx'})
await verifyCopies(license,[path.join(app,'build','LICENSE'),path.join(resources,'LICENSE-Scabera')])
for(const arch of arches){
  const archive=product.replaceAll(' ','-')+'-'+pkg.version+'-mac-'+arch+'-private.zip'
  const file=path.join(stage,archive)
  console.log('Assembling '+archive)
  run('mac-bundle.py',edition,arch,runtime,resources,file)
  run('verify-mac.py',file,'--runtime-dir',runtime,'--license-sha256',licenseSHA256)
  artifacts.push({edition,arch,archive,sha256:await hash(file)})
}
await copyFile('scripts/mac-smoke.sh',path.join(stage,'mac-smoke.sh'))
await copyFile('docs/MAC.md',path.join(stage,'MAC.md'))
await writeJSON(path.join(stage,'release.json'),{version:pkg.version,electron,channel:'private-validation',platform:'darwin',
  license:licenseStatus(license),licenseSHA256,signed:false,notarized:false,nativeTested:false,artifacts})
await writeFile(path.join(stage,'SHA256SUMS.txt'),artifacts.map(a=>a.sha256+'  '+a.archive+'\n').join(''))
console.log('Private test artifacts only. Native macOS testing, signing and notarization pending.')
console.log(stage)
