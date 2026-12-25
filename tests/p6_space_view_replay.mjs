import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [gameFile,stepsFile,rate,out]=process.argv.slice(2)
const api=await import(pathToFileURL(gameFile).href)
const steps=JSON.parse(readFileSync(stepsFile,'utf8'))
const stage=api.instantiateScene(),rig=api.entryNode(stage)
const game=api.createGame(stage),tree=game.tree
const camera=rig.get_node('Camera'),actor=rig.get_node('Actor')
const nodes=['Marker','Raw','Free'].map(name=>actor.get_node(name))
const point=([x,y])=>new actor.position.constructor(x,y)
assert.equal(tree.physics_interpolation,true)
assert.equal(game.clock.jitter,0)
let tick=-1
tree.physics_frame.connect(()=>{
  const s=steps[++tick]
  if(!s)return
  if('pause' in s)rig.freeze(s.pause)
  if('mode' in s)rig.inherit_motion(s.mode)
  if(s.actor)actor.position=point(s.actor)
  if(s.marker)nodes[0].position=point(s.marker)
  if(s.raw)nodes[1].position=point(s.raw)
  if(s.camera)camera.position=point(s.camera)
  if('rotation' in s)rig.rotate_world(s.rotation*Math.PI/180)
  if(s.scale)actor.scale=point(s.scale)
  if(s.zoom)camera.zoom=point(s.zoom)
  if(s.right)rig.clamp_right(s.right)
  if(s.reset)rig.teleport(point(s.reset))
})
const rows=[]
while(tick<steps.length-1){
  const commands=game.frame(1/Number(rate))
  assert.equal(commands.length,3)
  const center=camera.get_screen_center_position()
  rows.push({event:steps[tick]?.id??'before',tick,alpha:tree.interpolationFraction,
    sampled:rig.sampled(),paused:tree.paused,center:[center.x,center.y],camera:game.viewport.canvasTransform,
    world:nodes.map(n=>n.global_transform.affine),screen:nodes.map(n=>n.get_global_transform_with_canvas().affine),
    render:['g','r','b'].map(channel=>commands.find(c=>c.color[channel]===1).transform)})
  assert.ok(rows.length<200)
}
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')

// Detect bleed across roots, disabled interpolation, teleport and invalid modes.
const other=api.createGame()
assert.notEqual(other.tree,tree)
assert.equal(other.tree.ticks,0)
assert.throws(()=>{actor.physics_interpolation_mode=3},RangeError)
assert.throws(()=>{camera.process_callback=2},RangeError)
assert.throws(()=>camera.set_limit(-1,10),RangeError)
tree.physics_interpolation=false
assert.equal(rig.sampled(),false)
actor.position=point([74,36])
assert.deepEqual(game.frame(0)[0].transform,nodes[0].screenMatrix())
tree.physics_interpolation=true
assert.equal(rig.sampled(),true)
assert.deepEqual(game.frame(0)[0].transform,nodes[0].screenMatrix())
