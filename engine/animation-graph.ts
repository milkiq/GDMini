import {Resource} from './resource.js'
import type {Curve} from './curve.js'
import {Signal,CONNECT_REFERENCE_COUNTED} from './object.js'
import {Vector2} from './value.js'

/** Resources hold the graph. A binding belongs to one parameter path on one
 * AnimationTree, even when two inputs refer to the very same Resource. */
export type TimeInfo={position:number,length:number,delta:number,loop:number,willEnd?:boolean,infinite?:boolean,reverse?:boolean}
export const stopped:TimeInfo={position:0,length:0,delta:0,loop:0}
export type Frame={delta:number,seek?:number,external?:boolean,test?:boolean,reverse?:boolean}
export type Input=(index:number,ratio:number,frame:Frame)=>TimeInfo
export type Evaluate=(frame:Frame,input:Input)=>TimeInfo
export type Binding={children:readonly (readonly [string,AnimationRootNode|null,...unknown[]])[],evaluate:Evaluate}
export type Parameter=number|boolean|string|Vector2|Resource
export class Parameters extends Map<string,Parameter> {
  readonly outputs=new Set<string>()
  output(path:string,value:Parameter){
    this.outputs.add(path)
    this.set(path,value)
  }
  write(path:string,value:unknown){
    const prev=this.get(path)
    if(!this.outputs.has(path)){
      if(typeof prev==='number'&&typeof value==='number'&&Number.isFinite(value)&&
         (!path.endsWith('/request')||Number.isInteger(value)&&value>=0&&value<=3))
        return this.set(path,value)
      if(typeof prev==='boolean'&&typeof value==='boolean'||typeof prev==='string'&&typeof value==='string')
        return this.set(path,value)
      if(prev instanceof Vector2&&value instanceof Vector2&&Number.isFinite(value.x)&&Number.isFinite(value.y))
        return this.set(path,value)
    }
    throw Error('Invalid AnimationTree input '+path)
  }
}
export function remaining(t:TimeInfo,breakLoop=false){
  if(t.infinite||t.loop&&!breakLoop)return Infinity
  if(t.loop&&t.willEnd)return 0
  return t.length-t.position
}

export interface BlendConfig {
  readonly kind:'Animation'|'Blend2'|'Blend3'|'Add2'|'Add3'|'Sub2'|'TimeScale'|'TimeSeek'|'OneShot'|'Transition'|'Root'
  readonly sync?:boolean
  readonly filters?:readonly string[]
  readonly clip?:string
  readonly backward?:boolean
  readonly advance?:boolean
  readonly fadeIn?:number
  readonly fadeOut?:number
  readonly abortOnReset?:boolean
  readonly restart?:number
  readonly restartDelay?:number
  readonly restartRandom?:number
  readonly fadeInCurve?:Curve|null
  readonly fadeOutCurve?:Curve|null
  readonly random?:{randi():number}
  readonly breakLoop?:boolean
  readonly add?:boolean
  readonly explicit?:boolean
  readonly root?:AnimationRootNode
  readonly transition?:AnimationNodeTransition
}

