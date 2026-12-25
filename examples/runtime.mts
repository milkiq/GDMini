// This consumer imports the published ESM API only. No Godot installation or
// generated GDScript is involved in running it.
import {
  Animation,AnimationLibrary,AnimationPlayer,AStarGrid2D,CharacterBody2D,Game,
  Node2D,PhysicsSpace2D,Rect2i,TweenSystem,Vector2,Vector2i
} from '@gdmini/engine2d'

const grid=new AStarGrid2D()
grid.region=new Rect2i(new Vector2i(),new Vector2i(5,4))
grid.cell_size=new Vector2(16,16)
grid.diagonal_mode=1
grid.update()
grid.set_point_solid(new Vector2i(1,0))
const path=grid.get_id_path(new Vector2i(0,0),new Vector2i(2,0))
if(path.length!==5)throw Error('Path should route around the blocked cell')

const stage=new Node2D(),pawn=new CharacterBody2D()
stage.name='Stage';pawn.name='Pawn'
stage.add_child(pawn)
const pulse=new Animation('',.5,0,[{
  path:'Pawn:modulate:a',interpolation:1,update:0,
  times:[0,.5],values:[1,.25],transitions:[1,1]
}])
const player=new AnimationPlayer([['',new AnimationLibrary('',[['pulse',pulse]])]])
player.name='Clock';player.autoplay='pulse'
stage.add_child(player)
const game=new Game(stage,60,{tweens:new TweenSystem(),motion:new PhysicsSpace2D()})
const sequence=pawn.create_tween()
for(const tile of path.slice(1)){
  sequence.tween_property(pawn,'position',grid.get_point_position(tile),.125)
}
let done=false
sequence.finished.connect(()=>{done=true})
for(let i=0;i<8;i++)game.tree.process(.0625)
if(!done||pawn.modulate.a!==.25||!pawn.position.equals(new Vector2(32,0)))throw Error('Playback mismatch')
console.log('runtime consumer passed')
