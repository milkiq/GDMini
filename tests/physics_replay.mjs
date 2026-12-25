// The test drives an exported game only through public node and tree APIs.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const [moduleFile,planFile,outFile]=process.argv.slice(2)
const api=await import(pathToFileURL(moduleFile))
if(api.initRapier){
  const wasm=fs.readFileSync(new URL('rapier_wasm2d_bg.wasm',pathToFileURL(moduleFile)))
  await api.initRapier(async imports=>(await WebAssembly.instantiate(wasm,imports)).instance.exports)
}
const steps=JSON.parse(fs.readFileSync(planFile,'utf8'))
const stage=api.instantiateScene()
const room=api.entryNode(stage),actor=room.get_node('Actor'),zone=room.get_node_or_null('Zone')
const vec=([x,y])=>new actor.position.constructor(x,y)
const p=v=>[v.x,v.y]
let events=[],manual=null
if(zone){
  zone.body_entered.connect(n=>events.push(['enter',n.name]))
  zone.body_exited.connect(n=>events.push(['exit',n.name]))
  assert.equal(actor.get_node('Circle').shape,room.get_node('Peer/Circle').shape)
  assert.equal(actor.get_node('Box').shape,room.get_node('Wall/Dormant').shape)
}
const game=api.createGame(stage)
const contact=c=>{
  if(!c)return null
  const hit={normal:p(c.get_normal()),travel:p(c.get_travel()),remainder:p(c.get_remainder()),
    point:p(c.get_position()),depth:c.get_depth(),other:c.get_collider().name,
    local:c.get_local_shape().name,velocity:p(c.get_collider_velocity())}
  if(zone){
    hit.shape=c.get_collider_shape().name
    hit.index=c.get_collider_shape_index()
  }
  return hit
}
let current,substep
game.tree.physics_frame.connect(()=>{
  const {op='auto',shape='box',mask=1,up=[0,-1],mode=0,position,peer,edit,velocity,motion,margin=.08,recover=false}=current
  if(!substep){
    if(position)actor.position=vec(position)
    if(peer)room.get_node('Peer').position=vec(peer)
    if(current.peer_rotation!==undefined)room.get_node('Peer').rotation=current.peer_rotation
    actor.up_direction=vec(up)
    actor.motion_mode=mode
    actor.collision_mask=mask
    actor.get_node('Box').disabled=shape!=='box'&&shape!=='both'
    if(zone){
      actor.get_node('Circle').disabled=shape!=='circle'
      actor.get_node('Foot').disabled=shape!=='both'
    }
    if(edit){
      const board=room.get_node('Board')
      if(edit==='paint')board.paint()
      else if(edit==='disable')board.collision_enabled=false
      else if(edit==='restore')board.collision_enabled=true
      else if(edit==='erase')board.reset_board()
      else throw Error('Unknown edit '+edit)
    }
  }
  actor.auto_move=op==='auto'
  if(velocity)actor.velocity=vec(velocity)
  manual=null
  if(op==='test'||op==='move')manual=actor.move_and_collide(vec(motion),op==='test',margin,recover)
  else if(op==='snap')actor.apply_floor_snap()
  else assert.equal(op,'auto')
})
const rows=[]
for(const step of steps){
  current=step
  for(substep=0;substep<(step.repeat??1);substep++){
    game.tree.physicsStep()
    const row={id:step.id,step:substep,position:p(actor.global_position),normal:p(actor.last_normal),
      events,manual:contact(manual),script:[actor.hits,actor.ground_steps,actor.previews,p(actor.preview_point)],
      flags:[actor.is_on_floor(),actor.is_on_wall(),actor.is_on_ceiling()]}
    if(zone){
      row.sensor=[room.enters,room.leaves,zone.overlaps_body(actor),zone.has_overlapping_bodies(),
        zone.get_overlapping_bodies().length]
      // Motion writes the world pose. Verify the marker uses the same pose
      // before a new simulation tick is allowed to run.
      const marker=game.frame(0).find(c=>c.kind==='polygon'&&c.color.r===0&&c.color.g===1)
      assert.ok(marker)
      assert.deepEqual(marker.transform.slice(4),row.position)
    }
    if(actor.auto_move){
      row.velocity=p(actor.velocity)
      row.moved=p(actor.get_position_delta())
      row.last=p(actor.get_last_motion())
      row.real=p(actor.get_real_velocity())
      row.floor=p(actor.get_floor_normal())
      row.wall=p(actor.get_wall_normal())
      row.collisions=Array.from({length:actor.get_slide_collision_count()},(_,i)=>contact(actor.get_slide_collision(i)))
    }
    rows.push(row)
    events=[]
  }
}
fs.writeFileSync(outFile,JSON.stringify(rows,null,2)+'\n')
