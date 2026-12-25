// Play the exported module through its public host, window and input APIs.
// No calls into the game's scripts and no script or scene substitutions.
import {existsSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {dirname,resolve,relative,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {packageHost} from '../hosts/packages.mjs'

const [, ,modulePath,resultPath,planPath]=process.argv
const load=path=>JSON.parse(readFileSync(path,'utf8'))
const cfg=load(planPath&&!planPath.startsWith('--')?planPath:new URL('./p6_application_motion.json',import.meta.url))
const payload=dirname(resolve(modulePath)),linked=resolve(payload,'../report/linked.json')
const [width,height]=cfg.viewport
const events=[],diagnostics=[],mounts=[]
const result={status:'starting',events,diagnostics,mounts,advances:0,commands:0}
function save(status){
  result.status=status
  writeFileSync(resultPath,JSON.stringify(result,null,2)+'\n')
}
function asset(path){
  const file=resolve(payload,path),name=relative(payload,file)
  if(!name||name.startsWith('..')||isAbsolute(name)||!statSync(file).size)throw Error('Invalid payload file '+path)
  return file
}

// Drive a silent clock using exported stream durations, not wall time. No
// audio context, decoding or GPU is needed for this behaviour comparison.
function media(){
  const clips=existsSync(linked)?Object.values(load(linked).catalog??{}):[]
  const durations=new Map(clips.filter(c=>c.asset&&c.duration>0).map(c=>[c.asset,c.duration]))
  const ready=new Set(),voices=new Set()
  result.silent_voices=0
  const audio={
    async load(key,path=key){asset(path);ready.add(key)},
    release(key){ready.delete(key)},
    play(key,options,ended){
      if(!ready.has(key))throw Error('Audio not ready '+key)
      const duration=durations.get(key)
      if(!duration)throw Error('Missing stream duration for '+key+' in '+linked)
      result.silent_voices++
      let time=options.offset,pitch=options.pitch
      const voice={
        position:()=>time,
        stop(){voices.delete(voice)},
        mix(_gain,_pan,rate){pitch=rate},
        advance(dt){
          time+=dt*pitch
          if(time<duration)return
          const start=options.loopOffset??0
          if(options.loop&&start<duration)time=start+(time-start)%(duration-start)
          else{voice.stop();ended()}
        }
      }
      voices.add(voice)
      return voice
    }
  }
  return {audio,async loadImage(key,path=key){asset(path)},
    step(dt){for(const voice of [...voices])voice.advance(dt)}}
}
async function boot(api,host){
  let packages
  if(api.packageManifest){
    const sdk={
      loadSubpackage({name,success}){mounts.push(name);success({})},
      getFileSystemManager:()=>({
        readFile({filePath,success}){success({data:readFileSync(asset(filePath))})}
      })
    }
    packages=new api.PackageManager(api.packageManifest,packageHost(host,sdk))
    await packages.start()
  }else{
    await Promise.all(api.assets.map(key=>host.loadImage(key)))
    await Promise.all(api.audioAssets.map(key=>host.audio.load(key)))
  }
  const display={width,height,onScriptError(issue){diagnostics.push(issue)}}
  const game=api.createGame(undefined,host.loadImage,display,host.audio,packages)
  return {game,packages}
}

// Bundles minify constructor names. Check observable interfaces instead.
const kinds={
  Control:n=>typeof n.get_global_transform_with_canvas==='function'&&n.size&&'mouse_filter' in n,
  TextureRect:n=>kinds.Control(n)&&'texture' in n,
  BaseButton:n=>kinds.Control(n)&&n.pressed?.connect&&'disabled' in n,
  CharacterBody2D:n=>typeof n.move_and_slide==='function'&&'velocity' in n,
}
function find(node,query){
  if(node.name===query.name&&kinds[query.type](node))return node
  for(const child of node.get_children()){
    const value=find(child,query)
    if(value)return value
  }
  return null
}
function ready(button){
  if(!button?.is_visible_in_tree()||!button.can_process())return false
  while(button&&!kinds.BaseButton(button))button=button.get_parent()
  return button&&!button.disabled
}
const pair=({x,y})=>[x,y]
const center=n=>n.get_global_transform_with_canvas().times(n.size.times(.5))
const limits=c=>[c.limit_left,c.limit_top,c.limit_right,c.limit_bottom]

async function run(){
  const api=await import(pathToFileURL(resolve(modulePath)))
  const host=media(),{game,packages}=await boot(api,host)
  const tree=game.tree,root=tree.root,entry=tree.current_scene
  result.physics_fps=api.config.fps
  result.scene=api.config.entry
  result.display=pair(tree.viewport.size)
  let controls,anchor,visible=false
  const surface={mapping:()=>({width,height}),present(items){visible=items.length>0}}
  if(process.argv.includes('--touch')){
    const layout=api.config.touch_controls
    if(!api.touchControls||!layout)throw Error('Expected a version 2 touch module')
    controls=api.touchControls(surface,layout,true)
    controls.attach((e,virtual)=>tree.inputEvent(e,undefined,virtual),()=>tree.current_scene)
    const [x,y,w,h]=layout.stick.rect
    anchor=new api.Vector2(width*(x+w/2),height*(y+h/2))
    result.touch={taps:0,gestures:0,overlay_frames:0}
  }
  let keys=[],actor=null,ticks=0
  function click(button){
    const point=center(button)
    if(controls){
      if(visible||controls.begin(9,point))throw Error('Controls active over '+button.name)
      for(const down of [true,false])tree.inputEvent(new api.InputEventScreenTouch(point,9,down))
      result.touch.taps++
      return
    }
    tree.inputEvent(new api.InputEventMouseMotion(point,new api.Vector2()))
    for(const down of [true,false])tree.inputEvent(new api.InputEventMouseButton(point,1,down))
  }
  function setKeys(next){
    if(controls){
      const {radius,keys:codes}=api.config.touch_controls.stick
      const d=radius*Math.min(width,height)*.7
      if(next.length){
        if(!keys.length){
          if(!controls.begin(7,anchor))throw Error('Missing touch stick')
          result.touch.gestures++
        }
        const x=Number(next.includes(codes.right))-Number(next.includes(codes.left))
        const y=Number(next.includes(codes.down))-Number(next.includes(codes.up))
        controls.move(7,new api.Vector2(anchor.x+x*d,anchor.y+y*d))
      }else if(keys.length)controls.end(7,anchor)
      for(const key of Object.values(codes)){
        if(tree.input.is_physical_key_pressed(key)!==next.includes(key))throw Error('Incorrect virtual key '+key)
      }
      keys=next
      return
    }
    function key(code,pressed){tree.inputEvent(new api.InputEventKey(code,code,pressed))}
    for(const code of keys)if(!next.includes(code))key(code,false)
    for(const code of next)if(!keys.includes(code))key(code,true)
    keys=next
  }
  function mark(id,button){
    const row={id,ticks,keys}
    if(button)row.button={path:entry.get_path_to(button),center:pair(center(button)),size:pair(button.size)}
    const camera=root.get_camera_2d()
    if(camera)row.camera={path:entry.get_path_to(camera),center:pair(camera.get_screen_center_position()),
      position:pair(camera.global_position),zoom:pair(camera.zoom),limits:limits(camera)}
    if(actor){
      const shapes=actor.get_children().filter(n=>n.shape&&'disabled' in n)
      row.actor={path:entry.get_path_to(actor),position:pair(actor.global_position),rotation:actor.global_rotation,
        velocity:pair(actor.velocity),slides:actor.get_slide_collision_count(),
        canvas:pair(actor.get_global_transform_with_canvas().origin),
        shapes:shapes.map(n=>[n.name,n.disabled,...pair(n.global_position)])}
      row.contacts=Array.from({length:row.actor.slides},(_,i)=>{
        const hit=actor.get_slide_collision(i)
        return {point:pair(hit.get_position()),normal:pair(hit.get_normal()),depth:hit.get_depth(),
          local:hit.get_local_shape().name,shape:hit.get_collider_shape_index(),other:entry.get_path_to(hit.get_collider()),
          travel:pair(hit.get_travel()),remainder:pair(hit.get_remainder())}
      })
      tree.create_timer(0).timeout.connect(()=>{
        row.post_idle={canvas:pair(actor.get_global_transform_with_canvas().origin),
          camera:pair(root.get_camera_2d().get_screen_center_position()),
          view_origin:pair(root.get_canvas_transform().origin),fraction:tree.interpolationFraction}
      })
    }
    events.push(row)
    save('running')
  }
  function* drive(){
    while(ticks<cfg.warmup_ticks)yield
    const start=find(entry,cfg.start)
    if(!ready(start))throw Error('start-button-unavailable')
    mark('menu',start);click(start)
    const deadline=ticks+cfg.wait_limit
    while(ticks<deadline){
      yield
      actor=find(entry,cfg.actor)
      if(actor)break
    }
    if(!actor)throw Error('actor-timeout')
    mark('mounted')
    const tutorial=find(entry,cfg.continue)
    let limited=false,nextAdvance=0
    while(ticks<deadline){
      yield
      const camera=root.get_camera_2d()
      if(camera&&!limited&&limits(camera).some((x,i)=>x!==[ -1e7,-1e7,1e7,1e7 ][i])){
        mark('limits');limited=true
      }
      if(ready(tutorial))break
      if(ticks>=nextAdvance){
        const dialogue=find(root,cfg.dialogue)
        if(dialogue?.is_visible_in_tree()&&dialogue.can_process()){
          if(!result.advances)mark('dialogue',dialogue)
          click(dialogue);result.advances++
        }
        nextAdvance=ticks+cfg.advance_ticks
      }
    }
    if(!ready(tutorial))throw Error('tutorial-timeout')
    mark('tutorial',tutorial);click(tutorial)
    yield
    if(ready(tutorial))throw Error('tutorial-still-active')
    if(controls){
      while(!visible&&ticks<deadline)yield
      if(!visible)throw Error('No touch overlay after gameplay began')
    }
    mark('playing')
    for(const move of cfg.moves){
      setKeys(move.keys)
      const startTick=ticks,transitions=[]
      while(ticks-startTick<move.ticks){
        yield
        const count=actor.get_slide_collision_count()
        if(!transitions.length||transitions.at(-1)[1]!==count)transitions.push([ticks-startTick,count])
        if(move.contact==='first'&&count>0)break
      }
      mark(move.id)
      events.at(-1).interval={duration:ticks-startTick,transitions}
    }
    yield
    setKeys([])
  }
  const driver=drive()
  let done=false
  tree.physics_frame.connect(()=>{result.last_tick=++ticks})
  tree.process_frame.connect(()=>{done=driver.next().done})
  const dt=1/cfg.physics_fps
  const max=cfg.wait_limit+cfg.warmup_ticks+cfg.moves.reduce((n,m)=>n+m.ticks,0)+120
  for(let i=0;!done&&i<max;i++){
    host.step(dt)
    const commands=game.frame(dt)
    if(controls){
      surface.present([])
      if(visible)result.touch.overlay_frames++
    }
    result.commands+=commands.length
    packages?.endFrame()
    await new Promise(setImmediate)
  }
  if(!done)throw Error('event replay timeout')
  if(!result.commands)throw Error('renderer produced no draw commands')
  // Compare every issue to both the stock trace and the declared fixture.
  // A missing diagnostic matters as much as an unexpected one.
  if(diagnostics.length)console.error('Script diagnostics',JSON.stringify(diagnostics))
  save('complete')
  console.log('Captured',events.length,'motion events at',ticks,'physics ticks')
}

try{await run()}
catch(e){
  result.error=String(e?.stack??e)
  save('failed')
  console.error(result.last_tick,result.error.slice(0,2200))
  process.exitCode=1
}
