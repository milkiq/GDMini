import {Node,entered,leaving,internalActive,internalStep} from './tree.js'
import {alive,defer} from './object.js'
import {Resource} from './resource.js'
import {Color,Vector2} from './value.js'
import {type MotionValue,type PropertyChannel} from './property.js'
import {Animation,isLiveTrack,isPoseTrack,sample} from './animation.js'
import {AnimationMixer,AnimationPlayer,bindAnimationProperty,crossed,dispatchAnimationEvents,fadeCapture,mixLibraries,refreshTracks} from './animation-player.js'

type Kind='Animation'|'Blend2'|'Blend3'|'Add2'|'Add3'|'TimeScale'|'OneShot'
export interface BlendNode {
  readonly name:string
  readonly kind:Kind
  readonly inputs:readonly (string|null)[]
  readonly sync?:boolean
  readonly filters?:readonly string[]
  readonly clip?:string
  readonly backward?:boolean
  readonly advance?:boolean
  readonly fadeIn?:number
  readonly fadeOut?:number
  readonly abortOnReset?:boolean
  readonly restart?:number
  readonly breakLoop?:boolean
  readonly add?:boolean
}

export class AnimationNode extends Resource {}
export class AnimationRootNode extends AnimationNode {}
export class AnimationNodeSync extends AnimationNode {}
export class AnimationNodeOneShot extends AnimationNodeSync {
  static readonly ONE_SHOT_REQUEST_NONE=0
  static readonly ONE_SHOT_REQUEST_FIRE=1
  static readonly ONE_SHOT_REQUEST_ABORT=2
  static readonly ONE_SHOT_REQUEST_FADE_OUT=3
}

/** The exported graph carries no phase, player binding or parameter state. */
export class AnimationNodeBlendTree extends AnimationRootNode {
  constructor(path='',readonly nodes:readonly BlendNode[]=[],readonly output=''){
    super(path)
  }
  has_node(name:string){return name==='output'||this.nodes.some(node=>node.name===name)}
  get_node_list(){return ['output',...this.nodes.map(node=>node.name)].sort()}
}

type Weights=number|ReadonlyMap<string,number>
const f=Math.fround,epsilon=f(1e-5)
const weightAt=(weights:Weights,key:string)=>typeof weights==='number'?weights:weights.get(key)??0
const used=(k:number)=>Math.abs(k)>=epsilon
function anyWeight(weights:Weights){
  if(typeof weights==='number')return used(weights)
  for(const w of weights.values())if(used(w))return true
  return false
}
function mod(n:number,d:number){return n<0?((n%d)+d)%d:n%d}

type TimeInfo={position:number,length:number,delta:number,loop:number}
const stopped:TimeInfo={position:0,length:0,delta:0,loop:0}
type Sample={clip:Animation,from:number,to:number,seek:boolean,backward:boolean,wrapped:boolean,weights:Weights}
class State {
  readonly args:State[]=[]
  readonly prefix:string
  readonly filter?:Set<string>
  time:TimeInfo=stopped
  reverse=false
  fadeIn=0
  fadeOut=0
  restart=-1
  constructor(readonly row:BlendNode) {
    this.prefix='parameters/'+row.name+'/'
    if(row.filters)this.filter=new Set(row.filters)
  }
}

function zeroLike(value:MotionValue):MotionValue{
  if(value instanceof Vector2)return new Vector2()
  if(value instanceof Color)return new Color(0,0,0,0)
  switch(typeof value){
    case 'number':return 0
    case 'boolean':return false
    case 'string':return ''
    default:return null
  }
}

/** Accumulate differences from the first RESET key. Missing tracks contribute
 * zero difference, even if every branch omits the property for one sample. */
class Accumulator {
  current:MotionValue=null
  discrete=false
  continuous=false
  constructor(readonly channel:PropertyChannel,readonly base:MotionValue,readonly round:boolean){}
  reset(){
    this.current=typeof this.base==='boolean'?Number(this.base):this.base
    this.discrete=false;this.continuous=false
  }
  add(v:MotionValue,w:number){
    this.continuous=true
    const b=this.base,x=this.current
    if(typeof x==='number'&&(typeof v==='number'||typeof v==='boolean'))
      this.current=x+(Number(v)-Number(b))*w
    else if(x instanceof Vector2&&b instanceof Vector2&&v instanceof Vector2)
      this.current=x.plus(v.minus(b).times(w))
    else if(x instanceof Color&&b instanceof Color&&v instanceof Color){
      const mix=(sum:number,key:number,seed:number)=>f(sum+f(f(key-seed)*w))
      this.current=new Color(mix(x.r,v.r,b.r),mix(x.g,v.g,b.g),mix(x.b,v.b,b.b),mix(x.a,v.a,b.a))
    }else if(v!=null)this.current=v
  }
  write(){
    const x=this.current
    this.channel.write(typeof x!=='number'?x:
      typeof this.base==='boolean'?f(x)>=0.5:
        this.round?Math.sign(x)*Math.round(Math.abs(x)):x)
  }
}

