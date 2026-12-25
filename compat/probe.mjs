// Packaged separately for observation. The real exported page is replayed too.
// None of the files under compat/ are inputs to a normal game build.
import {boot, Node, Vector2, InputEventScreenTouch} from '@gdmini/engine2d'
import {host} from '../hosts/browser.mjs'
import {config, assets, instantiateScene, entryNode, createGame} from 'generated-game'

const spec=window.plan
const events=[],physics=[],frames=[]
let phase='mount', tick=0, frame=1, root, stage
function sample(){
  const values={}
  for(const [name,[path,source]] of Object.entries(spec.watch)){
    const level=spec.scope==='project'?stage:entryNode(stage)
    const n=level?.get_node_or_null(path)??null
    let v=n
    if(n)for(const key of source.split('.'))v=v[key]
    if(v!==null && typeof v!=='string' && typeof v!=='boolean' && !Number.isFinite(v))
      throw Error('Invalid observation '+name+' at frame '+frame)
    values[name]=v
  }
  return [frame,tick,values]
}
function finishStep(){if(phase==='physics')physics.push(sample())}
function create(_unused,readImage,display){
  stage=instantiateScene(readImage,display)
  root=spec.scope==='project'?stage:entryNode(stage)
  for(const [path,name,arity] of spec.signals){
    const sig=root.get_node(path)[name]
    sig.connect((...args)=>{
      if(args.length!==arity)throw Error('Signal argument count '+name)
      const data=args.map(v=>v instanceof Node?'@'+v.name:v)
      events.push([frame,tick,phase,path+':'+name,data])
    })
  }
  const game=createGame(stage,readImage,display)
  if(window.inject?.kind==='contact'){
    // Delay one delivered edge through a whole physics step. Game code and
    // collision geometry are untouched. The image should disagree with the hit.
    const sig=root.get_node(window.inject.node).area_entered
    const send=sig.emit.bind(sig)
    let pending=null
    sig.emit=(...args)=>{pending={args,tick:game.tree.ticks+window.inject.ticks+1}}
    game.tree.physics_frame.connect(()=>{
      if(pending&&pending.tick===game.tree.ticks){const {args}=pending;pending=null;send(...args)}
    })
  }
  if(window.inject?.kind==='timer'){
    const f=window.inject
    root.get_node(f.node).start(f.period)
  }
  game.tree.physics_frame.connect(()=>{
    finishStep()
    phase='physics';tick=game.tree.ticks
  })
  game.tree.process_frame.connect(()=>{
    finishStep()
    phase='process'
  })
  const send=game.tree.inputEvent.bind(game.tree)
  const pending=[]
  if(window.inject?.kind==='mispoint'){
    const bad=spec.inputs.find(c=>c.aim===window.inject.at&&c.down)
    if(!bad)throw Error('No target for inverse mapping fault')
    game.tree.inputEvent=e=>{
      if(frame===bad.frame&&e.pressed)
        e=new InputEventScreenTouch(e.position.plus(new Vector2(window.inject.x,0)),e.index,e.pressed,e.canceled)
      send(e)
    }
  }
  if(window.inject?.kind==='response'){
    game.tree.inputEvent=event=>{
      if(event.pressed)pending.push({at:spec.times_ms[frame-1]+window.inject.delay_ms,event})
      else send(event)
    }
  }
  window.probe={
    begin(n){
      frame=n;phase='input'
      while(pending.length&&pending[0].at<=spec.times_ms[n-1])send(pending.shift().event)
    },
    end(){frames.push(sample());return events[events.length-1]?.[0]===frame},
    result(){return {events,physics,frames}}
  }
  return game
}
boot(host(config),assets,create)
