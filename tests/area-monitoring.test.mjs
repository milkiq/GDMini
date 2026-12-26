import {after,before,describe,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {initRapier} from '@dimforge/rapier2d'
import {Area2D,CollisionPolygon2D,CollisionShape2D,Node2D,RectangleShape2D,SceneTree,Vector2,setPhysicsBackend} from '@gdmini/engine2d'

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
function checkSignals(events,fromA,fromB){
  // In Godot, either area can report first. Each observer exits before re-entering.
  assert.deepEqual(events.filter(e=>e[0]==='A'),fromA)
  assert.deepEqual(events.filter(e=>e[0]==='B'),fromB)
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

  test('swapping the only touching shape exits and re-enters once per monitoring side',()=>{
    for(const first of [0,1])for(const wasMonitoring of [true,false])for(const monitoring of [true,false]){
      const {a,b,events,advance}=scene()
      shape(a,2)
      const shapes=[b.get_child(0),shape(b,2)]
      shapes[first].disabled=true
      b.monitoring=wasMonitoring
      advance(4)
      checkPair(a,b,true)
      events.length=0

      b.monitoring=monitoring
      shapes[0].disabled=first===1
      shapes[1].disabled=first===0
      advance(1)
      assert.deepEqual(events,wasMonitoring&&!monitoring?['B-A']:[])
      advance(5)
      checkPair(a,b,true)
      assert.equal(b.overlaps_area(a),monitoring)
      const fromB=[]
      if(wasMonitoring)fromB.push('B-A')
      if(monitoring)fromB.push('B+A')
      checkSignals(events,['A-B','A+B'],fromB)
    }
  })

  test('only a continuing contact suppresses the exit when another shape is replaced',()=>{
    for(const x of [4,100]){
      const {a,b,events,advance}=scene()
      const replacement=shape(b,2)
      replacement.shape=b.get_child(0).shape
      replacement.disabled=true
      shape(b,x)
      advance(4)
      events.length=0
      b.get_child(0).disabled=true
      replacement.disabled=false
      advance()
      checkPair(a,b,true)
      checkPair(b,a,true)
      checkSignals(events,x===4?[]:['A-B','A+B'],x===4?[]:['B-A','B+A'])
    }
  })

  test('changing the resource on the same shape owner renews its contact only once',()=>{
    const {a,b,events,advance}=scene()
    const node=b.get_child(0)
    advance(4)
    events.length=0
    node.shape.size=new Vector2(14,15)
    advance()
    assert.deepEqual(events,[])
    node.shape=new RectangleShape2D(new Vector2(14,15))
    advance()
    checkPair(a,b,true)
    checkSignals(events,['A-B','A+B'],['B-A','B+A'])
  })

  test('removing and reattaching the same shape breaks its previous contact',()=>{
    const {a,b,events,advance}=scene()
    const node=b.get_child(0)
    advance(4)
    events.length=0
    b.remove_child(node)
    b.add_child(node)
    advance()
    checkPair(a,b,true)
    checkSignals(events,['A-B','A+B'],['B-A','B+A'])
  })

  test('compacting shapes retains an existing pair while a new pair uses the current monitorable flag',()=>{
    const {a,b,events,advance}=scene()
    const second=shape(b,2),third=shape(b,4)
    third.disabled=true
    advance(4)
    events.length=0
    b.monitorable=false
    advance()
    b.get_child(0).disabled=true
    advance()
    checkPair(a,b,true)
    assert.deepEqual(events,[])
    second.disabled=true
    third.disabled=false
    advance()
    checkPair(a,b,false)
    checkPair(b,a,true)
    checkSignals(events,['A-B'],['B-A','B+A'])
  })

  test('all convex pieces of a polygon survive proxy compaction and detach together',()=>{
    const {a,b,events,advance}=scene()
    const polygon=new CollisionPolygon2D()
    polygon.polygon={points:[[-8,-8],[8,-8],[8,8],[-8,8]],pieces:[[0,1,2],[0,2,3]]}
    b.add_child(polygon)
    advance(4)
    events.length=0
    b.get_child(0).disabled=true
    advance()
    checkPair(a,b,true)
    assert.deepEqual(events,[])
    polygon.disabled=true
    advance()
    checkPair(a,b,false)
    checkPair(b,a,false)
    checkSignals(events,['A-B'],['B-A'])
  })

  test('moving both areas preserves both directions even after the first area recreates its proxy',()=>{
    const {a,b,events,advance}=scene()
    advance(4)
    a.monitoring=false
    advance()
    a.monitoring=true
    advance()
    a.monitorable=false
    advance()
    events.length=0
    a.position=new Vector2(2,0)
    b.position=new Vector2(2,0)
    advance()
    checkPair(a,b,true)
    checkPair(b,a,true)
    assert.deepEqual(events,[])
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
