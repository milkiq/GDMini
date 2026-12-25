import {Node,afterReady,internalActive,internalStep,leaving} from './tree.js'
import {Signal,methodCallable} from './object.js'
import {Animation,AnimationLibrary,isPoseTrack,keyAt,sample,type ValueTrack} from './animation.js'
import {PropertyChannel,type MotionValue} from './property.js'

const mod=(v:number,m:number)=>v>=0?v%m:((v%m)+m)%m
type Binding={node:Node,track:ValueTrack,property:PropertyChannel}
type EventOptions={backwards?:boolean;wrapped?:boolean;initial?:boolean;externalSeek?:boolean;immediate?:boolean;valid?:()=>boolean;include?:(path:string)=>boolean}
function bind(root:Node,track:ValueTrack):Binding{
  const index=track.path.indexOf(':')
  if(index<1)throw Error('Invalid animation path '+track.path)
  const node=root.get_node(track.path.slice(0,index))
  return {node,track,property:new PropertyChannel(node,track.path.slice(index+1))}
}
export function bindAnimationProperty(root:Node,path:string):PropertyChannel{
  const i=path.indexOf(':')
  if(i<1)throw Error('Invalid animation path '+path)
  return new PropertyChannel(root.get_node(path.slice(0,i)),path.slice(i+1))
}

/** A crossed key belongs to the destination end of a step, never both
 * adjacent steps. The initial sample uses exact keys. Public seek selects a
 * single key in the seek direction, not all keys in the skipped interval. */
function crossed(t:ValueTrack,previous:number,time:number,opt:EventOptions,hit:(i:number)=>void){
  if(opt.initial){
    let i=keyAt(t,time)
    const exact=i>=0&&Math.abs(t.times[i]-time)<=1e-7
    if(opt.externalSeek&&!exact&&opt.backwards&&isPoseTrack(t))i++
    if((exact||opt.externalSeek)&&i>=0&&i<t.times.length)hit(i)
    return
  }
  const visit=(lo:number,hi:number)=>{
    if(opt.backwards){
      for(let i=keyAt(t,hi);i>=0&&t.times[i]>=lo-1e-7;i--){
        if(t.times[i]<hi-1e-7)hit(i)
      }
    }else{
      const end=keyAt(t,hi)
      for(let i=keyAt(t,lo)+1;i<=end;i++)hit(i)
    }
  }
  if(opt.wrapped){
    if(opt.backwards){visit(0,previous);visit(time,Infinity)}
    else {visit(previous,Infinity);visit(-Infinity,time)}
  }else if(opt.backwards)visit(time,previous)
  else visit(previous,time)
}
type CueTarget=Node&{_playAnimationCue(stream:MotionValue,start:number,end:number):void}
export function dispatchAnimationEvents(root:Node,clip:Animation,previous:number,time:number,options:EventOptions={}){
  for(const track of clip.tracks){
    if(isPoseTrack(track)||options.include&&!options.include(track.path))continue
    crossed(track,previous,time,options,i=>{
      if(options.valid&&!options.valid())return
      const target=root.get_node(track.path),value=track.values[i]
      if(track.kind==='method'){
        const args=track.args![i]
        if(options.immediate)methodCallable(target,value as string)(...args)
        else target.call_deferred(value as string,...args)
      }else if(track.kind==='audio'){
        const [start,end]=track.offsets![i]
        const offset=start+(options.externalSeek?Math.max(0,time-track.times[i]):0)
        ;(target as CueTarget)._playAnimationCue(value,offset,end)
      }else if(track.kind==='animation'){
        if(!(target instanceof AnimationPlayer))throw TypeError('Expected nested AnimationPlayer')
        if(value==='[stop]')target.stop()
        else target.play(value as string)
      }
    })
  }
}

export const mixLibraries=Symbol('mixLibraries')
/** Library lookup, callbacks and relative root are shared by both mixers.
 * AnimationTree owns a separate clock, even when the library comes from a
 * player. Library contents are immutable after linking. */
