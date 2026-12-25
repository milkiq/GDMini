const root=pkg.instantiateScene(), game=pkg.createGame(root), node=pkg.entryNode(root)
const token=node.motion,chip=node.get_node("Chip"),rows=[],events=[]
token.finished.connect(()=>events.push(["done",token.is_running(),token.is_valid()]))
token.loop_finished.connect(i=>events.push(["loop",i]))
token.step_finished.connect(i=>events.push(["step",i]))
function record(label,ok){
  if(typeof present!=="undefined")present(rows.length,label,game.frame(0))
  const tint=chip.modulate
  rows.push({label,ok,time:token.get_total_elapsed_time(),running:token.is_running(),
    valid:token.is_valid(),left:token.get_loops_left(),events:events.splice(0),
    counts:[node.marks,node.steps,node.loops,node.endings],position:[chip.position.x,chip.position.y],
    tint:[tint.r,tint.g,tint.b,tint.a]})
}
record("ready",null)
for(const [label,n] of JSON.parse(process.argv[1])){
  let value=null
  if(label==="scale")token.set_speed_scale(n)
  else if(label==="step")value=token.custom_step(n)
  else throw Error(label)
  record(label,value)
}
console.log(JSON.stringify(rows))
