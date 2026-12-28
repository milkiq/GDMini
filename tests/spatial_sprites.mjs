import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {textureRegion,frameRegion} from '../dist/spatial/texture-region.js'
import {standard} from '../dist/spatial/standard.js'
import {Color,Vector2,Vector2i,Rect2} from '../dist/value.js'

const scene={nodes:[{name:'Root',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=name=>game.makeNative(name)
const box=(x,y,w,h)=>new Rect2(new Vector2(x,y),new Vector2(w,h))
const root=game.tree.current_scene
const texture=Object.assign(make('Texture2D'),{width:64,height:32})
const atlas=Object.assign(make('AtlasTexture'),{atlas:texture,region:box(8,4,32,16),margin:box(2,3,8,6)})
const tile=Object.assign(make('AtlasTexture'),{atlas,region:box(10,3,16,8)})
assert.deepEqual(atlas.get_size(),new Vector2(40,22))
assert.deepEqual(tile.get_size(),new Vector2(16,8))
const nested=textureRegion(tile,box(0,0,16,8))
assert.equal(nested.image,texture)
assert.deepEqual(nested.rect,[16/64,4/32,16/64,8/32])
assert.throws(()=>{atlas.atlas=tile},/Cyclic atlas/)
let refreshed=0
tile.changed.connect(()=>refreshed++)
atlas.set_filter_clip(true)
assert.equal(refreshed,1)
const trim=textureRegion(atlas,box(0,0,80,44),undefined,true,false)
assert.deepEqual([trim.x,trim.y,trim.w,trim.h],[12,6,64,32])
assert.deepEqual(trim.rect,[40/64,4/32,-32/64,16/32])
assert.equal(textureRegion(atlas,box(0,0,1,1),box(0,0,1,1)),undefined)

for(const type of ['Sprite3D','Sprite2D']){
  const node=make(type),events=[]
  node.frame_changed.connect(()=>events.push(node.frame))
  node.texture_changed.connect(()=>events.push('image'))
  node.texture=texture
  node.set_texture(texture)
  node.set_hframes(4)
  node.set_vframes(2)
  node.frame_coords=new Vector2i(2,1)
  node.frame=6
  node.hframes=3
  assert.equal(node.frame,5)
  assert.deepEqual(node.get_frame_coords(),new Vector2i(2,1))
  node.hframes=2
  assert.equal(node.frame,0)
  node.set_region_enabled(true)
  node.set_region_rect(box(8,4,32,16))
  node.set_frame(3)
  assert.deepEqual(frameRegion(node,texture),box(24,12,16,8))
  assert.deepEqual(events,['image',6,3])
  assert.deepEqual(type==='Sprite3D'?node.get_item_rect():node.get_rect(),
    type==='Sprite3D'?box(-16,-8,32,16):box(-8,-4,16,8))
}

const sprite=Object.assign(make('Sprite3D'),{texture:atlas,centered:false,pixel_size:.25,offset:new Vector2(2,5)})
root.add_child(sprite)
const bounds=()=>{const {position:p,size:s}=sprite.get_aabb();return [p.x,p.y,p.z,s.x,s.y,s.z].map(v=>v||0)}
assert.deepEqual(bounds(),[1,2,0,8,4,0])
sprite.axis=0
assert.deepEqual(bounds(),[0,2,-9,0,4,8])
sprite.axis=1
assert.deepEqual(bounds(),[1,0,-6,8,0,4])
sprite.set_billboard_mode(1)
assert.deepEqual(bounds(),[-9,-9,-9,18,18,18])
sprite.axis=2
sprite.billboard=2
assert.deepEqual(bounds(),[-9,2,-9,18,4,18])
sprite.set_draw_flag(2,false)
sprite.set_alpha_cut_mode(1)
sprite.set_texture_filter(0)
sprite.set_flip_v(true)
const paint=sprite.$spriteDraw()
assert.deepEqual(paint.rect,[8/64,20/32,32/64,-16/32])
assert.equal(paint.material.cull_mode,0)
assert.equal(paint.material.transparency,2)
assert.equal(paint.material.albedo_texture,texture)
assert.equal(standard(paint.material,false,false).alpha,false)
assert.equal(sprite.$spriteDraw().surface,paint.surface)
sprite.transparent=false
assert.equal(sprite.$spriteDraw().material.transparency,0)
sprite.texture=null
assert.equal(sprite.$spriteDraw(),undefined)

const clips=make('SpriteFrames')
clips.add_frame('default',tile)
clips.add_frame('default',atlas,2)
clips.add_frame('default',null)
clips.set_animation_speed('default',4)
clips.set_animation_loop_mode('default',0)
const actor=make('AnimatedSprite3D'),hud=make('AnimatedSprite2D')
const states=new Map()
for(const node of [actor,hud]){
  const events=[]
  states.set(node,events)
  node.sprite_frames_changed.connect(()=>events.push('frames'))
  node.frame_changed.connect(()=>events.push(node.frame))
  node.animation_finished.connect(()=>events.push('done'))
  node.sprite_frames=clips
  node.autoplay='default'
  root.add_child(node)
  assert.equal(node.is_playing(),true)
}
game.step(.25)
assert.equal(actor.frame,0)
game.step(.125)
assert.equal(actor.frame,1)
assert.equal(actor.$spriteTexture(),atlas)
assert.deepEqual(actor.$spriteDraw().rect,[8/64,4/32,32/64,16/32])
assert.equal(hud.$spriteTexture(),atlas)
for(let i=0;i<4;i++)game.step(.125)
assert.equal(actor.frame,2)
assert.equal(actor.$spriteDraw(),undefined)
game.step(.25)
for(const node of [actor,hud]){
  assert.equal(node.is_playing(),false)
  assert.deepEqual(states.get(node),['frames',1,2,'done'])
  node.stop()
  node.play_backwards()
  assert.equal(node.get_playing_speed(),-1)
  assert.equal(node.frame,2)
}
clips.remove_frame('default',2)
assert.equal(actor.frame,1)
assert.equal(hud.frame,1)
const duplicate=clips.duplicate(true)
assert.notEqual(duplicate.get_frame_texture('default',1),atlas)
duplicate.clear('default')
assert.equal(clips.get_frame_count('default'),2)
actor.modulate=new Color(.5,1,1)
const child=Object.assign(make('Sprite3D'),{texture,modulate:new Color(.5,1,1)})
actor.add_child(child)
assert.ok(Math.abs(child.$spriteDraw().tint.r-63/255)<1e-6)
console.log('PASS spatial sprite sheets, atlas margins, orientation, cutout, shared clocks and live texture changes')

if(!process.argv[2]){
  const home=fileURLToPath(new URL('../',import.meta.url))
  const check=async(lineage,renderer='webgl3d')=>{
    const contents=renderer==='webgl3d'?
      "export {SpatialGame} from './dist/spatial/runtime.js';export {SpatialRenderer} from './dist/spatial/renderer.js'":
      "export {WholeSprite2D} from './dist/sprite.js'"
    const plan={features:[],lineage,actions:{},project:{},scenes:{}}
    const result=await build({stdin:{contents,resolveDir:home},absWorkingDir:home,bundle:true,treeShaking:true,
      minify:true,format:'esm',write:false,metafile:true,define:defines(home,plan,'browser',renderer)})
    const inputs=Object.values(result.metafile.outputs)[0].inputs
    assert.equal(!!inputs['dist/sprite-playback.js'],!!lineage.AnimatedSprite3D)
    assert.equal(!!inputs['dist/sprite-sheet.js'],!!lineage.Sprite3D)
    assert.equal(!!inputs['dist/spatial/atlas.js'],!!lineage.AtlasTexture)
  }
  await check({})
  await check({Sprite3D:[]})
  await check({AnimatedSprite3D:[],SpriteFrames:[],AtlasTexture:[]})
  await check({},'canvas2d')
  console.log('PASS sprite sheet, playback and atlas modules are removed independently in browser builds')
}else{
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const replay=createGame().startGame()
  const binary=replay.load('res://book.res')
  assert.equal(binary.get_frame_count('walk'),2)
  assert.equal(binary.get_frame_duration('walk',1),2)
  assert.equal(binary.get_frame_texture('walk',1).get_width(),24)
  assert.equal(binary.get_frame_texture('appear',0),null)
  for(const delta of expected.deltas)replay.step(delta)
  const actual=replay.tree.current_scene.trace
  assert.equal(actual.length,expected.trace.length,JSON.stringify({actual,expected}))
  for(const [i,value] of expected.trace.entries()){
    if(typeof value==='number')assert.ok(Math.abs(actual[i]-value)<2e-5,`trace[${i}] ${actual[i]} != ${value}`)
    else assert.equal(actual[i],value,'trace['+i+']')
  }
  console.log('PASS',actual.length,'sprite values and ordered signals vs Godot 4.8 over',expected.deltas.length,'frames')
}
