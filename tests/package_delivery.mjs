// Run both generated modules with an actual asynchronous transport. Delay one
// physical mount to verify the game cannot observe a partially readable scene.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {crc32} from 'node:zlib'

const [directory,profile]=process.argv.slice(2)
const root=resolve(directory)
const spatial=profile==='spatial'
const gameModule=await import(pathToFileURL(resolve(root,'game.mjs')))
const {PackageManager,packageManifest,createGame}=gameModule
const deferred=spatial?'res://later.tscn':'res://reef/lagoon.tscn'
const group=packageManifest.resources[deferred]
assert.match(group,/^gmauto_/)
const mounts=[],reads=[]
let resume
const gate=new Promise(done=>{resume=done})
const parts=packageManifest.packages[group].mounts??[group]
const manager=new PackageManager(packageManifest,{
  async mount(name){
    mounts.push(name)
    if(name===parts[parts.length-1])await gate
  },
  async load(key,asset){
    reads.push(key)
    const bytes=await readFile(resolve(root,asset.path))
    assert.equal(bytes.length,asset.bytes)
    assert.equal(crc32(bytes),asset.crc32)
    if(asset.kind==='data')return JSON.parse(bytes)
  },
  release(){}
})
const turn=()=>new Promise(done=>setImmediate(done))
try{
  await manager.start()
  assert.deepEqual(mounts.sort(),[...(packageManifest.startup??[])].sort())
  assert.equal(manager.ready(group),false)
  const lateFiles=packageManifest.packages[group].assets
  assert.ok(lateFiles.length>0&&!reads.some(k=>lateFiles.includes(k)))
  const game=spatial?createGame({packages:manager}):createGame(undefined,undefined,undefined,undefined,manager)
  if(spatial)game.startGame()
  const stage=game.tree.current_scene
  if(spatial){
    assert.throws(()=>game.load(deferred),{resource:deferred,asset:group})
    for(let i=0;i<4;i++)game.step(1/60)
    assert.equal(manager.snapshot()[group].phase,'idle')
    game.step(1/60)
  }else{
    stage.hop();stage.hop();stage.hop();stage.sail()
  }
  for(let i=0;i<4;i++)await turn()
  assert.equal(manager.snapshot()[group].phase,'mounting')
  assert.ok(!reads.some(k=>lateFiles.includes(k)))
  if(spatial){
    assert.equal(game.globals.ResourceLoader.load_threaded_get_status(deferred),1)
    assert.equal(stage.get_child_count(),2)
  }
  resume()
  const ticket=manager.request(group)
  await ticket.ready
  await turn()
  for(let i=0;i<5;i++){
    if(spatial)game.step(1/60)
    else{game.frame(1/60);manager.endFrame()}
  }
  ticket.release()
  manager.endFrame()
  for(const name of parts)assert.equal(mounts.filter(n=>n===name).length,1)
  for(const key of lateFiles)assert.equal(reads.filter(k=>k===key).length,1)
  assert.equal(manager.ready(group),true)
  if(spatial){
    assert.equal(game.tree.current_scene.name,'Later')
    assert.equal(game.tree.current_scene.get_node('Sprite').texture.get_width(),144)
    const box=game.tree.current_scene.get_node('Box').mesh
    assert.equal(box.get_surfaces()[0][0].length,72)
    assert.equal(box.get_surfaces()[0][12].length,36)
    assert.equal(game.globals.ResourceLoader.load_threaded_get_status(deferred),0)
    assert.equal(game.tree.change_scene_to_file('res://first.tscn'),0)
    game.step(1/60)
    assert.equal(game.tree.current_scene.name,'First')
    assert.equal(manager.ready(group),false)
  }else assert.equal(game.tree.current_scene.name,'Lagoon')
  console.log('PASS',profile,'compiler → async request → gate → mounted scene,',lateFiles.length,'late files')
}finally{resume();manager.dispose()}