export class AnimationMixer extends Node {
  readonly animation_started=new Signal<[string]>(this)
  readonly animation_finished=new Signal<[string]>(this)
  #libraries=new Map<string,AnimationLibrary>()
  #animations=new Map<string,Animation>()
  #root='..'
  #mode=1
  #method=0
  #active=true
  constructor(libraries:readonly (readonly [string,AnimationLibrary])[]=[]){
    super()
    this.gdmini_animations=libraries
  }
  [mixLibraries](source:AnimationMixer|null){
    this.#libraries=new Map(source?.get_animation_library_list().map(n=>[n,source.get_animation_library(n)!]))
    this.#animations=new Map(source?.get_animation_list().map(n=>[n,source.get_animation(n)!]))
  }
  set gdmini_animations(entries:readonly (readonly [string,AnimationLibrary])[]){
    for(const [prefix,library] of entries){
      if(this.#libraries.has(prefix)||prefix.includes('/'))throw Error('Invalid animation library '+prefix)
      this.#libraries.set(prefix,library)
      for(const key of library.get_animation_list()){
        const name=prefix?prefix+'/'+key:key
        this.#animations.set(name,library.get_animation(key)!)
      }
    }
  }
  get_animation_library(name:string){return this.#libraries.get(name)??null}
  get_animation_library_list(){return [...this.#libraries.keys()].sort()}
  has_animation_library(name:string){return this.#libraries.has(name)}
  get_animation(name:string){return this.#animations.get(name)??null}
  get_animation_list(){return [...this.#animations.keys()].sort()}
  has_animation(name:string){return this.#animations.has(name)}
  get active(){return this.#active}
  set active(v:boolean){this.#active=v}
  get root_node(){return this.#root}
  set root_node(v:string){this.#root=v}
  get callback_mode_process(){return this.#mode}
  set callback_mode_process(v:number){
    if(![0,1,2].includes(v))throw RangeError('Animation callback mode')
    this.#mode=v
  }
  get callback_mode_method(){return this.#method}
  set callback_mode_method(v:number){
    if(v!==0&&v!==1)throw RangeError('Animation method mode')
    this.#method=v
  }
  advance(_delta:number){throw Error('Abstract AnimationMixer')}
  is_active(){return this.active}
  set_active(v:boolean){this.active=v}
  get_root_node(){return this.root_node}
  set_root_node(v:string){this.root_node=v}
  get_callback_mode_process(){return this.callback_mode_process}
  set_callback_mode_process(v:number){this.callback_mode_process=v}
  get_callback_mode_method(){return this.callback_mode_method}
  set_callback_mode_method(v:number){this.callback_mode_method=v}
}

export class AnimationPlayer extends AnimationMixer {
  readonly current_animation_changed=new Signal<[string]>(this)
  readonly animation_changed=new Signal<[string,string]>(this)
  readonly #queue:string[]=[]
  #bindings?:Binding[]
  #boundRoot?:Node
  #hasEvents=false
  #hasDiscrete=false
  #assigned=''
  #playing=false
  #first=false
  #position=0
  #speed=1
  #epoch=0
  autoplay=''
  speed_scale=1
  get root_node(){return super.root_node}
  set root_node(v:string){super.root_node=v;this.#bindings=undefined;this.#boundRoot=undefined}
  #clip(name:string){
    const clip=this.get_animation(name)
    if(!clip)throw Error('Unknown animation '+name)
    return clip
  }
  get current_animation_position(){return this.#position}
  get current_animation_length(){return this.get_animation(this.#assigned)?.length??0}
  get assigned_animation(){return this.#assigned}
  set assigned_animation(name:string){
    if(this.#playing)this.play(name)
    else if(name!==this.#assigned){
      this.#clip(name);this.#assigned=name;this.#bindings=undefined;this.#boundRoot=undefined;this.#position=0
      this.current_animation_changed.emit(name)
    }
  }
  get current_animation(){return this.#playing?this.#assigned:''}
  set current_animation(name:string){if(!name||name==='[stop]')this.stop();else this.play(name)}
  get_playing_speed(){return this.#playing?Math.fround(this.speed_scale*this.#speed):0}
  is_playing(){return this.#playing}
  play(name='',custom_blend=-1,custom_speed=1,from_end=false){
    if(custom_blend>0||!Number.isFinite(custom_speed))throw Error('Animation blending or speed unsupported')
    this.clear_queue()
    this.#start(name||this.#assigned,custom_speed,from_end)
  }
  #start(name:string,speed:number,backward:boolean){
    const clip=this.#clip(name)
    this.#speed=Math.fround(speed)
    const id=++this.#epoch
    if(name!==this.#assigned){
      this.#bindings=undefined;this.#boundRoot=undefined
      this.#assigned=name;this.#position=backward?clip.length:0
      this.current_animation_changed.emit(name)
      if(id!==this.#epoch)return
    }else if(backward&&this.#position<=0)this.#seek(clip.length,true,true,false)
    else if(!backward&&this.#position>=clip.length)this.#seek(0,true,true,false)
    else if(this.#playing)return
    this.#first=true;this.#playing=true
    this.animation_started.emit(name)
  }
  play_backwards(name='',blend=-1){this.play(name,blend,-1,true)}
  pause(){this.#epoch++;this.#playing=false;this.clear_queue()}
  stop(keep_state=false){
    this.#epoch++
    if(!keep_state&&this.#assigned)this.#seek(0,true,true,false)
    this.#position=0;this.#speed=1;this.#first=false
    this.current_animation_changed.emit('')
    this.#playing=false;this.clear_queue();this.#bindings=undefined;this.#boundRoot=undefined
  }
  queue(name:string){
    this.#clip(name)
    if(!this.#playing)this.play(name)
    else this.#queue.push(name)
  }
  get_queue(){return [...this.#queue]}
  clear_queue(){this.#queue.length=0}
  seek(time:number,update=false,update_only=false){
    this.#seek(time,update,update_only,true)
  }
  #seek(time:number,update:boolean,updateOnly:boolean,external:boolean){
    if(!this.active||!this.#assigned)return
    if(!Number.isFinite(time))throw RangeError('Non-finite time')
    this.#prime()
    const previous=this.#position
    this.#position=time
    if(update)this.#apply(previous,time,true,false,updateOnly,time<previous,external)
  }
  #prime(){
    if(!this.#first)return
    this.#first=false
    this.#apply(this.#position,this.#position,true)
  }
  #apply(previous:number,time:number,seek:boolean,wrapped=false,updateOnly=false,backwards=this.get_playing_speed()<0,externalSeek=false){
    const clip=this.#clip(this.#assigned)
    const id=this.#epoch
    let root=this.#boundRoot
    if(!root||!root.is_inside_tree()){
      root=this.#boundRoot=this.get_node(this.root_node)
      this.#bindings=undefined
    }
    let bindings=this.#bindings
    if(!bindings){
      bindings=this.#bindings=clip.tracks.filter(isPoseTrack).map(t=>bind(root!,t))
      this.#hasEvents=clip.tracks.some(t=>!isPoseTrack(t))
      this.#hasDiscrete=bindings.some(b=>b.track.update===1)
    }
    const needEvents=!updateOnly&&this.#hasEvents
    const opt=this.#hasDiscrete||needEvents?
      ({backwards,wrapped,initial:seek,externalSeek,immediate:this.callback_mode_method===1,valid:()=>id===this.#epoch} as EventOptions):undefined
    for(let i=0;i<bindings.length;i++){
      if(!bindings[i].node.is_inside_tree())bindings[i]=bind(root,bindings[i].track)
      const {property,track}=bindings[i]
      if(track.update===1){
        crossed(track,previous,time,opt!,j=>{if(id===this.#epoch)property.write(track.values[j])})
      }else property.write(sample(track,time))
      if(id!==this.#epoch)return
    }
    if(needEvents)dispatchAnimationEvents(root,clip,previous,time,opt!)
  }
  advance(delta:number){
    if(!this.active||!this.#playing)return
    if(!Number.isFinite(delta))throw RangeError('Non-finite animation step')
    const epoch=this.#epoch
    this.#prime()
    if(epoch!==this.#epoch)return
    const name=this.#assigned,clip=this.#clip(name),length=clip.length
    const previous=this.#position,speed=this.get_playing_speed()
    let time=previous+delta*speed,finished=false,wrapped=false
    if(clip.loop_mode===1){
      wrapped=time<0||time>=length
      time=mod(time,length)
    }else if(clip.loop_mode===2){
      if(time>length+1e-7||time< -1e-7)this.#speed=-this.#speed
      time=length-Math.abs(mod(time,2*length)-length)
    }else{
      time=Math.min(length,Math.max(0,time))
      if(speed<0&&time<=1e-7){time=0;finished=previous>0}
      if(speed>=0&&time>=length-1e-7){time=length;finished=previous<length}
    }
    this.#position=time
    this.#apply(previous,time,false,wrapped)
    if(epoch!==this.#epoch||!finished)return
    if(this.#queue.length){
      this.animation_finished.emit(name)
      if(epoch!==this.#epoch||!this.#queue.length)return
      const next=this.#queue[0]
      this.#start(next,1,false)
      this.#queue.shift()
      this.animation_changed.emit(name,next)
    }else{
      this.#playing=false
      this.animation_finished.emit(name)
      this.current_animation_changed.emit('')
    }
  }
  [afterReady](){
    if(this.autoplay&&this.has_animation(this.autoplay)){this.play(this.autoplay);this.#prime()}
  }
  [internalActive](physics:boolean){return this.active&&this.#playing&&this.callback_mode_process===(physics?0:1)}
  [internalStep](_physics:boolean,delta:number){this.advance(delta)}
  [leaving](){this.#bindings=undefined;this.#boundRoot=undefined}
  get_autoplay(){return this.autoplay}
  set_autoplay(v:string){this.autoplay=v}
  get_speed_scale(){return this.speed_scale}
  set_speed_scale(v:number){this.speed_scale=v}
  get_assigned_animation(){return this.assigned_animation}
  set_assigned_animation(v:string){this.assigned_animation=v}
  get_current_animation(){return this.current_animation}
  set_current_animation(v:string){this.current_animation=v}
  get_current_animation_length(){return this.current_animation_length}
  get_current_animation_position(){return this.current_animation_position}
}
