import {Node,afterReady,internalActive,internalStep,leaving} from './tree.js'
import {alive,Signal,methodCallable,trackCallable} from './object.js'
import {Animation,AnimationLibrary,isLiveTrack,isPoseTrack,keyAt,near,sample,validAnimationName,type ValueTrack} from './animation.js'
import {PropertyChannel,type MotionValue} from './property.js'
import {markPacked,Vector2,Color} from './value.js'
import {typedArray} from './collection-tags.js'
import {angle_difference} from './game-math.js'
import {tweenProgress} from './easing.js'

declare const GDMINI_TIMELINE_EVENTS:boolean
const extended=typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS
const f=Math.fround
const mod=(v:number,m:number)=>v>=0?v%m:((v%m)+m)%m
type Binding={node:Node,track:ValueTrack,property:PropertyChannel}
type EventOptions={backwards?:boolean;wrapped?:boolean;initial?:boolean;externalSeek?:boolean;immediate?:boolean;
  nested?:Map<string,AnimationPlayer>;owner?:AnimationMixer;updateOnly?:boolean;
  start?:number;end?:number;bounce?:boolean;valid?:()=>boolean;include?:(path:string)=>boolean}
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
export function crossed(t:ValueTrack,previous:number,time:number,opt:EventOptions,hit:(i:number)=>void){
  if(opt.initial){
    const i=keyAt(t,time,opt.externalSeek&&opt.backwards&&isPoseTrack(t))
    if((t.times[i]===time||opt.externalSeek)&&i>=0&&i<t.times.length)hit(i)
    return
  }
  const visit=(lo:number,hi:number,backward=false,inclusive=false)=>{
    const start=backward||inclusive?keyAt(t,lo,true):keyAt(t,lo)+1
    const end=backward&&!inclusive?keyAt(t,hi,true)-1:keyAt(t,hi)
    if(backward){for(let i=end;i>=start;i--)hit(i)}
    else for(let i=start;i<=end;i++)hit(i)
  }
  const start=opt.start??0,end=opt.end??t.length??Infinity
  if(opt.wrapped){
    if(opt.backwards){visit(start,previous,true);visit(time,end,true,true)}
    else {visit(previous,end);visit(start,time,false,true)}
  }else if(opt.bounce){
    if(opt.backwards){visit(start,previous,true);visit(start,time)}
    else {visit(previous,end);visit(time,end,true)}
  }else if(opt.backwards)visit(time,previous,true)
  else visit(previous,time)
}
type CueTarget=Node&{_playAnimationCue(stream:MotionValue,start:number,end:number):void}
const nestedSeek=/* @__PURE__ */ new Set<AnimationPlayer>()
function nestedAnimation(target:AnimationPlayer,track:ValueTrack,i:number,time:number,options:EventOptions){
  if(target===options.owner||nestedSeek.has(target))return
  const name=track.values[i] as string,child=target.get_animation(name)
  if(name==='[stop]'||!child){
    if(!options.initial&&options.nested?.delete(track.path))target.stop()
    return
  }
  if(options.initial){
    const start=options.start??0,end=options.end??track.length!,length=end-start,relative=time-track.times[i]
    let at=Math.min(end,relative)
    if(child.loop_mode===0){
      if(!options.externalSeek&&(options.backwards?relative<start||near(relative,start):relative>end||near(relative,end)))return
    }else if(length>0)at=child.loop_mode===1?mod(relative-start,length)+start:
      end-Math.abs(mod(relative-start,2*length)-length)
    nestedSeek.add(target)
    try{
      if(options.externalSeek&&!target.is_playing()){
        target.assigned_animation=name
        target.seek(at,true,options.updateOnly)
        return
      }
      target.seek(at,false,options.updateOnly)
    }finally{nestedSeek.delete(target)}
  }
  target.play(name)
  options.nested?.set(track.path,target)
}
export function dispatchAnimationEvents(root:Node,clip:Animation,previous:number,time:number,options:EventOptions={}){
  for(const track of clip.tracks){
    if(!isLiveTrack(track)||isPoseTrack(track)||options.include&&!options.include(track.path))continue
    if(options.updateOnly&&track.kind!=='animation')continue
    if(track.kind==='method'){
      crossed(track,previous,time,options,i=>{
        if(options.valid&&!options.valid())return
        const target=root.get_node(track.path),value=track.values[i]
        const args=track.args![i]
        if(options.immediate)methodCallable(target,value as string)(...args)
        else target.call_deferred(value as string,...args)
      })
      continue
    }
    // Stream and child-player tracks take only the last crossed key. On a
    // seek they resume the cue already in effect at the destination time.
    let i=-1
    if(options.initial)i=keyAt(track,time)
    else crossed(track,previous,time,options,index=>{i=index})
    if(i<0||track.times[i]<0||track.times[i]>clip.length||options.valid&&!options.valid())continue
    const target=root.get_node(track.path)
    if(track.kind==='audio'){
      const value=track.values[i]
      if(value===null)continue
      const [start,end]=track.offsets![i]
      const offset=start+(options.initial?Math.max(0,time-track.times[i]):0)
      ;(target as CueTarget)._playAnimationCue(value,offset,end)
    }else if(track.kind==='animation'){
      if(!(target instanceof AnimationPlayer))throw TypeError('Expected nested AnimationPlayer')
      nestedAnimation(target,track,i,time,options)
    }
  }
}