export class AnimationTree extends AnimationMixer {
  #graph:AnimationNodeBlendTree|null=null
  #player=''
  #start=true
  #epoch=0
  #states=new Map<string,State>()
  #params=new Map<string,number|boolean>()
  #tracks=new Set<string>()
  #pose=new Map<string,Accumulator>()
  #root:Node|null=null
  #samples:Sample[]=[]
  #processing=false
  constructor(...libraries:ConstructorParameters<typeof AnimationMixer>){
    super(...libraries)
    this.deterministic=true
    this.callback_mode_discrete=2
  }
  [refreshTracks](){
    this.#root=null
    this.#pose.clear()
    this.#tracks.clear()
    this.#epoch++
  }
  get tree_root(){return this.#graph}
  set tree_root(graph:AnimationNodeBlendTree|null){
    if(graph!==null&&!(graph instanceof AnimationNodeBlendTree))throw TypeError('Expected a BlendTree')
    if(graph===this.#graph)return
    this.#graph=graph
    this.#states.clear()
    this.#params.clear()
    this.#reset()
    if(!graph)return
    for(const row of graph.nodes){
      const state=new State(row)
      this.#states.set(row.name,state)
      const path=state.prefix
      switch(row.kind){
        case 'OneShot':
          this.#params.set(path+'request',0)
          this.#params.set(path+'active',false)
          this.#params.set(path+'internal_active',false)
          break
        case 'TimeScale':this.#params.set(path+'scale',1);break
        case 'Add2':case 'Add3':this.#params.set(path+'add_amount',0);break
        case 'Blend2':case 'Blend3':this.#params.set(path+'blend_amount',0);break
      }
    }
    for(const state of this.#states.values())for(const name of state.row.inputs){
      if(name===null)continue // Disconnected editor-only node.
      const child=this.#states.get(name)
      if(!child)throw Error('Unknown AnimationTree input '+name)
      state.args.push(child)
    }
  }
  get_tree_root(){return this.tree_root}
  set_tree_root(v:AnimationNodeBlendTree|null){this.tree_root=v}
  get anim_player(){return this.#player}
  set anim_player(path:string){
    if(path===this.#player)return
    this.#player=path
    if(!path){this[mixLibraries](null);this.root_node='..'}
    this.#setup()
  }
  set_animation_player(path:string){this.anim_player=path}
  get_animation_player(){return this.anim_player}
  get active(){return super.active}
  set active(v:boolean){
    if(v!==super.active){super.active=v;this.#start=v}
  }
  set gdmini_parameters(values:Record<string,number>){
    for(const key of Object.keys(values))this._setAnimationParameter(key,values[key])
  }
  _getAnimationParameter(path:string){
    const value=this.#params.get(path)
    if(value===undefined)throw Error('Invalid AnimationTree parameter '+path)
    return value
  }
  _setAnimationParameter(path:string,value:unknown){
    if(typeof this.#params.get(path)!=='number'||typeof value!=='number'||!Number.isFinite(value)||
       path.endsWith('/request')&&(!Number.isInteger(value)||value<0||value>3))
      throw Error('Invalid AnimationTree input '+path)
    this.#params.set(path,value)
  }
  #reset(){
    this.#start=true
    this[refreshTracks]()
  }
  #setup(){
    this.#reset()
    if(!this.is_inside_tree()||!this.#player)return
    const player=this.get_node(this.#player)
    if(!(player instanceof AnimationPlayer))throw TypeError('Expected an AnimationPlayer')
    this[mixLibraries](player)
    this.root_node=this.get_path_to(player.get_node(player.root_node),true)
  }
  [entered](){this.#setup()}
  [leaving](){this.__clearPlayback();this.#reset()}
  [internalActive](physics:boolean){
    return this.active&&this.#graph!==null&&this.callback_mode_process===(physics?0:1)
  }
  [internalStep](_physics:boolean,delta:number){this.advance(delta)}

  #bind(root:Node){
    this.#tracks.clear()
    this.#pose.clear()
    const reset=new Map(this.get_animation('RESET')?.tracks.filter(t=>isLiveTrack(t)&&isPoseTrack(t)).map(t=>[t.path,t.values[0]]))
    for(const name of this.get_animation_list()){
      for(const track of this.get_animation(name)!.tracks){
        if(!isLiveTrack(track))continue
        const key=track.path
        this.#tracks.add(key)
        if(!isPoseTrack(track)||this.#pose.has(key))continue
        const base=reset.has(key)?reset.get(key)!:zeroLike(track.values[0])
        this.#pose.set(key,new Accumulator(bindAnimationProperty(root,key),base,!!track.round))
      }
    }
    this.#root=root
  }
  #weights(src:Weights,k:number,filter?:Set<string>,pass=false):Weights{
    if(!filter&&typeof src==='number')return f(src*f(k))
    if(!filter&&k===1)return src
    const result=new Map<string,number>()
    for(const key of this.#tracks){
      const ratio=!filter||filter.has(key)?k:pass?0:1
      result.set(key,f(weightAt(src,key)*f(ratio)))
    }
    return result
  }
  #sample(state:State,delta:number,seek:boolean,w:Weights):TimeInfo{
    const row=state.row,name=row.clip!,clip=this.get_animation(name)
    if(!clip)throw Error('Missing AnimationTree clip '+name)
    const length=clip.length,loop=clip.loop_mode,prev=state.time.position
    let step=state.reverse?-delta:delta
    let pos=seek?(row.advance?delta:0):prev+step
    const wrapped=loop===1&&(pos<0||pos>=length)
    if(loop===1)pos=mod(pos,length)
    else if(loop===2){
      if(pos<0||pos>length)state.reverse=!state.reverse
      pos=length-Math.abs(mod(pos,2*length)-length)
    }else{
      pos=Math.max(0,Math.min(length,pos))
      if(!seek)step=pos-prev
      if(seek)this[defer](()=>{if(this[alive])this.animation_started.emit(name)})
      if(prev<length&&pos>=length)this[defer](()=>{if(this[alive])this.animation_finished.emit(name)})
    }
    if(anyWeight(w)){
      const from=row.backward?length-prev:prev,to=row.backward?length-pos:pos
      const backward=row.backward?step>=0:step<0
      if(seek&&row.advance){
        const start=row.backward?length:0
        this.#samples.push({clip,from:start,to:start,seek:true,backward,wrapped:false,weights:this.#weights(w,epsilon)})
      }
      this.#samples.push({clip,from,to,seek,backward,wrapped,weights:w})
    }
    return {position:pos,length,delta:step,loop}
  }
  #step(state:State,delta:number,seek:boolean,weights:Weights):TimeInfo{
    const row=state.row,key=state.prefix
    if(row.kind==='Animation')return state.time=this.#sample(state,delta,seek,weights)
    const input=(index:number,ratio:number,filter:'ignore'|'blend'|'pass'='ignore',
                 reset=seek,sync=row.sync,dt=delta)=>{
      const childWeights=this.#weights(weights,ratio,filter==='ignore'?undefined:state.filter,filter==='pass')
      return this.#step(state.args[index],!reset&&!sync&&!anyWeight(childWeights)?0:dt,reset,childWeights)
    }
    const value=(field:string)=>this.#params.get(key+field) as number
    switch(row.kind){
      case 'TimeScale':
        return state.time=input(0,1,'ignore',seek,true,seek?delta:delta*value('scale'))
      case 'Add2':{
        const a=input(0,1)
        input(1,value('add_amount'),'pass')
        return state.time=a
      }
      case 'Blend2':{
        const k=value('blend_amount')
        const a=input(0,1-k,'blend'),b=input(1,k,'pass')
        return state.time=k>0.5?b:a
      }
      case 'Add3':case 'Blend3':{
        const add=row.kind==='Add3',k=value(add?'add_amount':'blend_amount')
        const a=input(0,Math.max(0,-k),add?'pass':'ignore')
        const b=input(1,add?1:1-Math.abs(k))
        const c=input(2,Math.max(0,k),add?'pass':'ignore')
        return state.time=add?b:k>0.5?c:k< -0.5?a:b
      }
      case 'OneShot':{
        const request=value('request')
        this.#params.set(key+'request',0)
        const active=!!this.#params.get(key+'active'),internal=!!this.#params.get(key+'internal_active')
        let firing=request===1
        let fading=active&&!internal
        const dt=Math.abs(delta)
        const status=(on:boolean,playing:boolean)=>{
          this.#params.set(key+'active',on)
          this.#params.set(key+'internal_active',playing)
        }
        if(request===2||seek&&!firing&&(fading||row.abortOnReset&&active)){
          status(false,false)
          state.restart=-1;state.fadeOut=0
          return state.time=input(0,1)
        }
        if(seek&&internal)firing=true
        if(request===3&&!fading){
          state.restart=-1
          if(!active)return state.time=input(0,1)
          fading=true
          state.fadeOut=row.fadeOut!
          state.fadeIn=0
          status(true,false)
        }else if(!firing&&!active){
          if(!seek&&state.restart>=0)firing=(state.restart-=dt)<0
          if(!firing)return state.time=input(0,1)
        }
        if(firing){
          if(!internal)state.fadeIn=row.fadeIn!
          status(true,true)
          fading=false
          state.fadeOut=0
        }
        const start=row.fadeIn!,end=row.fadeOut!
        let k=1
        if(state.fadeIn>0)k=start>0?1-state.fadeIn/start:0
        if(fading)k=end>0?state.fadeOut/end:0
        const base=row.add?input(0,1):input(0,1-k,'blend',seek&&!!(row.sync||state.fadeIn>0||fading))
        const shot=input(1,used(k)?k:epsilon,'pass',firing||seek,true)
        const remaining=shot.loop&&!row.breakLoop?Infinity:shot.length-shot.position
        if(state.fadeIn<=0&&!firing&&!fading){
          const adjusted=remaining*(dt&&shot.delta?dt/Math.abs(shot.delta):1)
          if(adjusted<=end+1e-7){
            fading=true;state.fadeOut=adjusted+dt;state.fadeIn=0
            status(true,false)
          }
        }
        if(!seek&&(remaining<=1e-7||fading&&state.fadeOut<=1e-7)){
          status(false,false)
          state.restart=row.restart??-1
        }
        if(!firing){
          state.fadeIn=Math.max(0,state.fadeIn-dt)
          state.fadeOut=Math.max(0,state.fadeOut-dt)
        }
        return state.time=this.#params.get(key+'internal_active')?shot:base
      }
    }
  }
  advance(delta:number){
    const graph=this.#graph
    if(!graph?.output)return
    if(!Number.isFinite(delta))throw RangeError('Non-finite animation step')
    if(this.#processing)throw Error('Recursive animation tree update')
    const epoch=this.#epoch,root=this.get_node(this.root_node)
    if(this.#root!==root)this.#bind(root)
    const start=this.#start
    this.#start=false
    this.#processing=true
    try{
      this.#step(this.#states.get(graph.output)!,delta,start,1)
      for(const slot of this.#pose.values())slot.reset()
      const capture=this[fadeCapture](delta),scale=capture?1-capture.weight:1
      const totals=new Map<string,number>()
      if(!this.deterministic){
        for(const {clip,weights} of this.#samples)for(const track of clip.tracks){
          if(!isLiveTrack(track)||!isPoseTrack(track))continue
          const key=track.path
          totals.set(key,(totals.get(key)??0)+weightAt(weights,key)*scale)
        }
        if(capture)for(const key of capture.values.keys())totals.set(key,(totals.get(key)??0)+capture.weight)
      }
      const normalized=(key:string,value:number)=>this.deterministic?value:value/(totals.get(key)||1)
      for(const {clip,weights,from,to,seek,wrapped,backward} of this.#samples){
        for(const track of clip.tracks){
          if(!isLiveTrack(track)||!isPoseTrack(track))continue
          const w=normalized(track.path,weightAt(weights,track.path)*scale)
          if(!used(w))continue
          const slot=this.#pose.get(track.path)!
          if(track.update===1&&this.callback_mode_discrete!==2){
            crossed(track,from,to,{initial:seek,backwards:backward,wrapped},i=>{
              slot.discrete=true;slot.channel.write(track.values[i])
            })
          }else slot.add(sample(track,to,track.update===1&&backward)??slot.base,w)
          if(epoch!==this.#epoch)return
        }
        dispatchAnimationEvents(root,clip,from,to,{
          nested:this.__nested,owner:this,
          backwards:backward,wrapped,initial:seek,immediate:this.callback_mode_method===1,
          valid:()=>epoch===this.#epoch,include:path=>used(weightAt(weights,path)*scale)
        })
        if(epoch!==this.#epoch)return
      }
      if(capture)for(const [key,value] of capture.values)
        this.#pose.get(key)?.add(value,normalized(key,capture.weight))
      for(const slot of this.#pose.values()){
        if(slot.discrete&&this.callback_mode_discrete===0||!slot.continuous&&(!this.deterministic||this.callback_mode_discrete!==2))continue
        slot.write()
        if(epoch!==this.#epoch)return
      }
      this.mixer_applied.emit()
    }finally{
      this.#samples.length=0
      this.#processing=false
    }
  }
}
