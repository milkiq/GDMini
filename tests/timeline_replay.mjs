const root=pkg.instantiateScene()
const scene=pkg.entryNode(root)
const player=scene.get_node("Clock"), card=scene.get_node("Card"), badge=scene.get_node("Badge")
const rows=[],events=[]
player.animation_changed.connect((a,b)=>events.push(["changed",a,b]))
player.animation_finished.connect(a=>events.push(["finished",a,player.is_playing()]))
player.animation_started.connect(a=>events.push(["started",a,player.is_playing()]))
player.current_animation_changed.connect(a=>events.push(["assigned",a]))
function capture(label){
  const c=card.modulate
  if(typeof present!=="undefined")present(rows.length,label,game.frame(0))
  rows.push({label,events:events.splice(0),active:player.is_playing(),
    current:player.current_animation,assigned:player.assigned_animation,speed:player.get_playing_speed(),
    time:label==="stop"?null:player.current_animation_position,
    length:label==="stop"?null:player.current_animation_length,queue:[...player.get_queue()],
    visible:badge.visible,position:[card.position.x,card.position.y],tint:[c.r,c.g,c.b,c.a],
    script:[scene.starts,scene.finishes,scene.transitions]})
}
const game=pkg.createGame(root)
capture("ready")
for(const [name,arg] of JSON.parse(process.argv[1])){
  if(name==="jump")scene.jump(arg)
  else if(name==="reverse")scene.reverse()
  else if(name==="scale")player.speed_scale=arg
  else if(name==="resume")player.play()
  else player[name](arg)
  capture(name)
}
console.log(JSON.stringify(rows))
