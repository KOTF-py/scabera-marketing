import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempDisposableSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {checksums,personalBuild,json,skillFiles,skillComponents,dependencyNotices,licenseBlockers,licenseReference,licenseStatus,localFile,packageRoots,productionBlockers,sourceLicense,verifyCopies} from '../scripts/release.mjs'

test('Dependency roots come from bundle inputs, including nested and scoped modules',()=>{
  assert.deepEqual(packageRoots(['src/main.mjs','node_modules/react/index.js','node_modules\\react\\main.js',
    'node_modules/@scope/fonts/latin.woff2','node_modules/a/node_modules/@scope/b/index.js']),
    ['node_modules/@scope/fonts','node_modules/a/node_modules/@scope/b','node_modules/react'])
})
test('Reject paths outside the packaging directory',()=>{
  for(const name of ['../test','a/b/..','file:stream','a\\name','/abs','a//file','ok\nbad'])assert.throws(()=>localFile('.',name))
})
test('A modified file invalidates the manifest while saving the checksum list leaves it stable',async()=>{
  const tmp=mkdtempDisposableSync(path.join(tmpdir(),'release-'))
  try{
    const file=path.join(tmp.path,'app')
    writeFileSync(file,'original')
    const records=await checksums(tmp.path)
    writeFileSync(path.join(tmp.path,'SHA256SUMS.txt'),records)
    assert.equal(await checksums(tmp.path),records)
    writeFileSync(file,'different')
    assert.notEqual(await checksums(tmp.path),records)
  }finally{tmp.remove()}
})
const reviewOnly='DRAFT FOR REVIEW ONLY. NO LICENSE GRANTED.'
const fixture=['Scabera Personal Use License','Version 1.0','',
  'Licensor: Test Fixture','Licensing contact: qa-license@scabera.com','Effective date: 2026-01-01','',...Array.from({length:8},(_,i)=>`${i+1}. Sample section\n\nSample text for automated tests.`)].join('\n')
function approved(text){
  const license=Buffer.from(text)
  return {signature:'Valid',signer:'A',expectedSigner:'a',license,expectedLicense:createHash('sha256').update(license).digest('hex')}
}
test('Release requires trusted Authenticode status, a matching signer and a separately approved license',()=>{
  const ok=approved(fixture)
  assert.deepEqual(productionBlockers(ok),[])
  for(const bad of [{signature:'NotSigned'},{signature:'UnknownError'},{signer:'C'},{expectedSigner:''},{license:null},{expectedLicense:'d'}])
    assert.ok(productionBlockers({...ok,...bad}).length)
})
test('Missing issuer details can never be reported as a final license',()=>{
  const status=text=>licenseStatus(Buffer.from(text))
  assert.equal(status(fixture),'final')
  assert.equal(status(fixture.replace('\n\n','\n'+reviewOnly+'\n')),'draft')
  for(const sample of [fixture.replace('Test Fixture','[FULL LEGAL NAME OF THE RIGHTS HOLDER]'),
    fixture.replace('2026-01-01','2026-02-30'),fixture+'\n licensor: duplicate',
    fixture.replace('qa-license@scabera.com','https://user@scabera.com'),
    fixture.replace('qa-license@scabera.com','local@scabera.local'),
    fixture.replace('qa-license@scabera.com','licensing@example.test'),fixture.split('Sample text')[0],fixture.split('8. Sample')[0],
    fixture.replace('3. Sample','4. Sample'),fixture.slice(0,fixture.lastIndexOf('Sample text'))]){
    assert.equal(status(sample),'incomplete')
    const {license,expectedLicense}=approved(sample)
    assert.ok(licenseBlockers(license,expectedLicense).length)
  }
})
test('A matching hash never authorizes draft, ambiguous or incomplete terms',()=>{
  for(const sample of [
    fixture.replace('\n\n','\n'+reviewOnly+'\n'),fixture+'\n'+reviewOnly,fixture+'\nDRAFT',
    fixture.replace('Test Fixture','[FULL LEGAL NAME OF THE RIGHTS HOLDER]'),
    fixture.replace('qa-license@scabera.com','[LICENSING EMAIL OR URL]'),fixture.replace('2026-01-01','[YYYY-MM-DD]'),
    fixture.replace('2026-01-01','2026-02-31'),fixture+'\nLicensor: Another',fixture+'\n[PLACEHOLDER]',
    ...['Licensor','Licensing contact','Effective date'].map(label=>fixture.split('\n').filter(l=>!l.startsWith(label+':')).join('\n'))
  ])assert.ok(productionBlockers(approved(sample)).length)
  for(const sample of ['',fixture+fixture,fixture.replace('Version 1.0','Unknown'),fixture.replace('\n\n','\nStatus unknown\n')])
    assert.throws(()=>licenseStatus(Buffer.from(sample)))
})
test('The source requires a single license, matching metadata and byte-identical copies',async()=>{
  const tmp=mkdtempDisposableSync(path.join(tmpdir(),'terms-'))
  try{
    const file=name=>path.join(tmp.path,name)
    const bytes=Buffer.from(fixture.replaceAll('\n','\r\n'))
    const pkg={license:licenseReference}
    writeFileSync(file('package.json'),JSON.stringify(pkg))
    writeFileSync(file('package-lock.json'),JSON.stringify({packages:{'':pkg}}))
    await assert.rejects(sourceLicense(tmp.path),/exactly one/)
    for(const bad of [fixture.replace('\n\n','\n'+reviewOnly+'\n'),fixture.replace('Test Fixture','[name]')]){
      writeFileSync(file('LICENSE'),bad)
      await assert.rejects(sourceLicense(tmp.path),/Unfinished Personal license/)
    }
    writeFileSync(file('LICENSE'),bytes)
    assert.deepEqual(await sourceLicense(tmp.path),bytes)
    writeFileSync(file('embedded'),bytes)
    await verifyCopies(bytes,[file('LICENSE'),file('embedded')])
    writeFileSync(file('embedded'),fixture)
    await assert.rejects(verifyCopies(bytes,[file('LICENSE'),file('embedded')]),/bytes differ/)
    writeFileSync(file('package.json'),'{}')
    await assert.rejects(sourceLicense(tmp.path),/metadata/)
    writeFileSync(file('package.json'),JSON.stringify(pkg))
    writeFileSync(file('LICENSE.md'),bytes)
    await assert.rejects(sourceLicense(tmp.path),/exactly one/)
  }finally{tmp.remove()}
})
test('The project license grants personal use and includes the complete issued terms',async()=>{
  const text=(await sourceLicense(process.cwd())).toString().replaceAll('\r\n','\n')
  assert.match(text,/personal, noncommercial use/)
  assert.match(text,/separate written license/)
  assert.ok(text.trim().endsWith('The Licensor reserves all rights in the Software that this license does not expressly grant.'))
})
test('Transitive packages have matching license notices and SBOM entries',async()=>{
  const {notices,sbom}=await dependencyNotices(['node_modules/unified','node_modules/remark-parse'],'Example','1.0.0')
  const libs=sbom.components.filter(c=>c.type==='library')
  assert.deepEqual(libs.map(c=>c.name),['unified','remark-parse'])
  const catalog=await json('skills/catalog.json')
  const guides=sbom.components.filter(c=>c.type==='data')
  assert.equal(guides.length,catalog.length)
  for(const [index,g] of catalog.entries()){
    const item=guides[index]
    assert.equal(item['bom-ref'],'guide:'+g.id)
    assert.equal(item.name,g.title)
    assert.equal(item.author,g.author)
    assert.equal(item.version,'1.0.0')
    assert.deepEqual(item.licenses,[{license:{id:g.license}}])
    assert.deepEqual(item.externalReferences,[{type:'vcs',url:g.source}])
  }
  assert.equal(sbom.components.length,libs.length+catalog.length)
  assert.match(notices,/skills\/README.md/)
  for(const pkg of libs)assert.ok(notices.includes(pkg.name+'@'+pkg.version+' (MIT)'))
  assert.match(notices,/Permission is hereby granted/i)
})

