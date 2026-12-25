// Exercises the published ESM payload, including its own runtime identities.
// The adapter is supplied with a small local filesystem instead of network I/O.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {packageHost} from '../../hosts/packages.mjs'
const [folder,destination]=process.argv.slice(2).map(s=>path.resolve(s))
const spec=JSON.parse(fs.readFileSync(fileURLToPath(new URL('islands.json',import.meta.url))))
const root=path.join(folder,'payload')
const mod=await import(pathToFileURL(path.join(root,'game.mjs')))
const {packageManifest,bootPackages,createGame,Vector2,InputEventScreenTouch}=mod
const split=Object.keys(packageManifest.packages).length>1
const turn=()=>new Promise(resolve=>setImmediate(resolve))
async function exercise(rate,fault){
  const images=new Set(),buffers=new Set(),reads=[],mounts=[],seen=[]
  let offline=fault,corrupt=false,playCount=0,dispatch,frame,warn
  const adapter={
    loadImage:async(key,source)=>{
      assert.ok(fs.existsSync(path.join(root,source)))
      assert(!images.has(key))
      images.add(key)
    },
    releaseImage:key=>images.delete(key),
    audio:{
      async load(key,source,bytes){
        assert.equal(fs.statSync(path.join(root,source)).size,bytes.byteLength)
        assert(!buffers.has(key))
        buffers.add(key)
      },
      release:key=>buffers.delete(key),
      play(key,opts,ended){
        assert(buffers.has(key))
        playCount++
        queueMicrotask(ended)
        return {position:()=>0,mix(){},stop(){}}
      }
    },
    mapping:()=>({width:768,height:432,renderWidth:768,renderHeight:432}),
    onMemoryWarning:fn=>{warn=fn},
    present:commands=>{assert(commands.length>0)},
    start:(tick,input,handler)=>{frame=tick;dispatch=handler}
  }
  const sdk={
    loadSubpackage({name,success,fail}){
      mounts.push(name)
      setImmediate(()=>offline?fail({errMsg:'offline'}):success({}))
    },
    getFileSystemManager:()=>({readFile({filePath,success,fail}){
      assert(!filePath.includes('..')&&!path.isAbsolute(filePath))
      reads.push(filePath)
      if(filePath.startsWith('packs/'))assert(mounts.length)
      setImmediate(()=>{
        try{
          const bytes=fs.readFileSync(path.join(root,filePath))
          if(corrupt&&filePath.startsWith('packs/'))bytes[0]^=1
          success({data:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)})
        }catch(error){fail(error)}
      })
    }})
  }
  const {game,packages}=await bootPackages(adapter,packageHost(adapter,sdk),packageManifest,createGame)
  const tree=game.tree,voyage=tree.singleton('Voyage')
  const tick=async()=>{await turn();frame(1/rate)}
  const tap=([x,y])=>{for(const pressed of [true,false])dispatch(new InputEventScreenTouch(new Vector2(x,y),1,pressed))}
  async function until(ready,label){
    for(let i=0;i<100;i++){
      await tick()
      if(ready())return
    }
    throw Error('Missing '+label+' '+JSON.stringify(packages.snapshot()))
  }
  const baseline=[images.size,buffers.size]
  const start=[...reads]
  const mainCount=packageManifest.packages.main.assets.length
  assert.equal(start.length,mainCount)
  assert(!start.some(p=>p.startsWith('packs/')))
  const faults=[]
  for(const step of spec.events){
    if(step.name==='reef-arrival'&&split){
      assert.deepEqual(reads,start)
      assert.deepEqual(mounts,[])
      if(fault){
        const old=tree.current_scene
        for(const kind of ['offline','corrupt']){
          tap(step.tap)
          await until(()=>old.failed,kind)
          assert.equal(tree.current_scene,old)
          assert.equal(old.get_node('Sail').text,'Retry')
          assert.deepEqual([images.size,buffers.size],baseline)
          assert.equal(voyage.crossings,0)
          faults.push({kind,error:packages.snapshot().reef.error,stillInPort:true})
          if(offline){
            tap([504,383]);await tick()
            assert.equal(old.hops,0)
            assert.equal(old.get_node('Skiff').position.x,144)
            offline=false
            corrupt=true
          }
        }
        corrupt=false
      }
    }
    if(step.tap)tap(step.tap)
    await until(()=>tree.current_scene?.name===step.scene,step.name)
    const scene=tree.current_scene,boat=scene.get_node('Skiff')
    if(split&&step.scene==='Lagoon'){
      warn()
      await tick()
      assert(packages.ready('reef'))
      assert.equal(packages.snapshot().reef.users,1)
    }
    seen.push({name:step.name,scene:scene.name,hops:scene.hops,stars:voyage.stars,crossings:voyage.crossings,
      skiff:[boat.position.x,boat.position.y],beacon:scene.get_node('Beacon').visible,
      tip:scene.get_node('Tip').text,tiles:scene.get_node('Water').get_used_cells().length})
  }
  assert.equal(playCount,1)
  assert.equal(voyage.stars,2)
  assert.deepEqual([images.size,buffers.size],baseline)
  const after=packages.snapshot()
  if(split){
    assert.equal(after.reef.phase,'idle')
    assert.equal(after.reef.users,0)
    assert.equal(mounts.length,fault?3:1)
  }
  packages.dispose()
  assert.equal(images.size+buffers.size,0)
  return {rate,events:seen,faults,mainReads:start,reads,mounts,after,playCount}
}
const results=[]
for(const rate of [8,60,120])results.push(await exercise(rate,false))
if(split)results.push(await exercise(60,true))
for(const run of results)assert.deepEqual(run.events,results[0].events)
fs.writeFileSync(destination,JSON.stringify(results,null,2)+'\n')
console.log('ESM',results.length,'runs',results[0].events.length,'events',results.at(-1).faults)
