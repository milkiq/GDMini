// Replay the stock observer's exact process deltas, not the nominal refresh
// period. This isolates engine semantics from the scheduler or host jitter.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

const [modulePath,...recordings]=process.argv.slice(2)
const api=await import(pathToFileURL(modulePath))
const {actions,steps}=JSON.parse(fs.readFileSync(new URL('sprites_steps.json',import.meta.url)))
const runs=[]

function run(recording){
  const expected=JSON.parse(fs.readFileSync(recording,'utf8'))
  assert.equal(expected.length,steps+1)
  const stage=api.instantiateScene(),root=api.entryNode(stage)
  const [major,minor,idle,strip]=['Major','Minor','Idle','Strip'].map(name=>root.get_node(name))
  // Godot JSON prints both signed zeros as 0.0; do not round any other number.
  const state=n=>{
    const speed=n.get_playing_speed()
    return [n.animation,n.frame,n.frame_progress,speed===0?0:speed,n.is_playing()]
  }
  let events=[],count=0,follow=false,game
  for(const n of [major,minor])
    for(const signal of ['animation_changed','animation_finished','animation_looped','frame_changed','sprite_frames_changed'])
      n[signal].connect(()=>{
        events.push([n.name,signal,state(n)])
        if(follow&&n===major&&signal==='animation_finished')major.play('walk',2)
      })
  strip.frame_changed.connect(()=>events.push(['Strip','frame_changed',strip.frame]))
  // The atlas, the frames table and the raw PNG are separate Resources.
  const book=major.sprite_frames
  const source=book.get_frame_texture('walk',2)
  assert.deepEqual(source.source,[16,0,8,8])
  assert.equal(root.get_node('Nested').texture,source.atlas)
  assert.equal(strip.texture,source.atlas.atlas)
  assert.equal(book.get_frame_texture('walk',0),book.get_frame_texture('once',2))
  assert.notEqual(book,api.entryNode(api.instantiateScene()).get_node('Major').sprite_frames)
  for(let i=0;i<=steps;i++){
    const [op,key,arg,b]=actions[i]??[]
    if(i===1)game=api.createGame(stage)
    switch(op){
      case undefined:break
      case 'pause':major.pause();break
      case 'resume':major.play();break
      case 'reverse':major.play_backwards(key);break
      case 'speed':major.speed_scale=key;break
      case 'seek':major.set_frame_and_progress(key,arg);break
      case 'play':major.play(key,arg);break
      case 'restart':major.play(key);break
      case 'rate':book.set_animation_speed(key,arg);break
      case 'stop':major.stop();break
      case 'duration':book.set_frame(key,arg,book.get_frame_texture(key,arg),b);break
      case 'animation':major.animation=key;break
      case 'frame':major.frame=key;break
      case 'animate_on_finish':follow=true;break
      case 'set_strip':strip.frame=key;break
      case 'set_rows':strip.vframes=key;break
      case 'set_columns':strip.hframes=key;break
      default:throw Error('Missing input '+op)
    }
    const delta=expected[i].delta
    if(i>0){
      assert.ok(delta>0)
      game.tree.process(delta)
      assert.equal(game.tree.resources.load('res://book.tres'),book)
      assert.equal(game.tree.resources.load('res://crop.tres','Texture2D'),source.atlas)
    }
    const {position:p,size:s}=strip.get_rect()
    const got={tick:i,delta,actors:[major,minor,idle].map(state),
      shared:major.sprite_frames===minor.sprite_frames,
      strip:[strip.frame,strip.frame_coords.x,strip.frame_coords.y,p.x,p.y,s.x,s.y],
      script:[root.changes,root.finishes,root.length],events}
    assert.deepStrictEqual(got,expected[i])
    count+=events.length
    events=[]
  }
  return {steps,events:count}
}

for(const recording of recordings)runs.push(run(recording))
assert.ok(runs.length>0)
console.log(JSON.stringify(runs))
