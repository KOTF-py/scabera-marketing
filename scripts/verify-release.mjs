import {execFileSync} from 'node:child_process'
import {readFile,readdir} from 'node:fs/promises'
import path from 'node:path'
import {isDeepStrictEqual,parseArgs} from 'node:util'
import {brandIcon,checkInventory,checksums,edition,embeddedDocuments,filesIn,icon,page,renderer,hash,json,licenseStatus,productionBlockers,skillComponents,skillFiles,sourceLicense,stagedDocuments,verifyCopies} from './release.mjs'

const {values,positionals}=parseArgs({options:{production:{type:'boolean'}},allowPositionals:true})
const [root]=positionals
function requireThat(ok,message){if(!ok)throw Error(message)}
requireThat(positionals.length===1&&path.isAbsolute(root)&&process.platform==='win32',
  'Usage on Windows: node scripts/verify-release.mjs <absolute private-stage directory> [--production]')
const at=f=>path.join(root,f)
const source=path.resolve(import.meta.dirname,'..')
const license=await sourceLicense(source)
const manifest=await json(at('release.json'))
const {version,channel,platform,artifacts}=manifest
requireThat(/^\d+\.\d+\.\d+$/.test(version)&&version===(await json(path.join(source,'package.json'))).version&&
  channel==='private-validation'&&platform==='win32-x64'&&Array.isArray(artifacts)&&artifacts.length===1&&artifacts[0].edition===edition,
  'Unexpected release metadata')
requireThat(manifest.license===licenseStatus(license)&&manifest.licenseSHA256===await hash(path.join(source,'LICENSE')),
  'Windows release license metadata differs from LICENSE')
const checksumFile=at('SHA256SUMS.txt')
const digest=await hash(checksumFile)
const records=await readFile(checksumFile,'utf8')
requireThat(records===await checksums(root),'Stage checksum mismatch. Rebuild from source.')
requireThat(!/  (?:.*\/)?(?:\.env\S*|.*\.(?:sqlite\w*|db|log|map|key|pem|pfx|bak|ts|tsx|mjs))$/im.test(records),
  'Unexpected source, configuration or user data in the bundle')

// Hash ZIP entries without extracting files or invoking an executable from the archive.
// PowerShell receives paths via environment variables, never as command text.
function inspectWindows(executable,archive){
  const cmd=[
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '$zip=[System.IO.Compression.ZipFile]::OpenRead($env:SCABERA_ARCHIVE)',
    '$sha=[System.Security.Cryptography.SHA256]::Create()',
    'try { $files=foreach ($entry in $zip.Entries) {',
    "  if ($entry.FullName.EndsWith('/')) { continue }",
    '  $stream=$entry.Open()',
    "  try { [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant()+'  '+$entry.FullName }",
    '  finally { $stream.Dispose() }',
    '} } finally { $zip.Dispose(); $sha.Dispose() }',
    '$signature=Get-AuthenticodeSignature -LiteralPath $env:SCABERA_EXE',
    '$version=(Get-Item -LiteralPath $env:SCABERA_EXE).VersionInfo',
    '@{signature=$signature.Status.ToString(); signer=$signature.SignerCertificate.Thumbprint;',
    'signatureType=$signature.SignatureType.ToString();',
    'product=$version.ProductName; description=$version.FileDescription; version=$version.FileVersion;',
    'name=$version.OriginalFilename; files=$files} | ConvertTo-Json -Compress'
  ].join('\n')
  const shell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const env={...process.env,SCABERA_ARCHIVE:archive,SCABERA_EXE:executable}
  // Windows PowerShell 5 must load its own built-in modules when launched from PowerShell 7.
  for(const name of Object.keys(env))if(name.toLowerCase()==='psmodulepath')delete env[name]
  return JSON.parse(execFileSync(shell,['-NoProfile','-NonInteractive','-Command',cmd],{env,windowsHide:true,encoding:'utf8',timeout:120000}))
}

const expected=['SHA256SUMS.txt','release.json'],blockers=[]
if(digest!==process.env.SCABERA_CHECKSUMS_SHA256?.toLowerCase())blockers.push('Missing or mismatched approved SHA256SUMS.txt digest')
const product='Scabera '+edition
const archive=product.replaceAll(' ','-')+'-'+version+'-win-x64-private.zip'
expected.push(product,archive)
const [artifact]=artifacts
requireThat(artifact?.product===product&&artifact.archive===archive&&artifact.archiveSHA256===await hash(at(archive)),
  'Invalid release manifest for '+product)
