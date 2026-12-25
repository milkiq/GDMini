// Run actual minified module and mini-game exports. This is a host contract,
// not a claim about the developer tool or a physical phone.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const base=process.argv[2]
const read=name=>import(pathToFileURL(path.join(base,name,'payload/game.mjs')).href)
const details={}
const aim=await read('aim')
const game=aim.createGame(),other=aim.createGame()
const lens=game.tree.root.get_node('Rig/Lens')
assert.notEqual(game.viewport,other.viewport)
assert.equal(game.viewport.camera,lens)
assert.equal(game.viewport.size.x,256)
assert.equal(game.viewport.size.y,144)
assert.deepEqual(game.frame(0).map(c=>c.transform.slice(4)),[[152,88],[16,16]])
lens.enabled=false
assert.deepEqual(game.frame(0).map(c=>c.transform.slice(4)),[[144,80],[16,16]])
assert.deepEqual(other.frame(0).map(c=>c.transform.slice(4)),[[152,88],[16,16]])
details.perGameCamera=true
const layout=await read('layout')
assert.equal(layout.config.aspect,'ignore')
const rects=layout.createGame().frame(0)
assert.deepEqual(rects.map(r=>r.clip),[[40,24,160,100],[136,40,64,72],[136,40,64,72],[136,40,64,72]])
details.clips=rects.map(r=>r.clip)
const sample=await read('sampling')
assert.equal(sample.assets.length,1)
assert.equal(sample.config.sampling,'nearest')
assert.deepEqual(sample.createGame().frame(0).map(c=>c.sampling),['nearest','nearest','linear'])

async function mini(name){
  let pending,now=0,depth=0,images=0
  const hooks={},log=[]
  const ctx={
    save(){depth++},restore(){assert(depth>0);depth--},
    drawImage(_image,x,y){log.push(['image',this.imageSmoothingEnabled,x,y])}
  }
  for(const key of ['transform','setTransform','fillRect','rect','beginPath','moveTo','lineTo','closePath','clip','fill'])
    ctx[key]=(...a)=>log.push([key,...a])
  const canvas={getContext(type){assert.equal(type,'2d');return ctx}}
  const system={windowWidth:640,windowHeight:288,pixelRatio:1.5}
  const tt={createCanvas:()=>canvas,getSystemInfoSync:()=>system,
    createImage(){images++;return {set src(v){assert(v.endsWith('.png'));queueMicrotask(()=>this.onload())}}}}
  for(const key of ['TouchStart','TouchEnd','TouchCancel','Hide','Show','WindowResize'])tt['on'+key]=f=>hooks[key]=f
  const body=await readFile(path.join(base,name+'-douyin/payload/game.js'),'utf8')
  vm.runInNewContext(body,{tt,requestAnimationFrame:f=>pending=f},{timeout:3000})
  await new Promise(resolve=>setImmediate(resolve))
  function step(){
    log.length=0
    assert.equal(typeof pending,'function')
    pending(now);now+=1000/60
    assert.equal(depth,0)
    return key=>log.filter(row=>row[0]===key).map(row=>row.slice(1))
  }
  function send(type,x,y,id=5){
    hooks['Touch'+type]({changedTouches:[{identifier:id,clientX:x,clientY:y}]})
  }
  return {hooks,canvas,step,send,system,images}
}

const {hooks,canvas,step,send,system}=await mini('aim')
const poses=[]
function checkPose(target,hud,expectedView){
  const snapshot=step()
  const pose=snapshot('transform').map(m=>m.slice(4))
  assert.deepEqual(pose,[target,[hud,16]])
  assert.deepEqual(snapshot('setTransform')[1],expectedView)
  poses.push(pose)
}
const wide=[3,0,0,3,96,0],tall=[2,0,0,2,0,176]
assert.deepEqual([canvas.width,canvas.height],[960,432])
checkPose([152,88],16,wide)
send('Start',368,176)
checkPose([152,88],24,wide)
send('End',368,176)
checkPose([104,72],24,wide)
Object.assign(system,{windowWidth:256,windowHeight:320,pixelRatio:2})
hooks.WindowResize(system)
assert.deepEqual([canvas.width,canvas.height],[512,640])
send('Start',72,160)
checkPose([104,72],32,tall)
send('End',72,160)
for(const [x,y] of [[136,160],[104,176],[104,16]]){
  send('Start',x,y);send('End',x,y)
  checkPose([104,72],32,tall)
}
send('Start',104,160)
hooks.Hide()
assert.equal(step()('transform').length,0)
hooks.Show()
send('End',104,160)
checkPose([104,72],40,tall)
details.douyinStub={poses,surfaces:[[960,432],[512,640]],pauseResume:true}

// A cancellation may arrive without client coordinates or even a list of
// changed touches. The last valid contact must be released exactly once.
for(const event of [{},{changedTouches:[{identifier:5}]}]){
  const lost=await mini('aim')
  lost.step()
  lost.send('Start',368,176)
  lost.hooks.TouchCancel(event)
  assert.deepEqual(lost.step()('transform').map(m=>m.slice(4)),[[104,72],[24,16]])
}
details.douyinStub.cancellation=true

// The Douyin IDE can dispatch start, start, end with the same identifier.
// Count hit-indicator motion, not the number of host calls. No time debounce:
// simultaneous fingers must work, and a released ID can be used immediately.
{
  const raw=await mini('aim')
  raw.step()
  const flag=()=>raw.step()('transform').map(m=>m.slice(4))[1]
  raw.send('Start',368,176,1)
  raw.send('Start',368,176,1)
  assert.deepEqual(flag(),[24,16])
  raw.send('Start',368,176,2)
  assert.deepEqual(flag(),[32,16])
  for(const id of [1,2])raw.send('End',368,176,id)
  raw.send('Start',272,144,1)
  raw.send('End',272,144,1)
  raw.send('Start',272,144,1)
  raw.send('Cancel',272,144,1)
  assert.deepEqual(flag(),[48,16])
  raw.send('Start',272,144,1)
  assert.deepEqual(flag(),[56,16])
  details.douyinStub.duplicateContact=true
}

const filters=await mini('sampling')
assert.equal(filters.images,1)
const initial=filters.step()('image')
assert.deepEqual(initial.map(i=>i[0]),[false,false,true])
for(let i=0;i<3;i++){
  filters.send('Start',320,144);filters.send('Cancel',320,144)
}
const last=filters.step()('image')
assert.deepEqual(last.map(i=>i[0]),[false,true,true])
details.sampling={initial,last,decodes:filters.images}
const gui=await mini('panels')
const first=gui.step()('rect')
assert.deepEqual(first[0],[0,0,256,144])
assert.equal(first.length,4)
assert(first.slice(1).every(r=>r.join(',')==='72,40,112,64'))
for(let i=0;i<3;i++){
  gui.send('Start',384,144)
  gui.send('End',480,160)
  gui.step()
}
assert.deepEqual(gui.step()('rect'),[[0,0,256,144]])
details.guiClip=true
const stretch=await mini('layout')
stretch.hooks.WindowResize({windowWidth:512,windowHeight:432,pixelRatio:1})
assert.deepEqual(stretch.step()('setTransform')[1],[2,0,0,3,0,0])
details.anisotropic=true
console.log(JSON.stringify(details))