test('Reject empty, duplicate or uncredited guides before staging',async()=>{
  const [sample]=await json('skills/catalog.json')
  assert.throws(()=>skillComponents([],'1.0.0'),/unique guides/)
  assert.throws(()=>skillComponents([sample,sample],'1.0.0'),/unique guides/)
  for(const field of ['id','title','author','license','source'])
    assert.throws(()=>skillComponents([{...sample,[field]:' '}],'1.0.0'),/attribution/)
})
test('Every skill attribution is part of the build inventory',async()=>{
  const {readdir}=await import('node:fs/promises')
  const licenses=(await readdir('skills/licenses')).map(f=>'skills/licenses/'+f)
  assert.deepEqual([...skillFiles].sort(),['skills/README.md','skills/catalog.json',...licenses].sort())
})

test('Only this product and its exact desktop inventory may enter a staging build',async()=>{
  const pkg=await json('package.json')
  const fonts=['latin','latin-ext','devanagari','extra'].flatMap(s=>[400,500,600,700].map(w=>
    'poppins-'+s+'-'+w+'-normal-ABC123.woff2'))
  const files=['LICENSE','SOURCE-SCOPE.md','THIRD_PARTY_NOTICES.md','main.cjs','local-host.cjs','preload.cjs',
    'marketing.css','marketing.js','marketing.png','marketing.html',...fonts,...skillFiles]
  const build={files,packages:[]}
  const receipt={personal:true,editions:{Marketing:build}}
  assert.equal(personalBuild(receipt,pkg),build)
  assert.throws(()=>personalBuild(receipt,{...pkg,name:'scabera-other'}),/Expected only/)
  for(const bad of [{personal:false},{editions:{Other:build}},{editions:{...receipt.editions,Other:build}}])
    assert.throws(()=>personalBuild({...receipt,...bad},pkg),/Expected only/)
  for(const bad of [files.slice(1),files.slice(0,-1),[...files,files[0]],[...files,'other.html'],[...files,'private/data.json']])
    assert.throws(()=>personalBuild({...receipt,editions:{Marketing:{...build,files:bad}}},pkg),/build file/)
})