const file=name=>path.join(root,product,name)
const executable=product+'.exe'
const png=brandIcon(await readFile(file('resources/app/build/'+icon)))
const ico=await readFile(file('scabera.ico'))
requireThat(ico.length===22+png.length&&ico.readUInt32LE(18)===22&&ico.subarray(22).equals(png),'Incorrect shortcut icon for '+product)
const {NtExecutable,NtExecutableResource}=await import('resedit')
const entries=NtExecutableResource.from(NtExecutable.from(await readFile(file(executable)),{ignoreCert:true})).entries
const icons=entries.filter(entry=>entry.type===3)
requireThat(icons.length>0&&icons.every(icon=>Buffer.from(icon.bin).equals(png)),'Incorrect embedded icon for '+product)
const report=inspectWindows(file(executable),at(archive))
requireThat(report.product===product&&report.description===product&&report.version===version&&report.name===executable,
  'Wrong Windows product metadata for '+product)
const tree=records.split('\n').filter(line=>line.slice(66).startsWith(product+'/'))
requireThat(!tree.some(line=>/\/hat(?:-[A-Z0-9]+)?\.png$/i.test(line)),'Internal image in '+product)
requireThat(tree.sort().join('\n')===report.files.sort().join('\n'),'ZIP contents differ from staged files for '+product)
const app=await json(file('resources/app/package.json'))
const build=name=>file('resources/app/build/'+name)
checkInventory(await filesIn(build('')))
await verifyCopies(await readFile(path.join(source,'ui/index.html')),[build(page)])
await verifyCopies(await readFile(path.join(source,'src/preload.cjs')),[build('preload.cjs')])
const main=await readFile(build('main.cjs'),'utf8')
requireThat(app.name==='scabera-'+edition.toLowerCase()&&app.productName==='Scabera '+edition&&
  app.version===version&&app.main==='build/main.cjs'&&main.includes(product)&&main.includes(page)&&
  main.includes('com.scabera.'+edition.toLowerCase()+'.personal')&&/\bpersonal:\s*true\b/.test(main)&&
  ['local','unsloth','acp','claude','codex','process','rpc'].every(name=>main.includes('src/providers/'+name+'.mjs')),
  'Unexpected app or Personal mode for '+product)
for(const name of ['main.cjs','local-host.cjs',renderer+'.js']){
  const script=await readFile(build(name),'utf8')
  requireThat(!/[A-Z]:[\\/]+(?:Users|Scabera-local-build)[\\/]+/i.test(script),'Workstation path in '+name)
  if(name!=='main.cjs')requireThat(!/src\/(?:integrations|providers\/(?:claude|codex|acp|rpc|process))\.mjs/i.test(script),
    'Unexpected subscription connector in '+name)
}
const text=async f=>(await readFile(file(f),'utf8')).trim()
for(const name of ['EDITION.md','LICENSE-electron','LICENSES.chromium.html'])requireThat(await text(name),'Missing '+name)
const sbom=await json(file('SBOM.cdx.json'))
const libs=sbom.components.filter(c=>c.type==='library')
const guides=sbom.components.filter(c=>c.type==='data')
const notices=await text('Dependency-Licenses.txt')
requireThat(sbom.bomFormat==='CycloneDX'&&sbom.metadata.component.name===product&&sbom.metadata.component.version===version&&
  libs.length===artifact.packages&&libs.every(pkg=>notices.includes(pkg.name+'@'+pkg.version+' ('))&&
  ['electron','unified','remark-parse','react'].every(name=>libs.some(pkg=>pkg.name===name)),
  'Dependency notices or SBOM mismatch for '+product)
for(const name of skillFiles)await verifyCopies(await readFile(path.join(source,name)),[build(name)])
const catalog=await json(build('skills/catalog.json'))
requireThat(isDeepStrictEqual(guides,skillComponents(catalog,version))&&
  notices.includes('resources/app/build/skills/README.md')&&libs.length+guides.length===sbom.components.length,
  'Wrong guide inventory or attribution for '+product)
await verifyCopies(license,[file('LICENSE-Scabera'),file('resources/app/build/LICENSE')])
for(const name of stagedDocuments){
  const bytes=await readFile(path.join(source,name))
  requireThat(bytes.toString().trim(),'Empty document '+name)
  const copies=[file(path.basename(name))]
  if(embeddedDocuments.includes(name))copies.push(file('resources/app/build/'+path.basename(name)))
  await verifyCopies(bytes,copies)
}
const reasons=productionBlockers({...report,license,expectedSigner:process.env.SCABERA_SIGNER_THUMBPRINT,
  expectedLicense:process.env.SCABERA_LICENSE_SHA256})
if(report.signature==='Valid'&&report.signatureType!=='Authenticode')reasons.push('Expected an embedded Authenticode signature')
blockers.push(...reasons.map(r=>product+' | '+r))
console.log(product+' '+version+' | '+tree.length+' files match the ZIP | '+libs.length+' dependencies | '+guides.length+' guides | '+report.signature)
requireThat(JSON.stringify((await readdir(root)).sort())===JSON.stringify(expected.sort()),'Unrecognized top-level artifacts')
console.log('SHA256SUMS.txt digest: '+digest)
if(blockers.length){
  console.log('Private checks passed. Production blocked.\n'+blockers.join('\n'))
  if(values.production)process.exitCode=1
}else console.log('Release integrity, Windows signature and approved license hashes verified. No publication performed.')
