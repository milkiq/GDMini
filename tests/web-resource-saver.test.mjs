import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {ResourceSaver} from '../dist/resource-saver.js'
import {UserFiles} from '../dist/files.js'
import {dataValue} from '../dist/variant-text.js'
import {packedType} from '../dist/value.js'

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

function family(storage){
  const files=new UserFiles(storage)
  let allocations=0
  function script(name,defaults){
    const result={
      resource_path:'res://'+name+'.gd',get_global_name:()=>name,
      new(){allocations++;return {get_script:()=>result,resource_path:'',resource_name:'',...defaults()}}
    }
    return result
  }
  const root=script('Slot',()=>({left:null,right:null,items:[],counts:[],bag:new Map()}))
  const child=script('Child',()=>({score:1,next:null}))
  const link='script:'+child.resource_path
  const fields=[['left',link],['right',link],['items','Array['+link+']'],['counts','Array[int]'],['bag','Dictionary']]
  const slots=['user://slot_?.tres','user://slot_?.res','user://profiles/*/hero.tres'].map(path=>
    [path,root.resource_path,fields,[[child.resource_path,[['score','int'],['next',link]]]]])
  const scripts=new Map([root,child].map(s=>[s.resource_path,s]))
  const saver=new ResourceSaver(files,slots,key=>{assert.ok(scripts.has(key));return scripts.get(key)})
  const value=root.new()
  value.left=value.right=child.new()
  value.left.next=child.new()
  value.left.next.score=93
  value.items.push(value.left,null,value.left.next)
  value.counts=[1,2]
  const write=(path,raw)=>{
    const file=files.open(path,2)
    if(typeof raw==='string')file.store_string(raw)
    else file.store_buffer(raw)
    file.close()
  }
  return {files,saver,value,child,write,allocations:()=>allocations}
}

test('a dynamic slot stays inside its path components and declared format',()=>{
  const {files,saver,value}=family()
  for(const key of ['user://slot_01.tres','user://slot_2.res','user://profiles/玩家/hero.tres'])
    assert.ok(saver.handles(key))
  for(const key of ['user://slot_a.tres','user://slot_1.res.bak','user://slot_1.tres::Resource_1',
                    'res://slot_1.res','user://profiles/../hero.tres','user://profiles/a/b/hero.tres',
                    'user://profiles/a\\b/hero.tres','user://profiles/'+('x'.repeat(97))+'/hero.tres',
                    'user://profiles/.hidden/hero.tres','user://slot_01.tres\0']){
    assert.equal(saver.handles(key),false)
    assert.equal(saver.exists(key),false)
    assert.equal(saver.load(key),null)
    assert.notEqual(saver.save(value,key),0)
  }
  const nested='user://profiles/玩家/hero.tres'
  assert.notEqual(saver.save(value,nested),0)
  assert.equal(files.makeDirectory('user://profiles/玩家',true),0)
  assert.equal(saver.save(value,nested),0)
  assert.equal(saver.load(nested).left.next.score,93)
})

for(const ext of ['tres','res']){
  const key='user://slot_1.'+ext
  test(ext+' preserves shared objects per slot and only commits validated graphs',()=>{
    const {files,saver,value,child}=family()
    assert.equal(saver.save(value,key),0)
    const bytes=files.get_file_as_bytes(key)
    const a=saver.load(key),b=saver.load(key,'',3)
    assert.equal(a.left,a.right)
    assert.equal(a.left,a.items[0])
    assert.equal(a.items[1],null)
    assert.equal(a.left.next,a.items[2])
    assert.equal(a.left.next.score,93)
    assert.equal(a.left.next.next,null)
    assert.notEqual(a.left,b.left)
    assert.equal(a.left.get_script(),child)
    assert.equal(saver.get_cached_ref(key),a)
    assert.equal(saver.load(key,'Node'),null)
    assert.equal(saver.load(key,'',2),null)
    for(const wrong of [value,{},child.new()]){
      if(wrong.get_script?.()===child)wrong.resource_path='res://other.tres'
      value.right=wrong
      assert.notEqual(saver.save(value,key),0)
    }
    value.right=value.left
    value.left.next.next=value.left
    assert.notEqual(saver.save(value,key),0)
    value.left.next.next=null
    value.counts.push('wrong')
    assert.notEqual(saver.save(value,key),0)
    value.counts.pop()
    value.bag.set('bad',value.left)
    assert.notEqual(saver.save(value,key),0)
    value.bag.clear()
    value.items=Array.from({length:1024},()=>child.new())
    assert.notEqual(saver.save(value,key),0)
    assert.deepEqual(files.get_file_as_bytes(key),bytes)
  })
}

