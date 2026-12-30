import {copyFile,mkdir,mkdtemp,realpath,readFile,writeFile,readdir} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import path from 'node:path'
import {brandIcon,checksums,dependencyNotices,edition,embeddedDocuments,icon,personalBuild,hash,json,licenseBlockers,licenseStatus,localFile,sourceLicense,stagedDocuments,verifyCopies,writeJSON} from './release.mjs'

process.chdir(path.resolve(import.meta.dirname,'..'))
const {values:options}=parseArgs({options:{stage:{type:'boolean'},sign:{type:'boolean'},out:{type:'string'},'resources-only':{type:'boolean'}}})
const stage=!!options.stage,resourcesOnly=!!options['resources-only']
const dist='node_modules/electron/dist'
const meta=await json('package.json')
const license=await sourceLicense(process.cwd())
if(!/^\d+\.\d+\.\d+$/.test(meta.version))throw Error('Use a numeric desktop version')
if(resourcesOnly)throw Error('Personal staging requires a full independent build.')
const signer=process.env.SCABERA_SIGNER_THUMBPRINT
if(options.sign){
  if(!stage)throw Error('Signing is limited to Windows Personal staging.')
  if(!/^[a-f0-9]{40}$/i.test(signer??''))throw Error('Set SCABERA_SIGNER_THUMBPRINT to the approved 40-digit certificate thumbprint.')
  const issues=licenseBlockers(license,process.env.SCABERA_LICENSE_SHA256)
  if(issues.length)throw Error('Signing blocked. '+issues.join(' | '))
}
if(!stage)throw Error('Use --stage with --out for a private Windows package.')
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Personal packages target Windows x64.')
const external=dir=>{
  const rel=path.relative(process.cwd(),dir||'.')
  if(!dir||!path.isAbsolute(dir)||path.resolve(dir)===path.parse(dir).root||(!path.isAbsolute(rel)&&!rel.startsWith('..'+path.sep)))
    throw Error('Provide --out with an absolute staging directory outside the source tree.')
}
external(options.out)
await mkdir(options.out,{recursive:true})
const parent=await realpath(options.out)
external(parent)
const batch=await mkdtemp(path.join(parent,'Scabera-'+edition+'-'+meta.version+'-'))
const work=path.join(batch,'intermediate')
const root=path.join(batch,'private-stage')
await mkdir(root)
const {buildDesktop}=await import('./build.mjs')
await buildDesktop(work)
const receipt=await json(path.join(work,'desktop-build.json'))
const {files,packages}=personalBuild(receipt,meta)
await verifyCopies(license,[path.join(work,'LICENSE')])
const runtimeFiles=['chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll',
  'electron_wer.dll','ffmpeg.dll','icudtl.dat','LICENSES.chromium.html','resources.pak','snapshot_blob.bin',
  'v8_context_snapshot.bin','version','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll']
const runtime=await json('node_modules/electron/package.json')
if((await readFile(dist+'/version','utf8')).trim()!==runtime.version)throw Error('Electron runtime and package versions differ.')

async function writeExecutable(out,product,ico){
  const {NtExecutable,NtExecutableResource,Resource,Data}=await import('resedit')
  const exe=NtExecutable.from(await readFile(dist+'/electron.exe'))
  const res=NtExecutableResource.from(exe)
  const icons=Data.IconFile.from(ico).icons.map(item=>item.data)
  const groups=Resource.IconGroupEntry.fromEntries(res.entries)
  const versions=Resource.VersionInfo.fromEntries(res.entries)
  if(!groups.length||!versions.length)throw Error('Unexpected Electron Windows metadata')
  for(const g of groups)Resource.IconGroupEntry.replaceIconsForResource(res.entries,g.id,g.lang,icons)
  for(const v of versions){
    for(const l of v.getAllLanguagesForStringValues()){
      v.setFileVersion(meta.version+'.0',l.lang)
      v.setProductVersion(meta.version+'.0',l.lang)
      v.setStringValues(l,{CompanyName:'Scabera',ProductName:product,FileDescription:product,OriginalFilename:product+'.exe',
        InternalName:product+'.exe',FileVersion:meta.version,ProductVersion:meta.version})
    }
    v.outputToResourceEntries(res.entries)
  }
  res.outputResource(exe)
  await writeFile(path.join(out,product+'.exe'),new Uint8Array(exe.generate()))
}

