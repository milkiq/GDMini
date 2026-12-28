import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [gameFile,stepsFile,out]=process.argv.slice(2)
const api=await import(pathToFileURL(gameFile).href)
if(api.initRapier){
  const wasm=readFileSync(new URL('rapier_wasm2d_bg.wasm',pathToFileURL(gameFile)))
  await api.initRapier(async imports=>(await WebAssembly.instantiate(wasm,imports)).instance.exports)
}
const steps=JSON.parse(readFileSync(stepsFile,'utf8'))
const stage=api.instantiateScene()
const room=api.entryNode(stage),corridor=room.get_node('Corridor'),garden=room.get_node('Garden')
const actor=room.get_node('Actor'),area=room.get_node('Sensor')
const v=([x,y])=>new actor.position.constructor(x,y),pair=p=>[p.x,p.y]
let events=[]
area.body_entered.connect(n=>events.push('body+'+n.name))
area.body_exited.connect(n=>events.push('body-'+n.name))
area.area_entered.connect(n=>events.push('area+'+n.name))
area.area_exited.connect(n=>events.push('area-'+n.name))
garden.navigation_polygon_changed.connect(()=>events.push('changed'))
garden.bake_finished.connect(()=>events.push('baked'))
const game=api.createGame(stage)
assert.equal(corridor.map,garden.map)
// Godot returns an empty path before the first map synchronization. The
// query itself must not force an iteration or reveal pending regions.
assert.equal(corridor.iteration(),0)
assert.deepEqual(corridor.route(v([0,0]),v([5,5]),true,1),[])
assert.equal(corridor.iteration(),0)
let current
function pending(s){
  if(s.awaitBake&&garden.baked<2)return true
  if(s.overlaps!==undefined)return area.get_overlapping_bodies().length!==s.overlaps||area.get_overlapping_areas().length!==s.overlaps
  if(s.sync){
    if(!corridor.iteration())return true
    const probe=corridor.route(v([0,0]),v([10,10]),true,s.sync[0])
    if(s.sync.length===3&&probe[0]?.x!==s.sync[2])return true
    return !!probe.length!==s.sync[1]
  }
  return false
}
const rows=[]
game.tree.physics_frame.connect(()=>{
  const s=current
  if(!s||pending(s))return
  if(s.bake!==undefined)garden.rebuild(s.bake)
  if(s.enabled!==undefined)corridor.enabled=s.enabled
  if(s.shift)corridor.position=v(s.shift)
  if(s.layers!==undefined)corridor.navigation_layers=s.layers
  if(s.pos)actor.position=v(s.pos)
  if(s.peer)room.get_node('Peer').position=v(s.peer)
  if(s.disable!==undefined)room.get_node('Wall/Notch').disabled=s.disable
  if(s.offset)room.get_node('Wall/Notch').position=v(s.offset)
  const row={id:s.id,active:corridor.active(),synced:corridor.iteration()>0,
    baked:garden.baked,changed:garden.changed,baking:garden.is_baking(),
    areas:area.get_overlapping_areas().length,bodies:area.get_overlapping_bodies().length}
  if(s===steps[0]){
    row.bounds=['Actor/Box','Actor/Ball','Actor/Capsule','Pillar/Beam'].map(path=>{
      const box=corridor.bounds(room.get_node(path).shape)
      return [pair(box.position),pair(box.size)]
    })
  }
  if(s.id==='after-sync-bake'||s.id==='async-finished'){
    const poly=garden.navigation_polygon
    row.vertices=poly.get_vertices().map(pair)
    row.faces=Array.from({length:poly.get_polygon_count()},(_,i)=>poly.get_polygon(i))
  }
  if(s.path){
    const [a,b,optimized,layers]=s.path
    row.path=corridor.route(v(a),v(b),optimized,layers).map(pair)
    row.count=corridor.count
    if(row.count)row.first=pair(corridor.first)
    row.nearest=pair(corridor.nearest(v(b)))
  }
  if(s.motion){
    for(const name of ['Box','Ball','Hull','Capsule'])actor.get_node(name).set_disabled(name!==(s.shape??'Box'))
    actor.set_collision_mask(s.mask??1)
    row.mask=actor.get_collision_mask()
    const hit=actor.move_and_collide(v(s.motion),true)
    row.hit=hit?{travel:pair(hit.get_travel()),normal:pair(hit.get_normal()),
      depth:hit.get_depth(),point:pair(hit.get_position()),remainder:pair(hit.get_remainder()),
      local:hit.get_local_shape().name,other:hit.get_collider().name,
      shape:hit.get_collider_shape().name,index:hit.get_collider_shape_index()}:null
  }
  row.events=events;events=[]
  rows.push(row)
  current=undefined
})
for(const s of steps){
  current=s
  for(let i=0;i<180&&current;i++)game.tree.physicsStep()
  assert.ok(!current,'Timed out at '+s.id)
}
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')

// Invalid inputs and lifecycle probes are independent from the editor trace.
const otherStage=api.instantiateScene(),other=api.entryNode(otherStage)
const otherGame=api.createGame(otherStage),peer=other.get_node('Corridor')
assert.notEqual(peer.map,corridor.map)
assert.equal(peer.iteration(),0)
otherGame.tree.physicsStep()
assert.deepEqual(peer.route(v([9,13]),v([24,23]),true,1).map(pair),[[9,13],[24,23]])
assert.equal(other.get_node('Garden').navigation_polygon.get_polygon_count(),0)
const slab=garden.get_node('Flowerbed/Slab')
const nested=garden.get_node('Specimen')
assert.deepEqual(pair(nested.get_node('Shell/Post').position),[2,4])
const placed=nested.position
nested.position=placed.plus(v([1,0]))
assert.throws(()=>garden.rebuild(false),/static source geometry changed/)
nested.position=placed
const capsule=actor.get_node('Capsule').get_shape()
assert.equal(capsule,garden.get_node('Flowerbed/Post').get_shape())
assert.equal(capsule.get_mid_height(),8)
capsule.set_radius(7)
assert.equal(capsule.get_height(),14)
assert.throws(()=>garden.rebuild(false),/static source geometry changed/)
capsule.set_height(4)
assert.equal(capsule.get_radius(),2)
capsule.set_mid_height(8)
assert.equal(capsule.get_height(),12)
slab.position=v([1,2])
assert.throws(()=>garden.rebuild(false),/static source geometry changed/)
slab.position=v([0,0])
slab.disabled=true
assert.throws(()=>garden.rebuild(true),/static source geometry changed/)
slab.disabled=false
garden.rebuild(true)
assert.throws(()=>garden.rebuild(true),/already in progress/)
assert.throws(()=>{slab.build_mode=2},/build mode/)
const previousContour=slab.polygon
const notch=room.get_node('Wall/Notch').polygon
slab.polygon=notch
assert.deepEqual(slab.polygon,notch)
slab.polygon=previousContour
corridor.set_navigation_layer_value(32,true)
assert.ok(corridor.get_navigation_layer_value(32))
assert.throws(()=>corridor.get_navigation_layer_value(33),RangeError)
room.remove_child(garden)
game.tree.physicsStep()
assert.equal(garden.baked,2)
assert.equal(garden.get_navigation_map(),null)
assert.deepEqual(corridor.route(v([210,30]),v([270,30]),true,4),[])