// Keep optional layers free of computed method names. TypeScript otherwise
// moves private WeakMap initializers into those names and defeats tree shaking.
// Double underscores are reserved by the script linker.
export const mixLibraries='__mixLibraries'
export const refreshTracks=Symbol('refreshTracks')
export const fadeCapture='__fadeCapture'
const qualify=(prefix:string,key:string)=>prefix?prefix+'/'+key:key
function finite(n:number){
  if(!Number.isFinite(n))throw RangeError('Non-finite playback value')
  return n
}
type Capture={values:Map<string,MotionValue>,remain:number,duration:number,transition:number,ease:number}

/** A player and a tree may share resources, but each has its own index,
 * playback state and binding cache. Detach listeners on remove or disposal. */
const libraryIndex=Symbol('library index'),animationIndex=Symbol('animation index')
class MixerCore extends Node {
  readonly animation_started=new Signal<[string]>(this)
  readonly animation_finished=new Signal<[string]>(this)
  protected readonly [libraryIndex]=new Map<string,AnimationLibrary>()
  protected readonly [animationIndex]=new Map<string,Animation>()
  #root='..'
  #mode=1
  #active=true;
  [refreshTracks](){}
  __renamed(_from:string,_to:string){}
  protected __watchBook(prefix:string,book:AnimationLibrary){this[libraryIndex].set(prefix,book)}
  set gdmini_animations(entries:readonly (readonly [string,AnimationLibrary])[]){
    // Do not call subclass lifecycle hooks during base construction.
    for(const [prefix,library] of entries){
      if(this[libraryIndex].has(prefix)||!validAnimationName(prefix,true))throw Error('Invalid animation library '+prefix)
      this.__watchBook(prefix,library)
      for(const key of library.get_animation_list())this[animationIndex].set(qualify(prefix,key),library.get_animation(key)!)
    }
    if(entries.length)this.__linkedBooks()
  }
  protected __linkedBooks(){}
  get_animation_library(name:string){return this[libraryIndex].get(name)??null}
  get_animation_library_list(){return typedArray([...this[libraryIndex].keys()].sort(),'StringName')}
  has_animation_library(name:string){return this[libraryIndex].has(name)}
  get_animation(name:string){return this[animationIndex].get(name)??null}
  get_animation_list(){return markPacked([...this[animationIndex].keys()].sort(),34)}
  has_animation(name:string){return this[animationIndex].has(name)}
  clear_caches(){this[refreshTracks]()}
  get active(){return this.#active}
  set active(v:boolean){
    if(v===this.#active)return
    this.#active=v
    if(!v&&this.is_inside_tree())this.clear_caches()
  }
  get root_node(){return this.#root}
  set root_node(v:string){this.#root=v;this.clear_caches()}
  get callback_mode_process(){return this.#mode}
  set callback_mode_process(v:number){
    if(![0,1,2].includes(v))throw RangeError('Animation callback mode')
    if(v!==this.#mode&&this.active&&this.is_inside_tree())this.clear_caches()
    this.#mode=v
  }
  advance(_delta:number){throw Error('Abstract AnimationMixer')}
  is_active(){return this.active}
  set_active(v:boolean){this.active=v}
  get_root_node(){return this.root_node}
  set_root_node(v:string){this.root_node=v}
  get_callback_mode_process(){return this.callback_mode_process}
  set_callback_mode_process(v:number){this.callback_mode_process=v}
}

class EditableMixer extends MixerCore {
  static get ANIMATION_CALLBACK_MODE_PROCESS_PHYSICS(){return 0}
  static get ANIMATION_CALLBACK_MODE_PROCESS_IDLE(){return 1}
  static get ANIMATION_CALLBACK_MODE_PROCESS_MANUAL(){return 2}
  static get ANIMATION_CALLBACK_MODE_METHOD_DEFERRED(){return 0}
  static get ANIMATION_CALLBACK_MODE_METHOD_IMMEDIATE(){return 1}
  static get ANIMATION_CALLBACK_MODE_DISCRETE_DOMINANT(){return 0}
  static get ANIMATION_CALLBACK_MODE_DISCRETE_RECESSIVE(){return 1}
  static get ANIMATION_CALLBACK_MODE_DISCRETE_FORCE_CONTINUOUS(){return 2}
  readonly animation_list_changed=new Signal(this)
  readonly animation_libraries_updated=new Signal(this)
  readonly caches_cleared=new Signal(this)
  readonly mixer_applied=new Signal(this)
  readonly mixer_updated=new Signal(this)
  readonly #detach=new Map<string,()=>void>()
  protected readonly __nested=new Map<string,AnimationPlayer>()
  #source?:()=>void
  #method=0
  #discrete=1
  #deterministic=false
  #capture?:Capture;
  protected __linkedBooks(){this.animation_libraries_updated.emit()}
  __mixLibraries(source:AnimationMixer|null){
    this.#source?.()
    this.#source=undefined
    const sync=trackCallable(()=>{
      for(const remove of this.#detach.values())remove()
      this.#detach.clear()
      this[libraryIndex].clear()
      if(source)for(const key of source.get_animation_library_list())this[libraryIndex].set(key,source.get_animation_library(key)!)
      this.#index(true)
    },this)
    if(source){
      const invalidate=trackCallable(()=>this.clear_caches(),this)
      source.animation_list_changed.connect(sync)
      source.caches_cleared.connect(invalidate)
      this.#source=()=>{
        source.animation_list_changed.disconnect(sync)
        source.caches_cleared.disconnect(invalidate)
      }
    }
    sync()
  }
  #index(drop:boolean){
    this[animationIndex].clear()
    for(const [prefix,book] of this[libraryIndex])
      for(const name of book.get_animation_list())this[animationIndex].set(qualify(prefix,name),book.get_animation(name)!)
    if(drop)this.clear_caches()
    else this[refreshTracks]()
    this.animation_list_changed.emit()
  }
  protected __watchBook(prefix:string,book:AnimationLibrary){
    this[libraryIndex].set(prefix,book)
    const added=trackCallable(()=>this.#index(false),this)
    const removed=trackCallable(()=>this.#index(true),this)
    const changed=trackCallable(()=>this.clear_caches(),this)
    const rename=trackCallable((from:string,to:string)=>{
      this.#index(true)
      this.__renamed(qualify(prefix,from),qualify(prefix,to))
    },this)
    book.animation_added.connect(added)
    book.animation_removed.connect(removed)
    book.animation_renamed.connect(rename)
    book.animation_changed.connect(changed)
    this.#detach.set(prefix,()=>{
      book.animation_added.disconnect(added)
      book.animation_removed.disconnect(removed)
      book.animation_renamed.disconnect(rename)
      book.animation_changed.disconnect(changed)
    })
  }
  add_animation_library(prefix:string,book:AnimationLibrary){
    if(!validAnimationName(prefix,true)||!(book instanceof AnimationLibrary))return 31
    if(this[libraryIndex].has(prefix)||[...this[libraryIndex].values()].includes(book))return 32
    this.__watchBook(prefix,book)
    this.#index(false)
    this.notify_property_list_changed?.()
    return 0
  }
  remove_animation_library(prefix:string){
    if(!this[libraryIndex].delete(prefix))return
    this.#detach.get(prefix)?.()
    this.#detach.delete(prefix)
    this.#index(true)
    this.notify_property_list_changed?.()
  }
  rename_animation_library(prefix:string,next:string){
    const book=this[libraryIndex].get(prefix)
    if(!book||!validAnimationName(next,true)||this[libraryIndex].has(next))return
    this.#detach.get(prefix)?.()
    this.#detach.delete(prefix)
    this[libraryIndex].delete(prefix)
    this.__watchBook(next,book)
    for(const name of book.get_animation_list())this.__renamed(qualify(prefix,name),qualify(next,name))
    this.#index(true)
    this.notify_property_list_changed?.()
  }
  find_animation(clip:Animation){
    for(const [key,value] of this[animationIndex])if(value===clip)return key
    return ''
  }
  find_animation_library(clip:Animation){
    const name=this.find_animation(clip),slash=name.indexOf('/')
    return slash<0?'':name.slice(0,slash)
  }
  protected __clearNested(){
    if(!this.__nested.size)return
    const players=new Set(this.__nested.values())
    this.__nested.clear()
    for(const player of players)if(player[alive])player.stop(true)
  }
  protected __clearPlayback(){
    this.__clearNested()
    this.#capture=undefined
  }
  clear_caches(){
    this.__clearPlayback()
    super.clear_caches()
    this.caches_cleared.emit()
  }
  capture(name:string,duration:number,transition=0,ease=0){
    if(!this.active||finite(duration)<=0)return
    if(!Number.isInteger(transition)||transition<0||transition>11||![0,1,2,3].includes(ease))throw RangeError('Invalid capture easing')
    const clip=this.get_animation(name)
    if(!clip)return
    const values=new Map<string,MotionValue>()
    for(const track of clip.tracks)if(track.update===2&&isLiveTrack(track))
      values.set(track.path,bindAnimationProperty(this.get_node(this.root_node),track.path).read())
    this.#capture=values.size?{values,duration,remain:1,transition,ease}:undefined
  }
  __fadeCapture(delta:number){
    const state=this.#capture
    if(!state)return
    state.remain=f(state.remain-delta/state.duration)
    if(state.remain<1e-5){this.#capture=undefined;return}
    return {values:state.values,weight:f(tweenProgress(state.transition,state.ease,state.remain))}
  }
  get callback_mode_method(){return this.#method}
  set callback_mode_method(v:number){
    if(v!==0&&v!==1)throw RangeError('Animation method mode')
    this.#method=v;this.mixer_updated.emit()
  }
  get callback_mode_discrete(){return this.#discrete}
  set callback_mode_discrete(v:number){
    if(![0,1,2].includes(v))throw RangeError('Animation discrete mode')
    this.#discrete=v;this.clear_caches();this.mixer_updated.emit()
  }
  get deterministic(){return this.#deterministic}
  set deterministic(v:boolean){this.#deterministic=v;this.clear_caches()}
  is_deterministic(){return this.deterministic}
  set_deterministic(v:boolean){this.deterministic=v}
  get_callback_mode_method(){return this.callback_mode_method}
  set_callback_mode_method(v:number){this.callback_mode_method=v}
  get_callback_mode_discrete(){return this.callback_mode_discrete}
  set_callback_mode_discrete(v:number){this.callback_mode_discrete=v}
}
const MixerBase=(typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS?
  EditableMixer:MixerCore) as typeof EditableMixer
export class AnimationMixer extends MixerBase {
  constructor(libraries:readonly (readonly [string,AnimationLibrary])[]=[]){
    super()
    this.gdmini_animations=libraries
  }
}

type Clock={name:string;pos:number;speed:number;start:number;end:number}
type Fade={clock:Clock;left:number;duration:number}
type Frame={clip:Animation;previous:number;time:number;events:EventOptions;done:boolean;notify:boolean;weight:number}
type BoundClip={bindings:Binding[],events:boolean}
type BlendRow={property:PropertyChannel,values:{value:MotionValue,weight:number}[],total:number,discrete:boolean,
  base:MotionValue,round:boolean,angle:boolean}

function startOf(state:Clock,length:number){return state.start>=0&&state.start<length?state.start:0}
function endOf(state:Clock,length:number){return state.end>=0&&state.end<=length?state.end:length}
function backwards(n:number){return n<0||Object.is(n,-0)}
function frame(state:Clock,clip:Animation,delta:number,scale:number,weight:number,initial=false,externalSeek=false):Frame{
  const start=startOf(state,clip.length),end=endOf(state,clip.length),length=end-start,previous=state.pos
  const speed=f(state.speed*scale),reverse=backwards(speed)
  let time=previous+delta*speed,wrapped=false,bounce=false,done=false,notify=false
  if(clip.loop_mode===1&&length>0){
    wrapped=time<start||time>=end
    time=start+mod(time-start,length)
  }else if(clip.loop_mode===2&&length>0){
    bounce=time>end&&!near(time,end)||time<start&&!near(time,start)
    if(bounce)state.speed=-state.speed
    time=end-Math.abs(mod(time-start,2*length)-length)
  }else{
    time=Math.min(end,Math.max(start,time))
    const edge=reverse?start:end
    done=near(time,edge)&&(reverse?previous>=edge:previous<=edge)
    if(done){time=edge;notify=!near(previous,edge)}
  }
  state.pos=time
  return {clip,previous,time:initial&&!externalSeek?previous:time,weight,done,notify,
    events:{initial,externalSeek,start,end,wrapped,bounce,backwards:externalSeek?backwards(delta):backwards(speed*delta)}}
}

function mix(row:BlendRow,deterministic:boolean){
  const {values,base}=row
  if(!values.length)return base
  const first=values[0].value
  // In the default, normalized mode, only clips containing this path
  // participate. Deterministic weights retain the unfilled RESET fraction.
  const norm=deterministic?1:row.total
  if(typeof first==='number'||typeof first==='boolean'){
    const rest=Number(base),angle=row.angle
    let result=rest
    for(const {value,weight} of values){
      const delta=angle?angle_difference(rest,Number(value)):Number(value)-rest
      result+=delta*f(weight/norm)
    }
    if(typeof first==='boolean')return f(result)>=.5
    if(angle)return mod(result,Math.PI*2)
    return row.round?Math.sign(result)*Math.round(Math.abs(result)):result
  }
  if(first instanceof Vector2||first instanceof Color){
    const component=(field:string)=>{
      const initial=Reflect.get(base as object,field)
      let result=initial
      for(const {value,weight} of values)result=f(result+f((Reflect.get(value as object,field)-initial)*f(weight/norm)))
      return result
    }
    return first instanceof Vector2?new Vector2(component('x'),component('y')):
      new Color(component('r'),component('g'),component('b'),component('a'))
  }
  return values[values.length-1].value
}
function zeroLike(v:MotionValue):MotionValue{
  if(v instanceof Vector2)return new Vector2()
  if(v instanceof Color)return new Color(0,0,0,0)
  return typeof v==='number'?0:typeof v==='boolean'?false:typeof v==='string'?'':null
}
function restValue(track:ValueTrack,reset?:readonly ValueTrack[]){
  const rest=reset?.find(t=>t.kind===track.kind&&t.path===track.path&&isLiveTrack(t))
  return rest?rest.values[0]:zeroLike(track.values[0])
}

const clockState=Symbol('animation state')
const startPlayback=Symbol('start playback')
function validSection(start:number,end:number){
  return Number.isFinite(start)&&Number.isFinite(end)&&(start<0||end<0||start<end&&!near(start,end))
}
abstract class PlaybackState extends AnimationMixer {
  protected readonly [clockState]:Clock={name:'',pos:0,start:-1,end:-1,speed:1}
  autoplay=''
  clear_cache_on_stop=true;
  protected abstract [startPlayback](name:string,start:number,end:number,blend:number,speed:number,fromEnd:boolean,queued?:boolean):void
  abstract get assigned_animation():string
  abstract get current_animation_length():number
  abstract is_animation_active():boolean
}

abstract class TransitionControls extends PlaybackState {
  readonly #next=new Map<string,string>()
  readonly #blends=new Map<string,Map<string,number>>()
  playback_default_blend_time=0
  #autoCapture=true
  playback_auto_capture_duration=-1
  playback_auto_capture_transition_type=0
  playback_auto_capture_ease_type=0;
  __renamed(from:string,to:string){
    if(this.autoplay===from)this.autoplay=to
    const source=this.#blends.get(from)
    if(source){this.#blends.delete(from);this.#blends.set(to,source)}
    for(const row of this.#blends.values()){
      const duration=row.get(from)
      if(duration!==undefined){row.delete(from);row.set(to,duration)}
    }
  }
  get_section_start_time(){return this.is_animation_active()?startOf(this[clockState],this.current_animation_length):this[clockState].start}
  get_section_end_time(){return this.is_animation_active()?endOf(this[clockState],this.current_animation_length):this[clockState].end}
  has_section(){return this[clockState].start>=0||this[clockState].end>=0}
  reset_section(){this[clockState].start=-1;this[clockState].end=-1}
  set_section(start=-1,end=-1){
    if(!this.is_animation_active()||!validSection(start,end))return
    this[clockState].start=start;this[clockState].end=end
    this[clockState].pos=Math.max(this.get_section_start_time(),Math.min(this.get_section_end_time(),this[clockState].pos))
  }
  #markers(clip:Animation|null,from:string,to:string):[number,number]|null{
    if(!clip||from&&(!clip.has_marker(from)||from===to)||to&&!clip.has_marker(to))return null
    return [from?clip.get_marker_time(from):-1,to?clip.get_marker_time(to):-1]
  }
  set_section_with_markers(from='',to=''){
    if(!this.is_animation_active())return
    const times=this.#markers(this.get_animation(this.assigned_animation),from,to)
    if(times)this.set_section(...times)
  }
  play_section(name='',start=-1,end=-1,blend=-1,speed=1,fromEnd=false){
    this[startPlayback](name||this.assigned_animation,start,end,blend,speed,fromEnd)
  }
  play_section_backwards(name='',start=-1,end=-1,blend=-1){
    this.play_section(name,start,end,blend,-1,true)
  }
  play_section_with_markers(name='',from='',to='',blend=-1,speed=1,fromEnd=false){
    const times=this.#markers(this.get_animation(name||this.assigned_animation),from,to)
    if(times)this.play_section(name,...times,blend,speed,fromEnd)
  }
  play_section_with_markers_backwards(name='',from='',to='',blend=-1){
    this.play_section_with_markers(name,from,to,blend,-1,true)
  }
  animation_set_next(from:string,to:string){
    if(!this.has_animation(from))return
    this.#next.set(from,to)
  }
  animation_get_next(from:string){return this.#next.get(from)??''}
  get_blend_time(from:string,to:string){return this.#blends.get(from)?.get(to)??0}
  set_blend_time(from:string,to:string,duration:number){
    if(!this.has_animation(from)||!this.has_animation(to)||duration<0)return
    this.#blendTime(from,to,duration)
  }
  #blendTime(from:string,to:string,duration:number){
    if(finite(duration)<0)throw RangeError('Negative animation blend time')
    if(near(duration,0)){this.#blends.get(from)?.delete(to);return}
    const pairs=this.#blends.get(from)??new Map<string,number>()
    pairs.set(to,duration)
    this.#blends.set(from,pairs)
  }
  set gdmini_playback(data:{next?:[string,string];blends?:[string,string,number][]}){
    if(data.next)this.#next.set(...data.next)
    if(data.blends)for(const [from,to,duration] of data.blends)this.#blendTime(from,to,f(duration))
  }
  get_default_blend_time(){return this.playback_default_blend_time}
  set_default_blend_time(duration:number){this.playback_default_blend_time=finite(duration)}
  get playback_auto_capture(){return this.#autoCapture}
  set playback_auto_capture(v:boolean){this.#autoCapture=v;this.notify_property_list_changed?.()}
  set_auto_capture(v:boolean){this.playback_auto_capture=v}
  is_auto_capture(){return this.playback_auto_capture}
  set_auto_capture_duration(v:number){this.playback_auto_capture_duration=finite(v)}
  get_auto_capture_duration(){return this.playback_auto_capture_duration}
  set_auto_capture_transition_type(v:number){this.playback_auto_capture_transition_type=v}
  get_auto_capture_transition_type(){return this.playback_auto_capture_transition_type}
  set_auto_capture_ease_type(v:number){this.playback_auto_capture_ease_type=v}
  get_auto_capture_ease_type(){return this.playback_auto_capture_ease_type}
  set_clear_cache_on_stop_enabled(v:boolean){this.clear_cache_on_stop=v}
  is_clear_cache_on_stop_enabled(){return this.clear_cache_on_stop}
  play_with_capture(name='',duration=-1,blend=-1,speed=1,fromEnd=false,transition=0,ease=0){
    const key=name||this.assigned_animation
    this.__captureClip(key,fromEnd,duration,transition,ease)
    this[startPlayback](key,-1,-1,blend,speed,fromEnd)
  }
  protected __captureClip(name:string,fromEnd:boolean,duration:number,transition:number,ease:number){
    const clip=this.get_animation(name)
    if(!clip?.capture_included)return
    if(duration<0){
      const pos=this.assigned_animation===name?this[clockState].pos:fromEnd?clip.length:0
      duration=0
      for(const t of clip.tracks)if(t.update===2&&t.times.length)
        duration=Math.max(duration,fromEnd?pos-t.times[t.times.length-1]:t.times[0]-pos)
    }
    if(!near(duration,0))this.capture(name,duration,transition,ease)
  }
  set_process_callback(mode:number){this.callback_mode_process=mode}
  get_process_callback(){return this.callback_mode_process}
  set_method_call_mode(mode:number){this.callback_mode_method=mode}
  get_method_call_mode(){return this.callback_mode_method}
  set_root(path:string){this.root_node=path}
  get_root(){return this.root_node}
}
const PlayerBase=(typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS?
  TransitionControls:PlaybackState) as typeof TransitionControls

export class AnimationPlayer extends PlayerBase {
  readonly current_animation_changed=new Signal<[string]>(this)
  readonly animation_changed=new Signal<[string,string]>(this)
  readonly #queue:string[]=[]
  readonly #fades:Fade[]=[]
  readonly #bindings=new Map<Animation,BoundClip>()
  #boundRoot?:Node
  #playing=false
  #enabled=false
  #first=false
  #seeked=false
  #scale=1
  #epoch=0;
  [refreshTracks](){this.#bindings.clear();this.#boundRoot=undefined}
  is_animation_active(){return this.#enabled}
  get current_animation_position(){return this.#enabled?this[clockState].pos:0}
  get current_animation_length(){return this.#enabled?this.get_animation(this[clockState].name)?.length??0:0}
  get assigned_animation(){return this[clockState].name}
  set assigned_animation(name:string){
    const clock=this[clockState]
    if(this.#playing)this.play(name,-1,clock.speed,backwards(clock.speed))
    else{
      if(!this.has_animation(name))return
      this.#enabled=true
      clock.name=name;clock.pos=0;clock.start=clock.end=-1
      this.current_animation_changed.emit(name)
    }
  }
  get current_animation(){return this.#playing?this[clockState].name:''}
  set current_animation(name:string){
    if(!name||name==='[stop]'){
      if(this.#playing)this.call_deferred('stop',false)
    }else if(!this.#playing)this.play(name)
    else if(this[clockState].name!==name)this.assigned_animation=name
  }
  get speed_scale(){return this.#scale}
  set speed_scale(value:number){this.#scale=finite(f(value))}
  get_playing_speed(){return this.#playing?f(this.#scale*this[clockState].speed):0}
  is_playing(){return this.#playing}
  play(name='',custom_blend=-1,custom_speed=1,from_end=false){
    this.#play(name,custom_blend,custom_speed,from_end,false)
  }
  #play(name:string,blend:number,speed:number,fromEnd:boolean,queued:boolean){
    const key=name||this.assigned_animation
    if(extended&&this.playback_auto_capture)this.__captureClip(key,fromEnd,this.playback_auto_capture_duration,
      this.playback_auto_capture_transition_type,this.playback_auto_capture_ease_type)
    this[startPlayback](key,-1,-1,blend,speed,fromEnd,queued)
  }
  #amount(){
    let current=1
    for(const fade of this.#fades)current=f(current-fade.left)
    return Math.max(0,current)
  }
  protected [startPlayback](name:string,start:number,end:number,blend:number,speed:number,fromEnd:boolean,queued=false){
    const clip=this.get_animation(name),clock=this[clockState]
    if(!clip||!validSection(start,end))return
    finite(blend);finite(speed)
    if(extended&&this.#enabled&&this.has_animation(clock.name)){
      const duration=blend>=0?blend:this.get_blend_time(clock.name,name)||this.get_blend_time('*',name)||
        this.get_blend_time(clock.name,'*')||this.playback_default_blend_time
      if(duration>1e-5)this.#fades.push({clock:{...clock},left:this.#amount(),duration})
      else this.#fades.length=0
    }
    if(extended&&this.current_animation!==name)this.__clearNested()
    this.#enabled=true
    clock.speed=f(speed);clock.start=start;clock.end=end
    const low=startOf(clock,clip.length),high=endOf(clock,clip.length),id=++this.#epoch
    if(!queued)this.clear_queue()
    if(name!==clock.name){
      clock.name=name;clock.pos=fromEnd?high:low
      this.current_animation_changed.emit(name)
      if(id!==this.#epoch)return
    }else if(fromEnd&&(clock.pos<=low||near(clock.pos,low)))this.#seek(high,true,true,false)
    else if(!fromEnd&&(clock.pos>=high||near(clock.pos,high)))this.#seek(low,true,true,false)
    else if(this.#playing)return
    this.#seeked=false
    this.#first=true;this.#playing=true
    this.animation_started.emit(name)
    const next=extended&&this.animation_get_next(name)
    if(id===this.#epoch&&next&&this.has_animation(next))this.queue(next)
  }
  play_backwards(name='',blend=-1){this.play(name,blend,-1,true)}
  #clearStopped(){
    if(this.clear_cache_on_stop)this.clear_caches()
    else if(extended)this.__clearPlayback()
  }
  pause(){
    this.#epoch++;this.#playing=false;this.clear_queue()
    this.#clearStopped()
  }
  stop(keep_state=false){
    this.#epoch++
    this.#clearStopped()
    this.#fades.length=0
    const start=this.#enabled?startOf(this[clockState],this.current_animation_length):0
    if(!keep_state&&this.assigned_animation)this.#seek(start,true,true,false)
    this[clockState].pos=start;this[clockState].speed=1;this.#first=false;this.#enabled=false
    this.current_animation_changed.emit('')
    this.#playing=false;this.clear_queue()
  }
  queue(name:string){
    if(!this.#playing)this.play(name)
    else this.#queue.push(name)
  }
  get_queue(){return typedArray([...this.#queue],'StringName')}
  clear_queue(){this.#queue.length=0}
  seek(time:number,update=false,update_only=false){
    this.#seek(time,update,update_only,true)
  }
  #seek(time:number,update:boolean,updateOnly:boolean,external:boolean){
    if(!this.active||!this.assigned_animation)return
    finite(time)
    const reverse=time<this[clockState].pos
    this.#prime()
    this.#enabled=true
    this[clockState].pos=time
    this.#seeked=external
    if(update){
      this.#process(reverse?-0:0,false,updateOnly,true)
      this.#seeked=false
    }
  }
  #prime(){
    if(!this.#first)return
    this.#first=false
    this.#process(0,true,false,false)
  }
  #bind(root:Node,clip:Animation){
    let cached=this.#bindings.get(clip)
    if(!cached){
      const bindings:Binding[]=[]
      let events=false
      for(const t of clip.tracks){
        if(!isLiveTrack(t))continue
        if(isPoseTrack(t))bindings.push(bind(root,t))
        else events=true
      }
      cached={bindings,events}
      this.#bindings.set(clip,cached)
    }
    return cached
  }
  #apply(frames:Frame[],dt:number,updateOnly:boolean){
    const epoch=this.#epoch
    let root=this.#boundRoot
    if(!root||!root.is_inside_tree()){
      root=this.get_node_or_null(this.root_node)??undefined
      if(!root)return
      this.#boundRoot=root
      this.#bindings.clear()
    }
    const capture=extended?this.__fadeCapture(Math.abs(this.speed_scale)*dt):undefined
    const mixed=extended&&(frames.length>1||!!capture||this.deterministic)
    const rows=mixed?new Map<string,BlendRow>():undefined
    const reset=rows?this.get_animation('RESET')?.tracks:undefined
    const rowFor=(binding:Binding)=>{
      const {track,property}=binding
      let row=rows!.get(track.path)
      if(!row){
        row={property,values:[],total:0,discrete:false,round:!!track.round,
          angle:[3,4,6].includes(track.interpolation),base:restValue(track,reset)}
        rows!.set(track.path,row)
      }
      return row
    }
    for(const part of frames){
      const {clip,time,previous,events}=part
      const weight=f(part.weight*(capture?1-capture.weight:1))
      if(Math.abs(weight)<f(1e-5))continue
      const cached=this.#bind(root,clip),bindings=cached.bindings
      for(let i=0;i<bindings.length;i++){
        if(!bindings[i].node.is_inside_tree())bindings[i]=bind(root,bindings[i].track)
        const binding=bindings[i],{track,property}=binding
        const row=rows?rowFor(binding):undefined
        if(row)row.total=f(row.total+weight)
        if(track.update===1&&this.callback_mode_discrete!==2){
          crossed(track,previous,time,events,j=>{
            if(epoch===this.#epoch){
              property.write(track.values[j])
              if(row)row.discrete=true
            }
          })
        }else{
          const value=sample(track,time,track.update===1&&events.backwards)??(row?row.base:restValue(track,this.get_animation('RESET')?.tracks))
          if(row)row.values.push({value,weight})
          else property.write(value)
        }
        if(epoch!==this.#epoch)return
      }
      if(extended&&cached.events){
        dispatchAnimationEvents(root,clip,previous,time,{...events,owner:this,nested:this.__nested,updateOnly,
          immediate:this.callback_mode_method===1,valid:()=>epoch===this.#epoch})
        if(epoch!==this.#epoch)return
      }
    }
    if(!rows)return
    if(capture){
      for(const [path,value] of capture.values){
        let row=rows.get(path)
        if(!row){
          const track=frames[0].clip.tracks.find(t=>t.path===path&&isPoseTrack(t))
          if(!track)continue
          row=rowFor(bind(root,track))
        }
        row.total=f(row.total+capture.weight)
        row.values.push({value,weight:capture.weight})
      }
    }
    if(this.deterministic){
      for(const name of this.get_animation_list())for(const binding of this.#bind(root,this.get_animation(name)!).bindings)
        if(binding.track.update!==1||this.callback_mode_discrete===2)rowFor(binding)
    }
    for(const row of rows.values()){
      if(row.discrete&&this.callback_mode_discrete===0||!row.values.length&&(!this.deterministic||row.discrete))continue
      row.property.write(mix(row,this.deterministic))
      if(epoch!==this.#epoch)return
    }
  }
  advance(delta:number){
    finite(delta)
    const epoch=this.#epoch
    this.#prime()
    if(epoch===this.#epoch)this.#process(delta,false,false,false)
  }
  #process(delta:number,first:boolean,updateOnly:boolean,seeking:boolean){
    if(!this.#enabled)return
    const name=this.assigned_animation,clip=this.get_animation(name)
    if(!clip){this.stop(true);return}
    const epoch=this.#epoch
    const current=frame(this[clockState],clip,delta,this.speed_scale,this.#amount(),first||seeking||this.#seeked,this.#seeked&&!first)
    if(delta!==0)this.#seeked=false
    const frames=[current]
    if(current.done){
      current.weight=1
      this.#fades.length=0
    }else if(extended&&this.#fades.length){
      for(let i=0;i<this.#fades.length;){
        const fade=this.#fades[i],old=this.get_animation(fade.clock.name)
        fade.left=f(Math.max(0,fade.left-Math.abs(delta*this.speed_scale)/fade.duration))
        if(fade.left<1e-5||!old){
          this.#fades.splice(i,1)
          fade.left=f(1e-5)
        }else i++
        if(old)frames.push(frame(fade.clock,old,delta,this.speed_scale,fade.left))
      }
    }
    this.#apply(frames,delta,updateOnly)
    if(epoch===this.#epoch&&current.done){
      if(this.#queue.length){
        if(current.notify)this.animation_finished.emit(name)
        if(epoch===this.#epoch&&this.#queue.length){
          const next=this.#queue[0]
          this.#play(next,-1,1,false,true)
          this.#queue.shift()
          if(current.notify)this.animation_changed.emit(name,this.assigned_animation)
        }
      }else{
        this.#clearStopped()
        this.#playing=false
        if(current.notify){
          this.animation_finished.emit(name)
          this.current_animation_changed.emit('')
        }
      }
    }
    if(extended)this.mixer_applied.emit()
  }
  [afterReady](){
    if(this.autoplay&&this.has_animation(this.autoplay)){this.play(this.autoplay);this.#prime()}
  }
  [internalActive](physics:boolean){return this.active&&this.#playing&&this.callback_mode_process===(physics?0:1)}
  [internalStep](_physics:boolean,delta:number){this.advance(delta)}
  [leaving](){if(extended)this.__clearPlayback();this[refreshTracks]()}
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
