// A manually stepped Godot reference and a separately linked JS export.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'

const work=resolve(process.argv[2]),dist=resolve(process.env.GDMINI_DIST??'dist')
const expected=JSON.parse(readFileSync(resolve(work,'motion-project/native.json'),'utf8'))
const entry=resolve(work,'probe.mjs')
await build({bundle:true,minify:true,platform:'neutral',format:'esm',target:'es2020',outfile:entry,
  alias:{'@gdmini/engine2d':resolve(dist,'index.js')},
  stdin:{resolveDir:work,contents:[
    'export * from "./generated.mjs"',
    'export * from '+JSON.stringify(resolve(dist,'animation.js')),
    'export * from '+JSON.stringify(resolve(dist,'animation-player.js')),
    'export {PropertyChannel} from '+JSON.stringify(resolve(dist,'property.js')),
    'export {Resource,Vector2} from "@gdmini/engine2d"'].join(';')}})
const api=await import(pathToFileURL(entry))
const voices=[]
const backend={play(asset,options,ended){
  const voice={...options,asset,stopped:false,ended:false,
    position(){return this.offset},
    mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
    stop(){this.stopped=true},
    finish(){this.ended=true;ended()}}
  voices.push(voice)
  return voice
}}
const game=api.createGame(undefined,undefined,undefined,backend)
const scene=game.tree.current_scene
const player=scene.get_node('Clock'),card=scene.get_node('Card'),music=scene.get_node('Music')
const actual=[]
function capture(label){
  actual.push([label,card.position.x,card.texture?.resource_path??null,scene.count,player.is_playing()])
}
function step(label,seconds){player.advance(seconds);capture(label)}
player.play('demo')
step('init',0)
step('start',.15)
step('one',.1)
assert.equal(voices.length,1)
assert.ok(Math.abs(voices[0].offset-.1)<1e-6)
assert.equal(music.stream,null)
step('texture',.125)
player.pause()
capture('paused')
player.play()
step('two',.125)
player.seek(.75,true,true)
capture('pose_only')
player.seek(.25,true)
capture('seek')
step('multi',.625)
step('finish',.125)
player.play_backwards('demo')
step('reverse',.58)
player.stop()
capture('stop')
player.play('repeat')
step('repeat',.95)
step('wrap',.16)
scene.count=0
player.seek(.55,true)
capture('seek_forward')
player.seek(.34,true)
capture('seek_backward')
player.seek(.05,true,true)
capture('seek_pose')
assert.equal(expected.length,actual.length)
let error=0
for(const [i,row] of actual.entries()){
  const native=expected[i]
  error=Math.max(error,Math.abs(row[1]-native[1]))
  assert.deepEqual([row[0],...row.slice(2)],[native[0],...native.slice(2)],JSON.stringify([row,native]))
}
assert.ok(error<3e-5,'bezier error '+error)

const clip=player.get_animation('demo')
const before=[card.texture,card.position.x,scene.count,voices.length]
const pose=api.samplePose(clip,.4)
assert.deepEqual([...pose.keys()],['%Card:position:x','Card:texture'])
assert.equal(pose.get('Card:texture').resource_path,'res://b.png')
assert.deepEqual([card.texture,card.position.x,scene.count,voices.length],before)
api.bindAnimationProperty(scene,'Card:position:x').write(17)
assert.equal(card.position.x,17)
api.dispatchAnimationEvents(scene,clip,.49,.51,{immediate:true})
assert.equal(scene.count,before[2]*10+3)
api.dispatchAnimationEvents(scene,clip,.51,.61,{immediate:true})
assert.equal(scene.count,before[2]*10+3)
const channel=new api.PropertyChannel(music,'parameters/switch_to_clip')
assert.equal(channel.read(),'')
const owner=new api.Resource()
owner.shape=Object.assign(new api.Resource(),{size:new api.Vector2(1,2)})
const edge=new api.PropertyChannel(owner,'shape:size:y')
const old=owner.shape
owner.shape=Object.assign(new api.Resource(),{size:new api.Vector2(7,8)})
edge.write(9)
assert.equal(old.size.y,2)
assert.deepEqual([owner.shape.size.x,owner.shape.size.y],[7,9])
for(const key of ['constructor','shape:prototype','shape:size:__proto__','shape::size'])
  assert.throws(()=>new api.PropertyChannel(owner,key))
for(const voice of voices){voice.offset=.4}
game.tree.process(.01)
assert.ok(voices.every(v=>v.stopped))
console.log('Animation event slices:',actual.length,'Bezier max error:',error,'audio keys:',voices.length)