// Sign only the final branded executable. The key remains in the Windows
// certificate store. No external timestamp service is configured here.
function signExecutable(root,product){
  const shell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const env={...process.env,SCABERA_EXE:path.join(root,product,product+'.exe'),SCABERA_SIGNER_THUMBPRINT:signer}
  for(const name of Object.keys(env))if(name.toLowerCase()==='psmodulepath')delete env[name]
  const script=String.raw`
    $ErrorActionPreference='Stop'
    $thumb=$env:SCABERA_SIGNER_THUMBPRINT
    $certs=@(Get-ChildItem -Path Cert:\CurrentUser\My,Cert:\LocalMachine\My -CodeSigningCert |
      Where-Object { $_.Thumbprint -eq $thumb -and $_.HasPrivateKey -and
                     $_.NotBefore -le (Get-Date) -and $_.NotAfter -gt (Get-Date) })
    if (!$certs.Count) { throw 'Approved code signing certificate with private key unavailable or expired.' }
    $cert=$certs[0]
    if (!$cert.Verify()) { throw 'Windows could not validate the approved signing certificate.' }
    $file=$env:SCABERA_EXE
    $result=Set-AuthenticodeSignature -LiteralPath $file -Certificate $cert -HashAlgorithm SHA256
    $check=Get-AuthenticodeSignature -LiteralPath $file
    if ($result.Status -ne 'Valid' -or $check.Status -ne 'Valid' -or
        $check.SignatureType -ne 'Authenticode' -or $check.SignerCertificate.Thumbprint -ne $thumb) {
      throw "Signature verification failed for $file."
    }
  `
  execFileSync(shell,['-NoProfile','-NonInteractive','-Command',script],{env,windowsHide:true,stdio:'inherit',timeout:120000})
}

const {productName,name}=meta
const product=productName
const out=path.join(root,product)
const target=path.join(out,'resources','app')
const {notices,sbom}=await dependencyNotices(packages,product,meta.version)
await mkdir(target,{recursive:true})
await writeJSON(path.join(target,'package.json'),{name,productName,version:meta.version,main:meta.main})
for(const file of files){
  const dest=localFile(path.join(target,'build'),file)
  await mkdir(path.dirname(dest),{recursive:true})
  await copyFile(localFile(work,file),dest)
}
const embeddedLicense=path.join(target,'build','LICENSE')
await verifyCopies(license,[embeddedLicense])
for(const doc of embeddedDocuments)await verifyCopies(await readFile(doc),[path.join(target,'build',path.basename(doc))])
const png=brandIcon(await readFile(path.join(work,icon)))
const header=Buffer.from('00000100010000000000010020000000000016000000','hex')
header.writeUInt32LE(png.length,14)
const ico=Buffer.concat([header,png])
await writeFile(path.join(out,'scabera.ico'),ico)
await copyFile(dist+'/LICENSE',path.join(out,'LICENSE-electron'))
await writeFile(path.join(out,'Dependency-Licenses.txt'),notices)
await writeJSON(path.join(out,'SBOM.cdx.json'),sbom)
await writeExecutable(out,product,ico)
await mkdir(path.join(out,'locales'),{recursive:true})
const locales=(await readdir(dist+'/locales')).filter(f=>/^[a-zA-Z0-9-]+\.pak$/.test(f))
if(!locales.includes('en-US.pak'))throw Error('Missing Electron locale data')
for(const file of [...runtimeFiles,...locales.map(f=>'locales/'+f)])
  await copyFile(localFile(dist,file),localFile(out,file))
const externalLicense=path.join(out,'LICENSE-Scabera')
await writeFile(externalLicense,license,{flag:'wx'})
await verifyCopies(await sourceLicense(process.cwd()),[embeddedLicense,externalLicense])
for(const doc of stagedDocuments){
  const targetFile=path.join(out,path.basename(doc))
  const bytes=await readFile(doc)
  if(!bytes.toString().trim())throw Error('Missing document contents: '+doc)
  await writeFile(targetFile,bytes,{flag:'wx'})
  const copies=[targetFile]
  if(embeddedDocuments.includes(doc))copies.push(path.join(target,'build',path.basename(doc)))
  await verifyCopies(bytes,copies)
}
const archive=product.replaceAll(' ','-')+'-'+meta.version+'-win-x64-private.zip'
console.log('Packaged '+product+' '+meta.version)
if(options.sign)signExecutable(root,product)
const tar=path.join(process.env.SystemRoot,'System32','tar.exe')
execFileSync(tar,['-a','-cf',archive,product],{cwd:root,windowsHide:true,stdio:'inherit'})
const artifacts=[{edition,product,archive,packages:packages.length,archiveSHA256:await hash(path.join(root,archive))}]
await writeJSON(path.join(root,'release.json'),{version:meta.version,channel:'private-validation',platform:'win32-x64',
  license:licenseStatus(license),licenseSHA256:await hash('LICENSE'),artifacts})
const sumfile=path.join(root,'SHA256SUMS.txt')
await writeFile(sumfile,await checksums(root))
console.log(options.sign?'Windows executable signed and verified. Private staging only.':
  'Private staging only. No signing or publishing performed.')
console.log('SHA256SUMS.txt digest: '+await hash(sumfile))
console.log(root)
