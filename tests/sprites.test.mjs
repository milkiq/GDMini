import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimatedSprite2D,AtlasTexture,Sprite2D,SpriteFrames,Texture2D,Rect2,Vector2,SceneTree,Signal} from '@gdmini/engine2d'

const tex=new Texture2D('','tiles',24,16)
const frame=(i,src=tex)=>new AtlasTexture(src,[8*(i%3),8*Math.floor(i/3),8,8])
function draw(node){
  const commands=[]
  node.drawCommands([1,0,0,1,0,0],commands)
  assert.equal(commands.length,1)
  return commands[0]
}
const animation=()=>{
  const clip=new SpriteFrames()
  clip.set_animation_speed('default',4)
  clip.add_frame('default',frame(0))
  clip.add_frame('default',frame(1),2)
  clip.add_frame('default',frame(2),.5)
  return clip
}
test('atlas views retain logical size, backing identity, offsets, and the innermost texture filter',()=>{
  const outer=new AtlasTexture(tex,[8,0,16,8],true)
  const cut=new AtlasTexture(outer,[8,0,8,0],false)
  assert.equal(cut.asset,'tiles')
  assert.deepEqual(cut.source,[16,0,8,8])
  assert.deepEqual([cut.width,cut.height],[8,8])
  assert.equal(cut.filterClip,true)
  assert.equal(cut.filter_clip,false)
  assert.equal(cut.atlas,outer)
  assert.equal(cut.region.position.x,8)
  assert.equal(cut.region.size.y,0)
  assert.throws(()=>new AtlasTexture(outer,[9,0,8,8]),RangeError)
  assert.throws(()=>new AtlasTexture(tex,[0,0,-1,0]),RangeError)
  assert.throws(()=>new AtlasTexture(tex,[0.5,0,0,0]),RangeError)
})
test('the final frame of a fractional grid never samples past the original texture',()=>{
  const s=new Sprite2D()
  s.texture=tex;s.hframes=15;s.frame=14
  const [x,,w]=draw(s).texture.source
  assert.equal(x+w,24)
  assert.equal(s.get_rect().size.x,1)
  s.region_enabled=true
  s.region_rect=new Rect2(new Vector2(0,0),new Vector2(25,16))
  assert.throws(()=>draw(s),RangeError)
})
test('sprite sheets remap row and column without synthesizing frame_changed on a grid resize',()=>{
  const s=new Sprite2D()
  const changes=[]
  s.texture_changed.connect(()=>changes.push('texture'))
  s.frame_changed.connect(()=>changes.push(s.frame))
  s.texture=tex;s.texture=tex;s.hframes=3;s.vframes=2;s.frame_coords=new Vector2(2,1)
  assert.equal(s.frame,5)
  const cmd=draw(s)
  assert.deepEqual(cmd.texture.source,[16,8,8,8])
  assert.equal(cmd.texture.filterClip,false)
  assert.deepEqual(cmd.offset,new Vector2(-4,-4))
  s.hframes=4;assert.equal(s.frame,6)
  s.hframes=2;assert.equal(s.frame,0)
  s.frame=3;s.vframes=1;assert.equal(s.frame,0)
  assert.deepEqual(changes,['texture',5,3])
  assert.throws(()=>{s.frame=2},RangeError)
  assert.throws(()=>{s.hframes=0},RangeError)
  assert.throws(()=>{s.frame_coords=new Vector2(1.5,0)},RangeError)
  s.region_enabled=true;s.region_filter_clip_enabled=true
  s.region_rect=new Rect2(new Vector2(4,0),new Vector2(16,12));s.frame=1
  const region=draw(s)
  assert.deepEqual(region.texture.source,[12,0,8,12])
  assert.equal(region.texture.filterClip,true)
  s.texture=new AtlasTexture(tex,[2,4,22,12],false)
  assert.deepEqual(draw(s).texture.source,[14,4,8,12])
  assert.equal(draw(s).texture.filterClip,false)
})
test('SpriteFrames duplicates the clip structure, preserving references to textures',()=>{
  const f=animation()
  f.duplicate_animation('default','copy')
  f.rename_animation('copy','a')
  assert.deepEqual(f.get_animation_names(),['a','default'])
  assert.equal(f.get_frame_texture('default',1),f.get_frame_texture('a',1))
  f.remove_frame('a',2)
  f.set_frame('a',0,null,0)
  assert.equal(f.get_frame_duration('a',0),Math.fround(.01))
  assert.equal(f.get_frame_texture('a',0),null)
  assert.equal(f.get_frame_count('default'),3)
  f.set_animation_loop_mode('a',2)
  assert.equal(f.get_animation_loop('a'),false)
  f.remove_animation('a');f.clear_all()
  assert.deepEqual(f.get_animation_names(),['default'])
  assert.equal(f.get_animation_speed('default'),5)
  assert.equal(f.get_frame_count('default'),0)
})
test('autoplay and every internal animation tick have the same phase relative to user callbacks as Godot',()=>{
  const rows=[]
  class Watch extends AnimatedSprite2D{
    _ready(){rows.push(['ready',this.is_playing()])}
    _process(){rows.push(['script',this.frame,this.frame_progress])}
  }
  const n=new Watch();n.sprite_frames=animation();n.autoplay='default'
  n.ready.connect(()=>rows.push(['signal',n.is_playing()]))
  const tree=new SceneTree()
  tree.mount(n)
  tree.physicsStep()
  tree.process(.25);tree.process(.125)
  assert.deepEqual(rows,[['ready',false],['signal',true],['script',0,1],['script',1,.5]])
  n.set_process(false);tree.process(.125)
  assert.equal(n.frame_progress,.75)
  n.pause();tree.process(.25);assert.equal(n.frame_progress,.75)
  n.play_backwards();tree.process(.25)
  assert.equal(n.frame_progress,.25)
  n.speed_scale=0;tree.process(1);assert.equal(n.frame_progress,.25)
  n.stop();assert.equal(n.frame_progress,0);assert.equal(n.frame,0)
})
test('blank frames do not draw, stopped clips finish once, and mutating a shared clip refreshes duration',()=>{
  const f=animation(),n=new AnimatedSprite2D(),tree=new SceneTree()
  n.sprite_frames=f;tree.mount(n)
  f.set_animation_loop_mode('default',0)
  f.set_frame('default',0,null,1)
  n.play()
  const out=[]
  n.drawCommands([1,0,0,1,0,0],out)
  assert.deepEqual(out,[])
  tree.process(.125);assert.equal(n.frame_progress,.5)
  f.set_frame('default',0,frame(0),2)
  tree.process(.125);assert.equal(n.frame_progress,.75)
  let stops=0;n.animation_finished.connect(()=>stops++)
  for(let i=0;i<30;i++)tree.process(.1)
  assert.equal(stops,1);assert.equal(n.is_playing(),false)
  assert.equal(n.frame,2);assert.equal(n.frame_progress,1)
  n.play();assert.equal(n.frame,0)
  n.sprite_frames=null
  f.add_frame('default',null)
  assert.ok(n.frame_changed instanceof Signal)
  assert.equal(n.is_playing(),false)
})
