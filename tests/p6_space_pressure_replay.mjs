import {pathToFileURL} from 'node:url'
const api=await import(pathToFileURL(process.argv[2]))
const stage=api.instantiateScene(),game=api.createGame(stage)
const probe=api.entryNode(stage).get_node('Probe')
const spinner=api.entryNode(stage).get_node('Spinner')
const sweep=api.entryNode(stage).get_node('Sweep')
let tick=0
const moves=[[4,0],[0,-8],[-4,0],[0,8],[4,4],[-4,-4]]
const rows=[],pair=v=>[v.x,v.y]
game.tree.physics_frame.connect(()=>{
  if(rows.length===moves.length){
    spinner.rotation=-1.125+(++tick)/128
    spinner.velocity=new spinner.position.constructor(90,0)
    if(!spinner.move_and_slide())return
    const hit=spinner.get_slide_collision(0)
    rows.push({tick,position:pair(spinner.global_position),scale:pair(spinner.scale),
      center:pair(spinner.get_node('Arm').global_position),normal:pair(hit.get_normal()),
      point:pair(hit.get_position()),travel:pair(hit.get_travel()),depth:hit.get_depth(),
      other:hit.get_collider().name,shape:hit.get_collider_shape_index()})
    const crossing=sweep.move_and_collide(new sweep.position.constructor(0,256),true,.08,true)
    rows.push({boundary:2048,position:pair(sweep.global_position),point:pair(crossing.get_position()),
      normal:pair(crossing.get_normal()),travel:pair(crossing.get_travel()),depth:crossing.get_depth(),
      other:crossing.get_collider().name,shape:crossing.get_collider_shape_index()})
    return
  }
  const motion=moves[rows.length]
  const hit=probe.move_and_collide(new probe.position.constructor(...motion),true,.08,true)
  rows.push({motion,position:pair(probe.global_position),travel:pair(hit.get_travel()),
    normal:pair(hit.get_normal()),depth:hit.get_depth(),point:pair(hit.get_position()),
    other:hit.get_collider().name,shape:hit.get_collider_shape_index()})
})
for(let i=0;i<170&&rows.length<=moves.length;i++)game.tree.physicsStep()
console.log(JSON.stringify(rows))
