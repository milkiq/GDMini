// Execute the actual minified payloads, never reimplement fixture logic here.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'

const base=process.argv[2]
const read=name=>import(pathToFileURL(path.join(base,name,'payload/game.mjs')).href)
const details={}
const relay=await read('relay')
const first=relay.createGame(),other=relay.createGame()
const session=first.tree.singleton('Session')
const start=first.tree.current_scene
assert.equal(start.get_node('/root/Session'),session)
assert.notEqual(session,other.tree.singleton('Session'))
assert.notEqual(first.tree.resources.scene('res://unit/unit.tscn'),other.tree.resources.scene('res://unit/unit.tscn'))
assert(first.tree.resources.has_cached('res://unit/unit.tscn'))
assert(!first.tree.resources.has_cached('res://interval.tscn'))
const original=start.get_node('West')
assert.equal(original.weight,5)
assert.equal(original.pace,3)
for(let i=0;i<7;i++)first.frame(1/60)
assert.equal(first.tree.singleton('Session'),session)
assert.equal(session.changes,2)
assert.equal(session.visits,2)
assert.equal(session.score,20)
assert.equal(other.tree.singleton('Session').score,10)
assert.equal(other.tree.current_scene.phase,0)
assert.equal(other.tree.current_scene.get_child_count(),2)
assert.notEqual(first.tree.current_scene,start)
assert.notEqual(first.tree.current_scene.get_node('West'),original)
assert(!original.is_inside_tree())
assert(first.tree.resources.has_cached('res://interval.tscn'))
details.reentry=[session.visits,session.score,other.tree.singleton('Session').score]

for(const key of ['gallery','moved']){
  const mod=await read(key)
  assert.equal(mod.assets.length,1)
  const a=mod.createGame(),b=mod.createGame()
  const l=a.tree.resources,scene=a.tree.current_scene
  const card=key==='gallery'?'res://cards/card.tscn':'res://album/new.tscn'
  assert.equal(l.load('uid://bgk8agqbuada8'),l.load(card))
  assert.equal(scene.template,l.load(card))
  assert.notEqual(scene.template,b.tree.current_scene.template)
  assert.equal(scene.icon.texture,scene.copy.texture)
  assert.notEqual(scene.icon.texture,b.tree.current_scene.icon.texture)
  a.tree.input.key(32,32,true)
  a.frame(1/60);b.frame(1/60)
  assert.equal(scene.icon.position.x,40)
  assert.equal(b.tree.current_scene.icon.position.x,36)
  a.tree.input.key(32,32,false)
  for(let i=0;i<5;i++)a.frame(1/60)
  assert.equal(a.tree.singleton('Book').opened,2)
  assert.equal(a.tree.singleton('Book').closed,1)
  assert.notEqual(a.tree.current_scene,scene)
  assert.equal(a.tree.current_scene.template,l.load(card))
  assert.equal(a.tree.current_scene.icon.texture,l.load('res://cards/ink.png'))
  details[key]=[a.tree.singleton('Book').opened,scene.template.resource_path]
}

const lazy=await read('lazy')
assert.equal(lazy.assets.length,0)
const calls=[]
let offline=true
const game=lazy.createGame(undefined,async name=>{calls.push(name);if(offline)throw Error('asset unavailable')})
const load=game.tree.resources
const late='res://sample.tscn'
const previous=game.tree.current_scene
assert.throws(()=>game.tree.change_scene_to_file(late),/requires preload/)
await assert.rejects(load.preload(late),/asset unavailable/)
assert(!load.has_cached(late))
assert.equal(game.tree.current_scene,previous)
offline=false
const [sc,sc2,mirror]=await Promise.all([load.preload(late),load.preload(late),load.preload('res://mirror.png')])
assert.equal(sc,sc2)
assert.equal(calls.length,2)
assert.equal(calls[0],calls[1])
assert(load.has_cached('res://shared.png'))
assert.equal(game.tree.change_scene_to_file(late),0)
game.tree.process(1/60)
const cards=game.tree.current_scene
assert.equal(cards.name,'Cards')
assert.equal(cards.get_node('One').texture,cards.get_node('Two').texture)
assert.notEqual(cards.get_node('One').texture,mirror)
assert.equal(cards.get_node('One').texture.asset,mirror.asset)
assert.equal(game.frame(0).length,2)
details.lazy={reads:calls.length,failures:1,distinctPayloads:new Set(calls).size}

// Host adapter smoke test. No simulator, network or real platform is implied.
let pending
const poses=[],hooks={}
const ctx=new Proxy({transform(a,b,c,d,x,y){poses.push([x,y])}},{get(o,k){return o[k]??(()=>{})}})
const tt={createCanvas:()=>({getContext:()=>ctx}),
  getSystemInfoSync:()=>({windowWidth:256,windowHeight:144,pixelRatio:2})}
for(const name of ['TouchStart','TouchEnd','TouchCancel','Hide','Show'])tt['on'+name]=f=>hooks[name]=f
const body=await readFile(path.join(base,'virtual/payload/game.js'),'utf8')
vm.runInNewContext(body,{tt,requestAnimationFrame:f=>pending=f},{timeout:3000})
await new Promise(resolve=>setImmediate(resolve))
const touch={changedTouches:[{identifier:1,clientX:64,clientY:72}]}
pending(0);hooks.TouchStart(touch);pending(1000/60);hooks.TouchCancel(touch);pending(2000/60)
assert.deepEqual(poses,[[64,72],[96,72],[64,72]])
details.douyin_stub=poses
console.log(JSON.stringify(details))
