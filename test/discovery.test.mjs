import test from 'node:test'
import assert from 'node:assert/strict'
import {win32,posix} from 'node:path'
import {providerSearch} from '../src/providers/process.mjs'

const pe=Buffer.alloc(128)
pe.write('MZ')
pe.writeUInt32LE(80,60)
pe.write('PE',80)
const macho=Buffer.from('cffaedfe','hex'),elf=Buffer.from('7f454c46','hex')
const none={claude:null,openai:null,google:null,mistral:null}

function fixture(platform,env={},arch='x64'){
  const win=platform==='win32',paths=win?win32:posix
  const home=win?'C:\\Profiles\\Tester':'/profiles/tester'
  const cwd=win?'D:\\work':'/work'
  const folders=new Map(),files=new Map()
  function add(input,header=win?pe:platform==='darwin'?macho:elf,target=input){
    const path=paths.normalize(input)
    files.set(path,{target:paths.normalize(target),header:Buffer.from(header)})
    for(let d=paths.dirname(path);d!==paths.dirname(d);d=paths.dirname(d)){
      const parent=paths.dirname(d)
      if(!folders.has(parent))folders.set(parent,new Set())
      folders.get(parent).add(paths.basename(d))
    }
    return path
  }
  const search=providerSearch({platform,arch,home,cwd,env,dirs:p=>[...(folders.get(p)??[])],file:p=>files.get(p)})
  return {add,...search}
}

test('Windows npm resolves nested, hoisted and legacy native Codex installs without running a shim',()=>{
  const base='C:/Profiles/Tester/AppData/Roaming/npm/node_modules/@openai/'
  for(const suffix of ['codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin',
    'codex-win32-x64/vendor/x86_64-pc-windows-msvc/codex','codex/vendor/x86_64-pc-windows-msvc/bin']){
    const {agents,add}=fixture('win32')
    add('C:/Profiles/Tester/AppData/Roaming/npm/codex.cmd','@echo off')
    assert.deepEqual(agents(),none)
    const openai=add(base+suffix+'/codex.exe')
    assert.deepEqual(agents(),{...none,openai})
  }
  const root='E:/Custom Node/node_modules/@openai/'
  const {agents,add}=fixture('win32',{Path:'"E:\\Custom Node"'},'arm64')
  add(root+'codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
  assert.deepEqual(agents(),none)
  const openai=add(root+'codex-win32-arm64/vendor/aarch64-pc-windows-msvc/bin/codex.exe')
  assert.deepEqual(agents(),{...none,openai})
})

test('All four Windows CLIs can be found with a minimal GUI environment',()=>{
  const {agents,add}=fixture('win32',{LOCALAPPDATA:'E:\\Apps',NPM_CONFIG_PREFIX:'E:\\Npm'})
  const prefix='E:/Apps/Claude-Data/claude_abc/claude-code/'
  add(prefix+'2.1.9/stable/claude.exe')
  add(prefix+'2.1.99/stable/claude.exe','invalid')
  const claude=add(prefix+'2.1.10/stable/claude.exe')
  const openai=add('E:/Npm/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
  const google=add('E:/Apps/agy/bin/agy.exe')
  const mistral=add('C:/Profiles/Tester/.local/bin/vibe-acp.exe')
  assert.deepEqual(agents(),{claude,openai,google,mistral})
})

test('Windows filters project directories, relative and UNC paths, shell launchers and redirected files',()=>{
  const {agents,usable,path,add}=fixture('win32',{PATH:'.;D:\\Work\\tools;D:\\lib\\node_modules\\.bin;D:local;\\bin;\\\\host\\share;C:\\WindowsApps;C:\\Tools'})
  for(const dir of ['D:/Work/tools','D:/lib/node_modules/.bin','//host/share','C:/WindowsApps'])add(dir+'/codex.exe')
  for(const ext of ['ps1','cmd','bat'])assert.equal(usable(add('C:/Tools/codex.'+ext)),false)
  add('C:/Tools/codex.exe','MZ fake')
  add('C:/Tools/agy.exe',pe,'D:/work/temp/agy.exe')
  add('C:/Tools/claude.exe',pe,'C:/Tools/claude.cmd')
  assert.deepEqual(agents(),none)
  assert.ok(!path.split(';').some(p=>!p||p.startsWith('.')||p.startsWith('D:')||p.startsWith('\\')||p.includes('WindowsApps')))
  assert.equal(agents().openai,null)
  const openai=add('C:/Tools/codex.exe')
  assert.deepEqual(agents(),{...none,openai})
})

test('macOS GUI launch resolves Homebrew, native code and functioning Node and Python shebangs',()=>{
  const {agents,path,add}=fixture('darwin')
  const claude=add('/usr/local/bin/claude')
  const openai=add('/opt/homebrew/bin/codex','#!/usr/bin/env node\n')
  const google=add('/profiles/tester/.antigravity/bin/agy')
  const mistral=add('/profiles/tester/.local/bin/vibe-acp','#!/opt/vibe/bin/python3\n')
  add('/usr/bin/env')
  assert.deepEqual(agents(),{...none,claude,google})
  add('/opt/homebrew/bin/node')
  add('/opt/vibe/bin/python3')
  assert.ok(path.split(':').includes('/opt/homebrew/bin'))
  assert.deepEqual(agents(),{claude,openai,google,mistral})
})

test('Linux skips shell wrappers and workspace aliases and retains absolute PATH for env interpreters',()=>{
  const {agents,path,add}=fixture('linux',{PATH:'.::/work/tools:/project/bin:/opt/tools:/opt/runtime',INIT_CWD:'/project'})
  add('/work/tools/claude')
  add('/project/bin/codex')
  add('/usr/bin/claude','#!/bin/sh\n')
  add('/bin/sh')
  add('/usr/local/bin/codex',elf,'/work/cli')
  add('/usr/bin/env')
  add('/usr/local/bin/agy','#!/usr/bin/env sh\n')
  const mistral=add('/opt/tools/vibe-acp','#!/usr/bin/env python3.12\n')
  assert.deepEqual(agents(),none)
  add('/opt/runtime/python3.12')
  assert.deepEqual(agents(),{...none,mistral})
  assert.ok(path.split(':').every(dir=>dir.startsWith('/')&&!/^\/(?:work|project)\//.test(dir)))
})
