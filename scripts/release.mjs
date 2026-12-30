import {createHash} from 'node:crypto'
import {isUtf8} from 'node:buffer'
import {createReadStream} from 'node:fs'
import {readFile,readdir,lstat,writeFile} from 'node:fs/promises'
import path from 'node:path'

export const edition='Marketing'
export const renderer='marketing',icon='marketing.png',page='marketing.html'
// Native Windows and macOS packaging both use this 256 px export of the Scabera hat.
export function brandIcon(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!=='a4a2ac03acc13ccac817dba91e1d85cb061b188735038b5cf8b09501310c924e')
    throw Error('Expected the reviewed Scabera hat icon')
  return bytes
}
export const skillFiles=['skills/catalog.json','skills/README.md',
  'skills/licenses/anthropics-Apache-2.0.txt',
  'skills/licenses/coreyhaines31-MIT.txt',
  'skills/licenses/Infinite-Labs-AI-MIT.txt',
  'skills/licenses/JimLiu-MIT.txt',
  'skills/licenses/resend-MIT.txt']
export const licenseReference='SEE LICENSE IN LICENSE'
export const embeddedDocuments=['docs/SOURCE-SCOPE.md','THIRD_PARTY_NOTICES.md']
export const stagedDocuments=['docs/EDITION.md',...embeddedDocuments]
export const json=async name=>JSON.parse(await readFile(name,'utf8'))
export const writeJSON=(name,data)=>writeFile(name,JSON.stringify(data,null,2)+'\n')

