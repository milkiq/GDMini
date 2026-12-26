import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {FileAccess,ResourceLoader,ResourceScope} from '@gdmini/engine2d'

test('FileAccess counts UTF-8 bytes, strips one BOM and only skips CR on request',()=>{
  for(const raw of ['','中文\r\n','a\rb\n\r\r\n','\uFEFF','\uFEFF\uFEFF😀\r\n','😀𝐀🌸\n']){
    const text=raw.replace(/^\uFEFF/,'')
    const files={'res://one.txt':raw}
    const file=FileAccess.open('res://one.txt',FileAccess.READ,files)
    assert.equal(file.get_length(),Buffer.byteLength(raw))
    assert.equal(file.get_as_text(true),text.replace(/\r/g,''))
    assert.equal(file.get_as_text(),text)
    assert.equal(file.get_as_text(false),text)
    file.close()
    file.close()
    assert.equal(file.get_length(),0)
    assert.equal(file.get_as_text(),'')
    assert.equal(file.get_as_text(true),'')
    assert.equal(FileAccess.get_file_as_string('res://one.txt',files),text)
  }
})

test('FileAccess distinguishes missing literals from undeclared dynamic reads',()=>{
  const files={
    'res://one.txt':{text:'中文\r\n',bytes:8},
    'res://declared.txt':{text:'😀\r\n',bytes:9,declared:true},
    'res://empty.txt':{text:'',bytes:0,declared:true}
  }
  const scope=new ResourceScope(new ResourceLoader(),{resources:[],includeLinked:false})
  const file=FileAccess.open('res://declared.txt',FileAccess.READ,files,true)
  assert.equal(file.get_length(),9)
  assert.equal(file.get_as_text(true),'😀\n')
  assert.equal(file.get_as_text(),'😀\r\n')
  assert.equal(FileAccess.file_exists('res://empty.txt',scope,files),true)
  assert.ok(FileAccess.open('res://empty.txt',FileAccess.READ,files,true))
  assert.equal(FileAccess.file_exists('res://missing.txt',scope,files),false)
  for(const path of ['res://missing.txt','__proto__','constructor',null]){
    assert.equal(FileAccess.open(path,1,files),null)
    assert.equal(FileAccess.get_file_as_string(path,files),'')
  }
  for(const path of ['res://one.txt','res://missing.txt','res://../bad.txt','__proto__',null]){
    assert.throws(()=>FileAccess.open(path,1,files,true),/outside declared dataFiles/)
    assert.throws(()=>FileAccess.get_file_as_string(path,files,true),/outside declared dataFiles/)
  }
  assert.throws(()=>FileAccess.open('res://one.txt',2,files),/FileAccess.READ/)
})

test('FileAccess links only eligible text inputs and rejects unsafe modes',()=>{
  execFileSync('python',['-X','utf8','tests/p6_file_access.py'],{cwd:new URL('../',import.meta.url)})
})
