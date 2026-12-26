import {after,before,describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {initRapier} from '@dimforge/rapier2d'
import {Area2D,CollisionShape2D,Node2D,RectangleShape2D,SceneTree,Vector2,setPhysicsBackend} from '@gdmini/engine2d'

function shape(area,x=0){
  const node=new CollisionShape2D()
  node.shape=new RectangleShape2D(new Vector2(20,20))
  node.position=new Vector2(x,0)
  area.add_child(node)
  return node
}
function scene(){
  const tree=new SceneTree(),root=new Node2D(),events=[]
  function add(name){
    const area=new Area2D()
    area.name=name
    shape(area)
    for(const [signal,kind] of [[area.area_entered,'+'],[area.area_exited,'-']]){
      signal.connect(peer=>{
        assert.equal(area.overlaps_area(peer),kind==='+')
        events.push(name+kind+peer.name)
      })
    }
    root.add_child(area)
    return area
  }
  const a=add('A'),b=add('B')
  tree.mount(root)
  return {a,b,add,events,advance:(steps=6)=>{while(steps-->0)tree.physicsStep()}}
}
function checkPair(a,b,overlapping){
  assert.equal(a.overlaps_area(b),overlapping)
  assert.equal(a.has_overlapping_areas(),overlapping)
  assert.deepEqual(a.get_overlapping_areas().map(peer=>peer.name),overlapping?[b.name]:[])
}

for(const backend of ['planck','rapier'])describe('Area2D monitoring with '+backend,()=>{
  before(async()=>{
    if(backend==='rapier'){
      const bytes=readFileSync(new URL('../node_modules/@dimforge/rapier2d/rapier_wasm2d_bg.wasm',import.meta.url))
      await initRapier(async imports=>(await WebAssembly.instantiate(bytes,imports)).instance.exports)
    }
    setPhysicsBackend(backend)
  })
  after(()=>setPhysicsBackend('planck'))

  for(const change of ['move','disable one shape','disable both shapes'])test('stop monitoring and '+change+' in the same frame',()=>{
    const {a,b,events,advance}=scene()
    if(change==='disable both shapes')shape(b,2)
    advance(4)
    checkPair(a,b,true)
    b.monitoring=false
    if(change==='move')b.position=new Vector2(100,100)
    else for(const node of b.get_children())node.disabled=true
    // Godot 4.8 clears B immediately. The next step samples A's contacts
    // and the following query flush delivers its exit.
    checkPair(a,b,true)
    assert.equal(b.overlaps_area(a),false)
    assert.deepEqual(events,['A+B','B+A','B-A'])
    advance(1)
    checkPair(a,b,true)
    advance(1)
    checkPair(a,b,false)
    advance(4)
    checkPair(a,b,false)
    assert.deepEqual(events,['A+B','B+A','B-A','A-B'])
    if(change==='move')b.position=new Vector2()
    else for(const node of b.get_children())node.disabled=false
    advance()
    checkPair(a,b,true)
    assert.deepEqual(events,['A+B','B+A','B-A','A-B','A+B'])
    b.monitoring=true
    advance()
    checkPair(b,a,true)
    assert.deepEqual(events,['A+B','B+A','B-A','A-B','A+B','B+A'])
  })

  test('disabling one of two shapes keeps the contact until the last shape is disabled',()=>{
    const {a,b,events,advance}=scene()
    shape(a,2)
    const second=shape(b,2)
    advance(4)
    b.monitoring=false
    b.get_child(0).disabled=true
    advance()
    checkPair(a,b,true)
    assert.deepEqual(events,['A+B','B+A','B-A'])
    second.disabled=true
    advance()
    checkPair(a,b,false)
    assert.deepEqual(events,['A+B','B+A','B-A','A-B'])
  })

  test('monitorable alone preserves an existing pair, including when another peer leaves',()=>{
    const {a,b,add,events,advance}=scene()
    const c=add('C')
    advance(4)
    events.length=0
    c.monitorable=false
    advance()
    assert.equal(a.overlaps_area(c),true)
    assert.deepEqual(events,[])
    b.monitoring=false
    b.position=new Vector2(100,100)
    advance()
    checkPair(a,c,true)
    checkPair(c,a,true)
    assert.deepEqual(events.sort(),['A-B','B-A','B-C','C-B'])
  })
})
