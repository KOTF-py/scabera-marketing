import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

// No output directory, real signer or approved digest. These are CLI refusal
// checks and must never reach staging, the certificate store or signing.
const script=fileURLToPath(new URL('../scripts/package.mjs',import.meta.url))
function refuse(args,thumbprint,expected){
  const env={...process.env,SCABERA_SIGNER_THUMBPRINT:thumbprint,SCABERA_LICENSE_SHA256:''}
  const result=spawnSync(process.execPath,[script,...args],{env,encoding:'utf8',windowsHide:true,timeout:15000})
  assert.equal(result.status,1,result.stderr)
  assert.match(result.stderr,expected)
}

test('Signing requires explicit Windows Personal staging and an approved certificate and license',()=>{
  refuse(['--sign'],'',/Signing is limited to Windows Personal staging/)
  refuse(['--stage','--sign','--resources-only'],'',/requires a full independent build/)
  for(const bad of ['', 'a'.repeat(39), 'z'.repeat(40), '*'])refuse(['--stage','--sign'],bad,/Set SCABERA_SIGNER_THUMBPRINT/)
  refuse(['--stage','--sign'],'A'.repeat(40),/Signing blocked/)
})

test('Private packages reject a missing staging flag and any other product before building',()=>{
  refuse([],'',/Use --stage with --out/)
  const mac=fileURLToPath(new URL('../scripts/package-mac.mjs',import.meta.url))
  const run=args=>spawnSync(process.execPath,[mac,...args],{encoding:'utf8',windowsHide:true,timeout:15000})
  for(const args of [[],['--edition','Other']]){
    const result=run(args)
    assert.equal(result.status,1,result.stderr)
    assert.match(result.stderr,args.length?/packages only Scabera Marketing/:/Use --out/)
  }
})
