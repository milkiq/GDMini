import assert from 'node:assert/strict'
import test from 'node:test'
import {ResourcePreloader,Resource,PackedScene,Node} from '@gdmini/engine2d'

test('ResourcePreloader keeps resource identity and separates enumeration from scene storage',()=>{
  const shelf=new ResourcePreloader(),a=new Resource(),b=new PackedScene('res://B.tscn',()=>new Node())
  shelf.add_resource('z',a)
  shelf.add_resource('beta',b)
  shelf.add_resource('z',b)
  shelf.rename_resource('z 2','beta')
  shelf.add_resource('__proto__',b)
  assert.equal(shelf.get_resource('beta 2'),b)
  assert.equal(shelf.get_resource('__proto__'),b)
  assert.equal(shelf.get_resource('missing'),null)
  assert.deepEqual(shelf.get_resource_list(),['z','beta','beta 2','__proto__'])
  const [names,values]=shelf.resources
  assert.deepEqual(names,['__proto__','beta','beta 2','z'])
  assert.equal(values[3],a)
  const copy=new ResourcePreloader()
  copy.resources=[names,values]
  names.pop()
  values.length=0
  assert.equal(copy.get_resource('z'),a)
  assert.equal(copy.get_resource('beta').instantiate().scene_file_path,'res://B.tscn')
  assert.deepEqual(copy.get_resource_list(),['__proto__','beta','beta 2','z'])
})

test('ResourcePreloader rejects incomplete serialized tables before mutating existing state',()=>{
  const shelf=new ResourcePreloader(),a=new Resource()
  shelf.add_resource('A',a)
  for(const value of [null,[],[[],[a]],[[1],[a]],[['x','y'],[a,null]],[['x'],[new Node()]]]){
    assert.throws(()=>{shelf.resources=value},TypeError)
    assert.equal(shelf.get_resource('A'),a)
  }
  shelf.resources=[['A','A'],[a,new Resource()]]
  assert.deepEqual(shelf.get_resource_list(),['A'])
  assert.notEqual(shelf.get_resource('A'),a)
  shelf.add_resource('𐀀',a)
  shelf.add_resource('\ue000',a)
  assert.deepEqual(shelf.resources[0],['A','\ue000','𐀀'])
})