// Read the actual license bytes. Never trim or re-encode them before hashing.
function inspectLicense(bytes){
  if(!Buffer.isBuffer(bytes)||!isUtf8(bytes)||bytes.includes(0))throw Error('Missing or invalid UTF-8 LICENSE')
  const text=bytes.toString()
  const lines=text.split(/\r?\n/)
  const [title,version,status]=lines
  if(title!=='Scabera Personal Use License'||version!=='Version 1.0'||!lines.slice(3).join('\n').trim()||
    text.replaceAll('\r\n','\n').split(title+'\nVersion ').length!==2)throw Error('Missing or ambiguous Personal license')
  if(status!==''&&status!=='FINAL.'&&status!=='DRAFT FOR REVIEW ONLY. NO LICENSE GRANTED.')throw Error('Unrecognized Personal license status')
  const reasons=[]
  const draft=/\bdraft\b|\bfor\s+review\s+only\b|\bno\s+licen[cs]e\s+granted\b/i.test(text)
  if(draft)reasons.push('Scabera license is a draft. No license granted.')
  if(/[\[\]{}]|\b(?:TBD|TBA|TODO|FIXME|PLACEHOLDER|YYYY-MM-DD)\b|FULL LEGAL NAME OF THE RIGHTS HOLDER|LICENSING EMAIL OR URL/i.test(text))
    reasons.push('Personal license contains unresolved placeholders')
  const field=label=>{
    const entries=lines.filter(line=>new RegExp('^\\s*'+label+'\\s*:','i').test(line))
    return entries.length===1&&entries[0].startsWith(label+':')?entries[0].slice(label.length+1).trim():''
  }
  if(!/\p{L}/u.test(field('Licensor')))reasons.push('Missing or ambiguous licensor')
  const contact=field('Licensing contact')
  const email=/^[^\s@/:]+@([^\s@/:]+\.[^\s@/:]+)$/.exec(contact)
  const url=/^https?:\/\/\S+$/i.test(contact)&&URL.canParse(contact)?new URL(contact):null
  const domain=email?.[1]||(url&&!url.username&&!url.password?url.hostname:'')
  if(!domain.includes('.')||/(?:^|\.)(?:invalid|localhost|test|local|example|example\.(?:com|org|net))\.?$/i.test(domain))
    reasons.push('Missing or invalid licensing email or URL')
  const date=field('Effective date')
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
    reasons.push('Missing or invalid effective date')
  const sections=text.replaceAll('\r\n','\n').split(/^(?=\d+\. )/m).slice(1)
  if(sections.length!==8||sections.some((section,i)=>!section.startsWith((i+1)+'. ')||!section.split('\n').slice(1).join('').trim()))
    reasons.push('Expected all eight numbered sections of the Personal license, each with terms')
  return {status:draft?'draft':reasons.length?'incomplete':'final',reasons}
}
export function licenseStatus(bytes){
  return inspectLicense(bytes).status
}
export function licenseBlockers(license,expectedLicense){
  if(!license)return ['Final approved Scabera license is absent']
  const {reasons}=inspectLicense(license)
  if(expectedLicense?.toLowerCase()!==createHash('sha256').update(license).digest('hex'))
    reasons.push('Approved license SHA-256 is missing or differs from LICENSE')
  return reasons
}
export async function sourceLicense(root){
  const names=(await readdir(root)).filter(name=>/^(?:licen[cs]e|copying)(?:[._ -]|$)/i.test(name))
  const file=path.join(root,'LICENSE')
  if(names.length!==1||names[0]!=='LICENSE'||!(await lstat(file)).isFile())
    throw Error('Expected exactly one regular LICENSE file in the project root')
  const pkg=await json(path.join(root,'package.json'))
  const lock=await json(path.join(root,'package-lock.json'))
  if(pkg.license!==licenseReference||lock.packages['']?.license!==licenseReference)
    throw Error('Personal license metadata differs between package and lock')
  const bytes=await readFile(file)
  const {status,reasons}=inspectLicense(bytes)
  if(status!=='final')throw Error('Unfinished Personal license. '+reasons.join(' | '))
  return bytes
}
export async function verifyCopies(expected,files){
  for(const file of files){
    if(!(await lstat(file)).isFile()||!expected.equals(await readFile(file)))throw Error('Document bytes differ for '+file)
  }
}
export async function hash(file){
  const digest=createHash('sha256')
  for await(const chunk of createReadStream(file))digest.update(chunk)
  return digest.digest('hex')
}
export function localFile(base,name){
  if(typeof name!=='string'||/[:\\\r\n\0]/.test(name)||name.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Invalid release filename')
  return path.join(base,name)
}
export async function filesIn(root,prefix=''){
  const files=[]
  for(const entry of await readdir(root,{withFileTypes:true})){
    const name=prefix+entry.name
    if(entry.isDirectory())files.push(...await filesIn(path.join(root,entry.name),name+'/'))
    else if(entry.isFile())files.push(name)
    else throw Error('Only regular files and directories allowed in a release: '+name)
  }
  return files.sort()
}
export function packageRoots(inputs){
  const roots=new Set()
  for(const input of inputs){
    const file=input.replaceAll('\\','/')
    if(!file.startsWith('node_modules/'))continue
    const match=file.match(/^(?:.+\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)
    if(!match)throw Error('Cannot identify bundled package: '+input)
    localFile('.',match[0])
    roots.add(match[0])
  }
  return [...roots].sort()
}
export function skillComponents(catalog,version){
  if(!Array.isArray(catalog)||!catalog.length||new Set(catalog.map(s=>s.id)).size!==catalog.length)
    throw Error('Expected a non-empty catalog of unique guides')
  return catalog.map(s=>{
    if(![s.id,s.title,s.author,s.license,s.source].every(value=>typeof value==='string'&&value.trim()))
      throw Error('Incomplete guide attribution')
    return {type:'data',name:s.title,'bom-ref':'guide:'+s.id,author:s.author,version,
      licenses:[{license:{id:s.license}}],externalReferences:[{type:'vcs',url:s.source}]}
  })
}
export async function dependencyNotices(packages,productName,version){
  const lock=await json('package-lock.json')
  const seen=new Set(),sections=[],components=[]
  for(const dir of packages){
    const {name,version:pkgVersion,license}=await json(localFile(dir,'package.json'))
    if(!license||!name||!pkgVersion||lock.packages[dir]?.version!==pkgVersion)
      throw Error('Check locked dependency '+dir+' before packaging')
    const purl='pkg:npm/'+name.replace(/^@/,'%40')+'@'+pkgVersion
    if(seen.has(purl))continue
    seen.add(purl)
    const files=(await readdir(dir)).filter(f=>/^(?:license|licence|notice|copying)(?:[.-]|$)/i.test(f)).sort()
    if(!files.some(f=>/^(?:license|licence|copying)/i.test(f)))throw Error('Missing license for '+name)
    sections.push(name+'@'+pkgVersion+' ('+license+')')
    for(const f of files){
      const text=await readFile(path.join(dir,f),'utf8')
      if(!text.trim())throw Error('Empty notice for '+name)
      sections.push(text)
    }
    components.push({type:'library',name,version:pkgVersion,purl,'bom-ref':purl,licenses:[{expression:license}]})
  }
  sections.push('Adapted guides. See resources/app/build/skills/README.md and the supplied licenses.')
  components.push(...skillComponents(await json('skills/catalog.json'),version))
  return {
    notices:'Software licenses for '+productName+' '+version+'\nSee LICENSES.chromium.html for Chromium notices.\n\n'+sections.join('\n\n'),
    sbom:{bomFormat:'CycloneDX',specVersion:'1.6',version:1,
      metadata:{component:{type:'application',name:productName,version}},components}
  }
}

// The compiler records its outputs. Reject missing assets and all unrelated files
// before either packager copies anything into the application.
export function checkInventory(files){
  const required=new Set(['main.cjs','local-host.cjs','preload.cjs','LICENSE',...embeddedDocuments.map(doc=>path.basename(doc)),
    renderer+'.css',renderer+'.js',page,icon,...skillFiles])
  const fonts=new Set(['latin','latin-ext','devanagari','extra'].flatMap(subset=>[400,500,600,700].map(weight=>
    'poppins-'+subset+'-'+weight+'-normal')))
  for(const name of files){
    if(required.delete(name))continue
    const font=/^(poppins-[a-z-]+-\d+-normal)-[A-Z0-9]+\.woff2$/.exec(name)
    if(!font||!fonts.delete(font[1]))throw Error('Unexpected or duplicate build file: '+name)
  }
  if(required.size||fonts.size)throw Error('Missing build files: '+[...required,...fonts].join(', '))
}
export function personalBuild(receipt,pkg){
  if(pkg.name!=='scabera-'+edition.toLowerCase()||pkg.productName!=='Scabera '+edition||pkg.main!=='build/main.cjs'||
    receipt.personal!==true||Object.keys(receipt.editions).length!==1||!Object.hasOwn(receipt.editions,edition))
    throw Error('Expected only the Scabera '+edition+' Personal build.')
  const build=receipt.editions[edition]
  checkInventory(build.files)
  return build
}

export async function checksums(dir){
  const records=[]
  for(const name of await filesIn(dir)){
    if(name==='SHA256SUMS.txt')continue
    const file=localFile(dir,name)
    if(!(await lstat(file)).isFile())throw Error('Not a regular file: '+name)
    records.push(await hash(file)+'  '+name)
  }
  return records.join('\n')+'\n'
}
export function productionBlockers({signature,signer,license,expectedSigner,expectedLicense}){
  const reasons=[]
  if(signature!=='Valid')reasons.push('Authenticode signature is '+signature)
  if(!expectedSigner||signer?.toUpperCase()!==expectedSigner.toUpperCase())reasons.push('Approved signer is absent or does not match')
  return reasons.concat(licenseBlockers(license,expectedLicense))
}
