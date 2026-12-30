import {build} from 'esbuild'
import {mkdir,copyFile,writeFile,readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {edition,renderer,page,icon,brandIcon,embeddedDocuments,packageRoots,skillFiles,sourceLicense,verifyCopies,personalBuild} from './release.mjs'

export async function buildDesktop(dir){
  const pkg=JSON.parse(await readFile('package.json','utf8'))
  if(pkg.scaberaPersonalOnly!==true)throw Error('Expected the Personal source package.')
  const at=name=>path.resolve(dir,name)
  await mkdir(dir,{recursive:true})
  const license=await sourceLicense(process.cwd())
  await writeFile(at('LICENSE'),license)
  await verifyCopies(license,[at('LICENSE')])
  const documents=['LICENSE']
  for(const name of embeddedDocuments){
    const bytes=await readFile(name)
    if(!bytes.toString().trim())throw Error('Missing document contents: '+name)
    const file=path.basename(name)
    await writeFile(at(file),bytes)
    await verifyCopies(bytes,[at(file)])
    documents.push(file)
  }
  await writeFile(at(icon),brandIcon(await readFile('ui/brand.png')))
  await copyFile('src/preload.cjs',at('preload.cjs'))
  await copyFile('ui/index.html',at(page))
  await mkdir(at('skills/licenses'),{recursive:true})
  for(const name of skillFiles)await copyFile(name,at(name))
  const options={bundle:true,metafile:true}
  const reports=[]
  for(const entry of ['main','local-host']){
    const result=await build({...options,platform:'node',external:['electron'],format:'cjs',target:'node24',
      entryPoints:['src/'+entry+'.mjs'],outfile:at(entry+'.cjs')})
    const files=Object.keys(result.metafile.inputs)
    const local=['src/providers/local.mjs','src/providers/unsloth.mjs']
    const agents=['src/integrations.mjs',...['acp','claude','codex','process','rpc'].map(name=>'src/providers/'+name+'.mjs')]
    const allowed=entry==='main'?[...local,...agents]:local
    if(files.some(f=>(f.startsWith('src/integrations')||f.startsWith('src/providers/'))&&!allowed.includes(f))||
      (entry==='main'&&!allowed.every(f=>files.includes(f))))
      throw Error('Unexpected provider in Personal build')
    reports.push(result.metafile)
  }
  const ui=await build({...options,platform:'browser',format:'iife',target:'chrome138',minify:true,
    loader:{'.woff2':'file'},entryPoints:['ui/'+renderer+'.tsx'],outfile:at(renderer+'.js')})
  reports.push(ui.metafile)
  const outputs=reports.flatMap(m=>Object.entries(m.outputs))
  const files=outputs.map(([file])=>path.relative(dir,file).replaceAll('\\','/'))
  const inputs=outputs.flatMap(([,o])=>Object.entries(o.inputs).filter(([,i])=>i.bytesInOutput>0).map(([file])=>file))
  const packages=packageRoots([...inputs,'node_modules/electron/dist/electron.exe'])
  const bundle={files:[...files,'preload.cjs',...documents,page,icon,...skillFiles].sort(),packages}
  const receipt={personal:true,editions:{[edition]:bundle}}
  personalBuild(receipt,pkg)
  await writeFile(at('desktop-build.json'),JSON.stringify(receipt,null,2))
  return receipt
}
if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.chdir(path.resolve(import.meta.dirname,'..'))
  await buildDesktop('build')
}