test('unknown, duplicate, orphaned, cyclic and mistyped subresources fail before construction',()=>{
  const {files,saver,value,write,allocations}=family(),key='user://slot_1.tres'
  assert.equal(saver.save(value,key),0)
  const original=files.get_file_as_string(key),count=allocations()
  const bad=[
    original.replace('script_class="Slot"','script_class="Child"'),
    original.replace('Child.gd','Other.gd'),
    original.replace('id="Resource_2"','id="Resource_1"'),
    original.replace('next = null','next = SubResource("Resource_2")'),
    original.replace('score = 93','score = "93"'),
    original.replace('score = 93','__proto__ = {}'),
    original.replace('script = ExtResource("2_save")','script = ExtResource("1_save")'),
    original.replace('Array[ExtResource("1_save")]','Array[ExtResource("2_save")]'),
    original.replace('counts = Array[int]','counts = Array[float]'),
    original.replace('bag = {}','bag = {"hidden": SubResource("Resource_1")}'),
    original.replace('[resource]','[sub_resource type="Resource" id="orphan"]\nscript = ExtResource("1_save")\n[resource]'),
    original+'\n[resource]\n',original+'\0hidden'
  ]
  for(const text of bad){
    assert.notEqual(text,original)
    write(key,text)
    assert.equal(saver.load(key),null,text)
    assert.deepEqual(saver.get_dependencies(key),[])
    assert.equal(allocations(),count)
    assert.equal(saver.has_cached(key),false)
  }
})

test('corrupt RSRC tables, types, references and truncated records never construct project objects',()=>{
  const {files,saver,value,write,allocations}=family(),key='user://slot_1.res'
  assert.equal(saver.save(value,key),0)
  const original=Buffer.from(files.get_file_as_bytes(key)),count=allocations()
  assert.equal(original.toString('ascii',0,4),'RSRC')
  const corrupt=(offset,n)=>{
    assert.ok(offset>=0)
    const data=Buffer.from(original)
    data.writeUInt32LE(n,offset)
    return data
  }
  const internal=original.indexOf(Buffer.from([24,0,0,0,2,0,0,0,0,0,0,0]))
  assert.ok(internal>=0)
  const offset=original.indexOf('local://Resource_1')+'local://Resource_1'.length+1
  const bad=[corrupt(4,1),corrupt(20,999),corrupt(24,0xffffffff),corrupt(offset,0),
    corrupt(internal+4,3),corrupt(internal+8,1),corrupt(original.indexOf('Child.gd'),0x41414141),
    Buffer.concat([original,Buffer.of(0)])]
  for(let i=0;i<original.length;i+=11)bad.push(original.subarray(0,i))
  for(const raw of bad){
    write(key,raw)
    assert.equal(saver.load(key),null)
    assert.equal(allocations(),count)
  }
})

test('oversized input and expanded aliases are rejected before writing or constructing',()=>{
  const {files,saver,value,allocations}=family(),key='user://slot_1.tres'
  assert.equal(saver.save(value,key),0)
  const saved=files.get_file_as_string(key),before=allocations()
  const repeated='x'.repeat(1024)
  value.bag.set('huge',Array(8193).fill(repeated))
  assert.notEqual(saver.save(value,key),0)
  assert.equal(files.get_file_as_string(key),saved)
  assert.equal(saver.load(key).left.next.score,93)
  assert.equal(allocations(),before+3)
  const tooLarge='x'.repeat(8*1024*1024+1)
  const blocked=family({getItem:()=>tooLarge,setItem:()=>assert.fail('unexpected write')})
  const initial=blocked.allocations()
  assert.equal(blocked.saver.load(key),null)
  assert.equal(blocked.allocations(),initial)
})

test('single-format exports omit the unused Resource codec',async()=>{
  for(const ext of ['tres','res']){
    const plan={features:[{id:'resource_saver'}],saveSlots:[['user://slot.'+ext]],actions:{}}
    const result=await build({entryPoints:['dist/resource-saver.js'],bundle:true,minify:true,format:'esm',
      platform:'neutral',write:false,metafile:true,define:defines('.',plan,'module','webgl2')})
    const inputs=Object.values(result.metafile.outputs)[0].inputs
    assert.equal(!!inputs['dist/resource-binary.js']?.bytesInOutput,ext==='res')
    assert.equal(!!inputs['dist/resource-text.js']?.bytesInOutput,ext==='tres')
  }
})

test('RSRC scalar, vector and packed tags preserve their native values',()=>{
  const {saver,value}=family(),key='user://slot_1.res'
  const values=[
    ['Vector2i',[-2,3]],['Rect2i',[1,-4,3,5]],['Vector4',[1,2,3,4]],['Vector4i',[2,4,6,8]],
    ['Quaternion',[0,0,0,1]],['Transform2D',[1,0,0,1,-2,3]],['Plane',[1,0,0,2]],
    ['Basis',[1,0,0,0,1,0,0,0,1]],['AABB',[1,2,3,4,5,6]],
    ['PackedByteArray',[0,255,1]],['PackedStringArray',['玩家','a\nb']],
    ['PackedInt32Array',[-2,3]],['PackedInt64Array',[-5000000000,5000000000]],
    ['PackedFloat32Array',[0.125,1.5]],['PackedFloat64Array',[0.1,-0.2]],
    ['PackedVector2Array',[1,2,3,4]],['PackedVector3Array',[1,2,3]],
    ['PackedVector4Array',[1,2,3,4]],['PackedColorArray',[0,1,0,1]]
  ]
  for(const [name,parts] of values)value.bag.set(name,dataValue(name,parts))
  assert.equal(saver.save(value,key),0)
  const result=saver.load(key)
  for(const [name,expected] of value.bag){
    const got=result.bag.get(name)
    assert.deepEqual(got,expected,name)
    if(Array.isArray(got))assert.equal(packedType(got),packedType(expected),name)
  }
})
