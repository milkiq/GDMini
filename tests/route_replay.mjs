import fs from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

// Only exported module entry points, native node fields and touch events.
// Watch state changes rather than assuming matching presentation clocks.
const spec=JSON.parse(fs.readFileSync(new URL('route_steps.json',import.meta.url)))
const [gamePath,...native]=process.argv.slice(2)
const api=await import(pathToFileURL(gamePath))
const stage=api.instantiateScene(), game=api.createGame(stage), room=api.entryNode(stage)
const pair=v=>[v.x,v.y]
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1]
function phase(){
  if(room.delivered)return 'done'
  if(room.blocked)return 'wall'
  if(room.travel_left>0)return 'moving'
  return room.battery.visible?'idle':'charged'
}
function snapshot(){
  return {cell:pair(room.cell),next:pair(room.next),position:pair(room.bot.position),
    target:pair(room.target),pickup:room.battery.visible,pilot:room.automatic,
    status:room.status.text,button:room.pilot.text,phase:phase()}
}
const sortCells=cells=>cells.sort((a,b)=>a[1]-b[1]||a[0]-b[0])
const cells=sortCells(room.tiles.get_used_cells().map(p=>[p.x,p.y,
  room.tiles.get_cell_atlas_coords(p).x,room.grid.is_point_solid(p)]))
assert.equal(cells.length,96)
const solids=room.tiles.staticRectangles()
assert.equal(solids.length,55)
for(const [x,y,tile,wall] of cells){
  assert.equal(tile===1,wall)
  assert.equal(solids.some(r=>r.x===x*40&&r.y===y*40&&r.width===40&&r.height===40),wall)
}
const trail=[],rows=[],frames=new Set(),physicsSteps={}
for(const [name,button,until,x,y] of spec.steps){
  if(button){
    const [x,y]=spec.buttons[button]
    for(const pressed of [true,false])game.tree.inputEvent({position:{x,y},index:1,pressed,canceled:false})
  }
  let reached=false
  for(let i=0;i<600;i++){
    game.tree.physicsStep()
    game.tree.process(game.tree.dt)
    frames.add(room.bot.get_node('Art').frame)
    const cell=pair(room.cell)
    assert.equal(room.grid.is_point_solid(room.cell),false)
    if(!trail.length||!eq(trail.at(-1),cell))trail.push(cell)
    if(phase()===until&&eq(cell,[x,y])){
      rows.push([name,snapshot()])
      physicsSteps[name]=i+1
      reached=true
      break
    }
  }
  assert.ok(reached,'Route timeout: '+name+' '+JSON.stringify(snapshot()))
}
assert.deepEqual([...frames].sort(),[0,1,2,3])
assert.equal(trail.length,27)
assert.equal(rows.length,15)
const index=Object.fromEntries(rows)
assert.equal(index.collect.pickup,false)
assert.equal(index.delivery.pilot,false)
assert.deepEqual(index['done-locked'],index.delivery)
assert.deepEqual(index.replay,index.spawn)
for(const file of native){
  const expected=JSON.parse(fs.readFileSync(file))
  assert.deepEqual(sortCells(expected.cells),cells,file+' navigation')
  assert.deepEqual(expected.trail,trail,file+' route')
  assert.deepEqual(expected.rows,rows,file+' events')
  assert.deepEqual(expected.physicsSteps,physicsSteps,file+' fixed simulation durations')
}
const deliveryTicks=physicsSteps['auto-start']+physicsSteps.pause+physicsSteps.collect+physicsSteps.delivery
assert.equal(deliveryTicks,252)
console.log(JSON.stringify({events:rows.length,visits:trail.length,solids:solids.length,
  cells:cells.length,spriteFrames:frames.size,referenceRuns:native.length,deliveryTicks}))
