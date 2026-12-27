import test from 'node:test'
import assert from 'node:assert/strict'
import {ResourceSaver} from '../dist/resource-saver.js'
import {UserFiles} from '../dist/files.js'

const path='user://save.tres'
function create(){
  const files=new UserFiles()
  let allocations=0
  const script={
    resource_path:'res://progress.gd',get_global_name(){return 'Progress'},
    new(){
      allocations++
      return {get_script:()=>script,resource_path:'',resource_name:'',points:0,info:new Map(),local:56}
    }
  }
  const slots=[[path,script.resource_path,[['points','int'],['info','Dictionary']]]]
  const saver=new ResourceSaver(files,slots,key=>{
    assert.equal(key,script.resource_path)
    return script
  })
  const write=text=>{
    const file=files.open(path,2)
    file.store_string(text)
    file.close()
  }
  const text=()=>{const file=files.open(path,1),v=file.get_as_text();file.close();return v}
  return {saver,script,write,text,allocations:()=>allocations}
}

test('typed save slot recreates stored state, local defaults and cache identity',()=>{
  const {saver,script,text}=create()
  assert.equal(saver.load(path),null)
  const initial=script.new()
  initial.resource_name='Save game'
  initial.local=57
  initial.points=21
  initial.info.set('multi','one\ntwo')
  assert.equal(saver.save(initial,path),0)
  assert.equal(saver.has_cached(path),false)
  assert.ok(!text().includes('local ='))
  const a=saver.load(path),b=saver.load(path,'Resource',0)
  assert.notEqual(a,initial)
  assert.equal(saver.load(path),a)
  assert.equal(a.resource_name,'Save game')
  assert.equal(a.local,56)
  assert.equal(a.points,21)
  assert.equal(a.info.get('multi'),'one\ntwo')
  assert.equal(a.resource_path,path)
  assert.equal(b.resource_path,path)
  assert.notEqual(a,b)
  assert.equal(saver.get_cached_ref(path),a)
})

test('invalid saves are rejected before overwriting committed data',()=>{
  const {saver,script,text}=create()
  const item=script.new()
  assert.equal(saver.save(item,path),0)
  const original=text()
  item.info.set('object',script)
  assert.notEqual(saver.save(item,path),0)
  assert.notEqual(saver.save(item,'user://elsewhere.tres'),0)
  assert.notEqual(saver.save(item,path,32),0)
  assert.equal(text(),original)
})

test('a save file cannot select a script, setter or additional resource',()=>{
  const {saver,script,text,write,allocations}=create()
  assert.equal(saver.save(script.new(),path),0)
  const original=text(),count=allocations()
  for(const bad of [original.replace('progress.gd','other.gd'),original.replace('points = 0','points = true'),
                    original.replace('id="1_save"','id="different"'),original+'__proto__ = 3\n',
                    original+'points = 56\n',original+'local = 2\n', original+'script = ExtResource("other")\n',
                    original+'[resource]\npoints = 42\n']){
    write(bad)
    assert.equal(saver.load(path),null)
    assert.equal(allocations(),count)
    assert.equal(saver.has_cached(path),false)
  }
})