export class AnimationNode extends Resource {
  readonly tree_changed=new Signal(this)
  readonly node_updated=new Signal<[number]>(this)
  readonly animation_node_renamed=new Signal<[number,string,string]>(this)
  readonly animation_node_removed=new Signal<[number,string]>(this)
  protected __names:string[]=[]
  filter_enabled=false
  protected __filters=new Set<string>()
  add_input(name:string){
    if(this instanceof AnimationRootNode||/[./]/.test(name))return false
    this.__names.push(name)
    this.changed?.emit()
    return true
  }
  remove_input(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.get_input_count())return
    this.__names.splice(i,1)
    this.changed?.emit()
  }
  get_input_count(){return this.__names.length}
  get_input_name(i:number){return this.__names[i]??''}
  find_input(name:string){return this.__names.indexOf(name)}
  set_input_name(i:number,name:string){
    if(!Number.isInteger(i)||i<0||i>=this.get_input_count()||/[./]/.test(name))return false
    this.__names[i]=name
    this.changed?.emit()
    return true
  }
  set_filter_path(path:string,enable:boolean){
    if(enable)this.__filters.add(path)
    else this.__filters.delete(path)
  }
  __activeFilter(){return this.filter_enabled?this.__filters:undefined}
  is_path_filtered(path:string){return this.__filters.has(path)}
  set_filter_enabled(v:boolean){this.filter_enabled=v}
  is_filter_enabled(){return this.filter_enabled}
  __config():BlendConfig{throw Error('Unsupported AnimationNode')}
}
export class AnimationRootNode extends AnimationNode {
  // A resource can occur more than once. Listen once and stop only when
  // its last edge goes away, as in Godot's reference-counted connections.
  readonly #attached=new Map<AnimationNode,number>()
  readonly #tree=()=>this.tree_changed.emit()
  readonly #update=(id:number)=>this.node_updated.emit(id)
  readonly #rename=(id:number,from:string,to:string)=>this.animation_node_renamed.emit(id,from,to)
  readonly #remove=(id:number,name:string)=>this.animation_node_removed.emit(id,name)
  protected attachNode(node:AnimationNode){
    if(node instanceof AnimationRootNode){
      const pending=[node],seen=new Set<AnimationRootNode>()
      while(pending.length){
        const child=pending.pop()!
        if(child===this)throw Error('Recursive animation graph')
        if(seen.has(child))continue
        seen.add(child)
        for(const dep of child.#attached.keys())if(dep instanceof AnimationRootNode)pending.push(dep)
      }
    }
    this.#attached.set(node,(this.#attached.get(node)??0)+1)
    node.tree_changed.connect(this.#tree,CONNECT_REFERENCE_COUNTED)
    node.node_updated.connect(this.#update,CONNECT_REFERENCE_COUNTED)
    node.animation_node_renamed.connect(this.#rename,CONNECT_REFERENCE_COUNTED)
    node.animation_node_removed.connect(this.#remove,CONNECT_REFERENCE_COUNTED)
  }
  protected detachNode(node:AnimationNode){
    const refs=this.#attached.get(node)
    if(!refs)return
    if(refs===1)this.#attached.delete(node)
    else this.#attached.set(node,refs-1)
    node.tree_changed.disconnect(this.#tree)
    node.node_updated.disconnect(this.#update)
    node.animation_node_renamed.disconnect(this.#rename)
    node.animation_node_removed.disconnect(this.#remove)
  }
  __revision=0
  protected structureChanged(changed=true){
    this.__revision++
    if(changed)this.changed?.emit()
    this.tree_changed.emit()
  }
  __config():BlendConfig{return {kind:'Root',root:this}}
  __create(_key:string,_params:Parameters,_playback?:unknown):Binding{throw Error('Unsupported animation root')}
}
export class AnimationNodeSync extends AnimationNode {
  sync=false
  constructor(path='',opts?:BlendConfig){
    super(path)
    this.sync=!!opts?.sync
    if(opts?.filters){this.filter_enabled=true;this.__filters=new Set(opts.filters)}
  }
  set_use_sync(v:boolean){this.sync=v}
  is_using_sync(){return this.sync}
  protected __blend(kind:BlendConfig['kind']):BlendConfig{
    return {kind,sync:this.sync,filters:this.filter_enabled?[...this.__filters]:undefined}
  }
}
export class AnimationNodeBlend2 extends AnimationNodeSync {
  protected __names=['in','blend']
  __config(){return this.__blend('Blend2')}
}
export class AnimationNodeBlend3 extends AnimationNodeSync {
  protected __names=['-blend','in','+blend']
  __config(){return this.__blend('Blend3')}
}
export class AnimationNodeAdd2 extends AnimationNodeSync {
  protected __names=['in','add']
  __config(){return this.__blend('Add2')}
}
export class AnimationNodeAdd3 extends AnimationNodeSync {
  protected __names=['-add','in','+add']
  __config(){return this.__blend('Add3')}
}
export class AnimationNodeSub2 extends AnimationNodeSync {
  protected __names=['in','sub']
  __config(){return this.__blend('Sub2')}
}
export class AnimationNodeTimeScale extends AnimationNode {
  protected __names=['in']
  __config():BlendConfig{return {kind:'TimeScale'}}
}
export class AnimationNodeTimeSeek extends AnimationNode {
  protected __names=['in']
  constructor(path='',public explicit_elapse=true){super(path)}
  set_explicit_elapse(v:boolean){this.explicit_elapse=v}
  is_explicit_elapse(){return this.explicit_elapse}
  __config():BlendConfig{return {kind:'TimeSeek',explicit:this.explicit_elapse}}
}
export class AnimationNodeOneShot extends AnimationNodeSync {
  static readonly ONE_SHOT_REQUEST_NONE=0
  static readonly ONE_SHOT_REQUEST_FIRE=1
  static readonly ONE_SHOT_REQUEST_ABORT=2
  static readonly ONE_SHOT_REQUEST_FADE_OUT=3
  static readonly MIX_MODE_BLEND=0
  static readonly MIX_MODE_ADD=1
  protected __names=['in','shot']
  fadein_time:number
  fadeout_time:number
  mix_mode:number
  abort_on_reset:boolean
  break_loop_at_end:boolean
  autorestart:boolean
  autorestart_delay:number
  autorestart_random_delay:number
  constructor(path='',opts?:BlendConfig,private readonly random?:{randi():number},
              public fadein_curve:Curve|null=null,public fadeout_curve:Curve|null=null){
    super(path,opts)
    this.fadein_time=opts?.fadeIn??0
    this.fadeout_time=opts?.fadeOut??0
    this.mix_mode=opts?.add?1:0
    this.abort_on_reset=!!opts?.abortOnReset
    this.break_loop_at_end=!!opts?.breakLoop
    this.autorestart=opts?.restart!==undefined
    this.autorestart_delay=opts?.restart??opts?.restartDelay??1
    this.autorestart_random_delay=opts?.restartRandom??0
  }
  set_mix_mode(value:number){this.mix_mode=value}
  get_mix_mode(){return this.mix_mode}
  set_fadein_time(value:number){this.fadein_time=value}
  get_fadein_time(){return this.fadein_time}
  set_fadeout_time(value:number){this.fadeout_time=value}
  get_fadeout_time(){return this.fadeout_time}
  set_break_loop_at_end(value:boolean){this.break_loop_at_end=value}
  is_loop_broken_at_end(){return this.break_loop_at_end}
  set_abort_on_reset(value:boolean){this.abort_on_reset=value}
  is_aborted_on_reset(){return this.abort_on_reset}
  set_autorestart(value:boolean){this.autorestart=value}
  has_autorestart(){return this.autorestart}
  set_autorestart_delay(value:number){this.autorestart_delay=value}
  get_autorestart_delay(){return this.autorestart_delay}
  set_autorestart_random_delay(value:number){this.autorestart_random_delay=value}
  get_autorestart_random_delay(){return this.autorestart_random_delay}
  set_fadein_curve(value:Curve|null){this.fadein_curve=value}
  get_fadein_curve(){return this.fadein_curve}
  set_fadeout_curve(value:Curve|null){this.fadeout_curve=value}
  get_fadeout_curve(){return this.fadeout_curve}
  __config():BlendConfig{
    return {...this.__blend('OneShot'),fadeIn:this.fadein_time,fadeOut:this.fadeout_time,add:this.mix_mode===1,
      fadeInCurve:this.fadein_curve,fadeOutCurve:this.fadeout_curve,random:this.random,
      restartRandom:this.autorestart_random_delay,abortOnReset:this.abort_on_reset,
      breakLoop:this.break_loop_at_end,restart:this.autorestart?this.autorestart_delay:undefined}
  }
}
export class AnimationNodeAnimation extends AnimationRootNode {
  static readonly PLAY_MODE_FORWARD=0
  static readonly PLAY_MODE_BACKWARD=1
  use_custom_timeline=false
  timeline_length=1
  start_offset=0
  stretch_time_scale=true
  loop_mode=0
  #animation:string
  constructor(path='',animation='',public play_mode=0,public advance_on_start=false,
              timeline?:[boolean,number,number,boolean,number]|null){
    super(path)
    this.#animation=animation
    if(timeline)[this.use_custom_timeline,this.timeline_length,this.start_offset,this.stretch_time_scale,this.loop_mode]=timeline
  }
  set_use_custom_timeline(value:boolean){this.use_custom_timeline=value}
  is_using_custom_timeline(){return this.use_custom_timeline}
  set_timeline_length(value:number){this.timeline_length=value}
  get_timeline_length(){return this.timeline_length}
  set_start_offset(value:number){this.start_offset=value}
  get_start_offset(){return this.start_offset}
  set_stretch_time_scale(value:boolean){this.stretch_time_scale=value}
  is_stretching_time_scale(){return this.stretch_time_scale}
  set_loop_mode(value:number){this.loop_mode=value}
  get_loop_mode(){return this.loop_mode}
  get animation(){return this.#animation}
  set animation(value:string){
    if(value===this.#animation)return
    this.#animation=value
    this.node_updated.emit(this.get_instance_id())
  }
  set_animation(v:string){this.animation=v}
  get_animation(){return this.animation}
  set_play_mode(v:number){this.play_mode=v}
  get_play_mode(){return this.play_mode}
  set_advance_on_start(v:boolean){this.advance_on_start=v}
  is_advance_on_start(){return this.advance_on_start}
}

type Port=[name:string,advance:boolean,breakLoop:boolean,reset:boolean]
export class AnimationNodeTransition extends AnimationNodeSync {
  constructor(readonly ports:Port[]=[],public xfade_time=0,public allow_transition_to_self=false,sync=false,
              public xfade_curve:Curve|null=null){
    super()
    this.__names=ports.map(p=>p[0])
    this.sync=sync
  }
  #revision=0
  get input_count(){return this.get_input_count()}
  set input_count(n:number){
    if(!Number.isInteger(n)||n<0)throw RangeError('Invalid transition input count')
    for(let i=this.input_count;i<n;i++)this.add_input('state_'+i)
    while(this.input_count>n)this.remove_input(this.input_count-1)
    this.#revision++
    this.tree_changed.emit()
  }
  set_input_count(n:number){this.input_count=n}
  add_input(name:string){
    if(!super.add_input(name))return false
    this.ports.push([name,false,false,true])
    this.#revision++
    return true
  }
  remove_input(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.input_count)return
    this.ports.splice(i,1)
    this.#revision++
    super.remove_input(i)
  }
  set_input_name(i:number,name:string){
    if(!super.set_input_name(i,name))return false
    this.ports[i][0]=name
    this.#revision++
    this.tree_changed.emit()
    return true
  }
  set_input_as_auto_advance(i:number,v:boolean){this.ports[i][1]=v}
  is_input_set_as_auto_advance(i:number){return this.ports[i][1]}
  set_input_break_loop_at_end(i:number,v:boolean){this.ports[i][2]=v}
  is_input_loop_broken_at_end(i:number){return this.ports[i][2]}
  set_input_reset(i:number,v:boolean){this.ports[i][3]=v}
  is_input_reset(i:number){return this.ports[i][3]}
  set_xfade_time(t:number){this.xfade_time=t}
  get_xfade_time(){return this.xfade_time}
  get_xfade_curve(){return this.xfade_curve}
  set_xfade_curve(value:Curve|null){this.xfade_curve=value}
  is_allow_transition_to_self(){return this.allow_transition_to_self}
  set_allow_transition_to_self(v:boolean){this.allow_transition_to_self=v}
  __config():BlendConfig{return {kind:'Transition',transition:this}}
  __create(key:string,params:Parameters):Evaluate{
    const index=key+'current_index',state=key+'current_state',request=key+'transition_request'
    params.output(index,-1)
    params.output(state,'')
    params.set(request,'')
    let previous=-1,fade=0,revision=-1
    return (frame,input)=>{
      const {delta,seek,test}=frame,dt=this.xfade_time
      let cur=params.get(index) as number,prev=previous,left=fade
      const target=params.get(request) as string
      if(revision!==this.#revision&&!test){
        // Godot initializes the visible output, then starts sampling input 0
        // on the following evaluation (unless a request selected an input).
        const initial=!this.ports.length?-1:cur<0||cur>=this.ports.length?0:cur
        params.set(index,initial)
        params.set(state,this.ports[initial]?.[0]??'')
        revision=this.#revision
      }
      if(!this.ports.length)return stopped
      if(cur>=this.ports.length)cur=-1
      if(prev>=this.ports.length)prev=-1
      let restart=false,switched=false
      if(target){
        const next=this.ports.findIndex(p=>p[0]===target)
        if(next>=0&&next===cur&&this.allow_transition_to_self){
          restart=this.ports[cur][3]
          prev=-1
          left=0
        }else if(next>=0&&next!==cur){
          prev=cur;cur=next
          switched=true
          if(!test){params.set(index,cur);params.set(state,target)}
        }
        if(!test)params.set(request,'')
      }
      if(seek===0&&!frame.external){prev=-1;left=0}
      if(switched)left=dt
      if(!test){previous=prev;fade=left}
      if(cur<0)return stopped
      const port=this.ports[cur]
      if(restart)return input(cur,1,{...frame,seek:0})
      if(this.sync)for(let i=0;i<this.ports.length;i++)if(i!==cur&&i!==prev)input(i,0,frame)
      if(prev<0){
        const time=input(cur,1,frame)
        if(!test&&port[1]&&remaining(time,port[2])<=dt+1e-7)params.set(request,this.ports[(cur+1)%this.ports.length][0])
        return time
      }
      let k=dt?Math.fround(left/dt):0
      if(dt&&this.xfade_curve)k=this.xfade_curve.sample(k)
      const edge=(weight:number)=>dt&&Math.abs(weight)<1e-5?1e-5:weight
      const current=input(cur,edge(1-k),port[3]&&switched&&seek===undefined?{...frame,seek:0}:frame)
      input(prev,edge(k),dt||this.sync?frame:{delta,test})
      if(!test&&seek===undefined){
        if(left<=1e-7)previous=-1
        fade=left-Math.abs(delta)
      }
      return current
    }
  }
}
