import {Resource} from './resource.js'
import {Signal,trackCallable} from './object.js'
import {Color,Vector2,markPacked} from './value.js'
import {typedArray} from './collection-tags.js'
import type {MotionValue} from './property.js'
import {isLiveTrack,isPoseTrack,keyAt,near,sample,type TrackKind,type ValueTrack} from './animation-track.js'
export {isLiveTrack,isPoseTrack,keyAt,near,sample,type ValueTrack} from './animation-track.js'

declare const GDMINI_TIMELINE_EVENTS:boolean
type Track={-readonly [K in keyof ValueTrack]:ValueTrack[K]}&{
  kind:TrackKind
  times:number[];values:MotionValue[];transitions:number[]
  handles?:[number,number,number,number][]
  offsets?:[number,number][]
  args?:MotionValue[][]
  integers?:boolean[]
}
type Marker=readonly [name:string,time:number,color:Color]
const kinds=['value','','','','','method','bezier','audio','animation'] as const
const f=Math.fround
function finite(n:number){
  if(!Number.isFinite(n))throw RangeError('Non-finite animation value')
  return n
}
function valid(v:unknown):v is MotionValue{
  return v===null||typeof v==='string'||typeof v==='boolean'||Number.isFinite(v)||
    v instanceof Color||v instanceof Vector2||v instanceof Resource
}
function validMethod(name:unknown):name is string {
  return typeof name==='string'&&!!name&&!name.startsWith('__')&&!(name in Object.prototype)&&
    !name.startsWith('gdmini_')&&!['prototype','_playAnimationCue','_setAnimationParameter','_getAnimationParameter'].includes(name)
}
function trackData(t:ValueTrack,length:number,loop:number):Track{
  const kind=t.kind??'value',n=t.times.length
  if(!kinds.includes(kind)||n!==t.values.length||n!==t.transitions.length||
      !Number.isInteger(t.interpolation)||t.interpolation<0||t.interpolation>6||![0,1,2].includes(t.update)||
      (kind==='bezier'&&t.handles?.length!==n)||(kind==='method'&&t.args?.length!==n)||
      (kind==='audio'&&t.offsets?.length!==n)||(t.integers&&t.integers.length!==n)||
      !t.times.every((s,i)=>Number.isFinite(s)&&(!i||s>t.times[i-1]))||!t.transitions.every(Number.isFinite))
    throw Error('Invalid animation keys '+t.path)
  const result:Track={...t,kind,length,loop,times:[...t.times],transitions:[...t.transitions],values:[...t.values],
    handles:t.handles?.map(h=>[h[0],h[1],h[2],h[3]]),args:t.args?.map(a=>[...a]),
    offsets:t.offsets?.map(o=>[o[0],o[1]]),integers:t.integers?[...t.integers]:undefined}
  return result
}

/** Keep per-resource storage separate from the serialized descriptor and
 * other clips that share it. Playback reads track arrays in place. */
class StoredAnimation extends Resource {
  readonly tracks:Track[]
  protected readonly markers:Marker[]
  #length:number
  #loop:number
  #step:number
  constructor(path='',length=1,loop=0,tracks:readonly ValueTrack[]=[],step=1/30,markers:readonly Marker[]=[]){
    super(path)
    if(!Number.isFinite(length)||length<=0||![0,1,2].includes(loop))throw RangeError('Animation duration or loop')
    this.#length=length;this.#loop=loop;this.#step=f(finite(step))
    this.tracks=tracks.map(t=>trackData(t,length,loop))
    this.markers=[...markers]
  }
  get length(){return this.#length}
  set length(n:number){
    this.#length=Math.max(.001,finite(n))
    for(const t of this.tracks)t.length=this.#length
    this.changed?.emit()
  }
  get loop_mode(){return this.#loop}
  set loop_mode(mode:number){
    if(![0,1,2].includes(mode))throw RangeError('Invalid loop mode')
    this.#loop=mode
    for(const t of this.tracks)t.loop=mode
    this.changed?.emit()
  }
  get step(){return this.#step}
  set step(n:number){this.#step=finite(f(n));this.changed?.emit()}
  get_length(){return this.length}
  get_loop_mode(){return this.loop_mode}
  get capture_included(){return this.tracks.some(t=>t.kind==='value'&&t.update===2)}
  clear(){this.tracks.length=0;this.#loop=0;this.#length=1;this.changed?.emit()}
}

type KeyData={value:MotionValue;handles?:[number,number,number,number];args?:MotionValue[];offsets?:[number,number]}
function keyData(t:Track,v:unknown,idx?:number):KeyData{
  switch(t.kind){
    case 'value':
      if(valid(v))return {value:v}
      break
    case 'bezier':
      if(Array.isArray(v)&&v.length===5&&v.every(Number.isFinite))
        return {value:f(v[0]),handles:[f(v[1]),f(v[2]),f(v[3]),f(v[4])]}
      break
    case 'method':
      if(v instanceof Map){
        const value=idx!==undefined&&!v.has('method')?t.values[idx]:v.get('method')
        const args=idx!==undefined&&!v.has('args')?t.args![idx]:v.get('args')
        if(validMethod(value)&&Array.isArray(args)&&args.every(valid))return {value,args:[...args]}
      }
      break
    case 'audio':
      if(v instanceof Map){
        const value=v.get('stream'),start=v.get('start_offset'),end=v.get('end_offset')
        if((value instanceof Resource||value===null)&&Number.isFinite(start)&&Number.isFinite(end))
          return {value,offsets:[f(start),f(end)]}
      }
      break
    case 'animation':
      if(typeof v==='string')return {value:v}
  }
  throw TypeError('Unsupported '+t.kind+' animation key')
}

function removeKey(t:Track,j:number){
  t.times.splice(j,1);t.values.splice(j,1);t.transitions.splice(j,1)
  t.args?.splice(j,1);t.handles?.splice(j,1);t.offsets?.splice(j,1)
  t.integers?.splice(j,1)
  if(t.integers)t.round=t.integers.length>0&&t.integers.every(Boolean)
}
function insertKey(t:Track,time:number,k:KeyData,transition:number,integer:boolean){
  let idx=keyAt(t,finite(time))
  const replace=idx>=0&&near(t.times[idx],time)
  if(!replace)idx++
  const count=replace?1:0
  // Replacing an approximate timestamp preserves its original easing.
  if(replace)transition=t.transitions[idx]
  if(!t.integers&&(integer||t.round))t.integers=t.times.map(()=>!!t.round)
  t.times.splice(idx,count,time);t.values.splice(idx,count,k.value)
  t.transitions.splice(idx,count,t.kind==='value'||t.kind==='method'?transition:1)
  if(k.args)t.args!.splice(idx,count,k.args)
  if(k.handles)t.handles!.splice(idx,count,k.handles)
  if(k.offsets)t.offsets!.splice(idx,count,k.offsets)
  if(t.integers){
    t.integers.splice(idx,count,integer)
    t.round=t.integers.every(Boolean)
  }
  return idx
}

/** Optional constructor and editing surface. A P5 pose-only export only
 * retains StoredAnimation and the fast sampling path. */
class EditableAnimation extends StoredAnimation {
  // Godot keeps its chronological list and its name lookups separately.
  // Duplicate names can be present at more than one time in the list.
  readonly #markerTimes=new Map(this.markers.map(([name,time])=>[name,time]))
  readonly #markerColors=new Map(this.markers.map(([name,,color])=>[name,color]))
  static get TYPE_VALUE(){return 0}
  static get TYPE_METHOD(){return 5}
  static get TYPE_BEZIER(){return 6}
  static get TYPE_AUDIO(){return 7}
  static get TYPE_ANIMATION(){return 8}
  static get INTERPOLATION_NEAREST(){return 0}
  static get INTERPOLATION_LINEAR(){return 1}
  static get INTERPOLATION_CUBIC(){return 2}
  static get INTERPOLATION_LINEAR_ANGLE(){return 3}
  static get INTERPOLATION_CUBIC_ANGLE(){return 4}
  static get INTERPOLATION_MAKIMA(){return 5}
  static get INTERPOLATION_MAKIMA_ANGLE(){return 6}
  static get UPDATE_CONTINUOUS(){return 0}
  static get UPDATE_DISCRETE(){return 1}
  static get UPDATE_CAPTURE(){return 2}
  static get FIND_MODE_NEAREST(){return 0}
  static get FIND_MODE_APPROX(){return 1}
  static get FIND_MODE_EXACT(){return 2}
  static get LOOP_NONE(){return 0}
  static get LOOP_LINEAR(){return 1}
  static get LOOP_PINGPONG(){return 2}
  duplicate(deep=false):Animation{
    if(deep)throw Error('Deep animation duplication is not linked')
    const markers=this.markers.map(([name,time]):Marker=>[name,time,this.get_marker_color(name)])
    return new Animation('',this.length,this.loop_mode,this.tracks,this.step,markers)
  }
  set_length(n:number){this.length=n}
  set_loop_mode(n:number){this.loop_mode=n}
  get_step(){return this.step}
  set_step(n:number){this.step=n}
  is_capture_included(){return this.capture_included}
  #track(i:number,kind?:TrackKind,key?:number){
    const t=this.tracks[i]
    if(!t||!Number.isInteger(i))throw RangeError('Invalid animation track '+i)
    if(kind&&t.kind!==kind)throw TypeError('Expected '+kind+' track')
    if(key!==undefined&&(!Number.isInteger(key)||key<0||key>=t.times.length))throw RangeError('Invalid animation key '+key)
    return t
  }
  add_track(type:number,at=-1){
    const kind=kinds[type]
    if(!kind||!Number.isInteger(type))throw RangeError('Unsupported 2D animation track '+type)
    if(at<0||at>=this.tracks.length)at=this.tracks.length
    const t:Track={kind,path:'',interpolation:1,update:0,length:this.length,loop:this.loop_mode,times:[],values:[],transitions:[]}
    if(kind==='bezier')t.handles=[]
    if(kind==='audio')t.offsets=[]
    if(kind==='method')t.args=[]
    this.tracks.splice(at,0,t)
    this.changed.emit()
    return at
  }
  remove_track(i:number){this.#track(i);this.tracks.splice(i,1);this.changed.emit()}
  get_track_count(){return this.tracks.length}
  track_get_type(i:number){return kinds.indexOf(this.#track(i).kind)}
  track_get_path(i:number){return this.#track(i).path}
  track_set_path(i:number,path:string){
    if(typeof path!=='string'||path.split(':').slice(1).some(s=>!validMethod(s)))throw Error('Invalid animation path '+path)
    this.#track(i).path=path
    this.changed.emit()
  }
  find_track(path:string,type:number){return this.tracks.findIndex(t=>t.path===path&&kinds[type]===t.kind)}
  track_move_up(i:number){if(i>=0&&i+1<this.tracks.length)this.track_swap(i,i+1);else this.changed.emit()}
  track_move_down(i:number){if(i>0&&i<this.tracks.length)this.track_swap(i,i-1);else this.changed.emit()}
  track_move_to(i:number,to:number){
    const t=this.#track(i)
    if(to<0||to>this.tracks.length||!Number.isInteger(to))throw RangeError('Track destination')
    if(i===to||i+1===to)return
    this.tracks.splice(i,1)
    this.tracks.splice(to>i?to-1:to,0,t)
    this.changed.emit()
  }
  track_swap(i:number,j:number){
    const t=this.#track(i),other=this.#track(j)
    if(i===j)return
    this.tracks[i]=other;this.tracks[j]=t;this.changed.emit()
  }
  track_set_imported(i:number,v:boolean){this.#track(i).imported=v}
  track_is_imported(i:number){return !!this.#track(i).imported}
  track_set_enabled(i:number,v:boolean){this.#track(i).enabled=v;this.changed.emit()}
  track_is_enabled(i:number){return this.#track(i).enabled!==false}
  track_set_interpolation_type(i:number,v:number){
    if(!Number.isInteger(v)||v<0||v>6)throw RangeError('Animation interpolation')
    this.#track(i).interpolation=v;this.changed.emit()
  }
  track_get_interpolation_type(i:number){return this.#track(i).interpolation}
  track_set_interpolation_loop_wrap(i:number,v:boolean){this.#track(i).wrap=v;this.changed.emit()}
  track_get_interpolation_loop_wrap(i:number){return this.#track(i).wrap!==false}
  value_track_set_update_mode(i:number,v:number){
    if(![0,1,2].includes(v))throw RangeError('Animation update mode')
    this.#track(i,'value').update=v;this.changed.emit()
  }
  value_track_get_update_mode(i:number){return this.#track(i,'value').update}
  value_track_interpolate(i:number,time:number,backward=false){return sample(this.#track(i,'value'),finite(time),backward)}
  track_get_key_count(i:number){return this.#track(i).times.length}
  track_get_key_time(i:number,j:number){return this.#track(i,undefined,j).times[j]}
  track_get_key_transition(i:number,j:number){return this.#track(i,undefined,j).transitions[j]}
  track_get_key_value(i:number,j:number):MotionValue|Map<string,unknown>|number[]{
    const t=this.#track(i,undefined,j),v=t.values[j]
    if(t.kind==='method')return new Map<string,unknown>([['method',v],['args',[...t.args![j]]]])
    if(t.kind==='bezier')return [v as number,...t.handles![j]]
    if(t.kind==='audio'){
      const [start,end]=t.offsets![j]
      return new Map<string,unknown>([['start_offset',start],['end_offset',end],['stream',v]])
    }
    return v
  }
  track_find_key(i:number,time:number,mode=0,limit=false,backward=false){
    const t=this.#track(i),idx=keyAt(t,finite(time),backward)
    if(idx<0||idx>=t.times.length)return -1
    const at=t.times[idx],match=near(at,time)
    if(mode===1&&!match||mode===2&&at!==time||limit&&!match&&(at< -1e-5||at>this.length+1e-5))return -1
    return idx
  }
  track_insert_key(i:number,time:number,v:unknown,transition=1,integer=false){
    const t=this.#track(i),idx=insertKey(t,time,keyData(t,v),finite(f(transition)),integer)
    this.changed.emit()
    return idx
  }
  track_remove_key(i:number,j:number){removeKey(this.#track(i,undefined,j),j);this.changed.emit()}
  track_remove_key_at_time(i:number,time:number){
    const j=this.track_find_key(i,time,1)
    if(j>=0)this.track_remove_key(i,j)
  }
  track_set_key_value(i:number,j:number,v:unknown,integer=false){
    const t=this.#track(i,undefined,j)
    insertKey(t,t.times[j],keyData(t,v,j),t.transitions[j],integer)
    this.changed.emit()
  }
  track_set_key_transition(i:number,j:number,v:number){
    const t=this.#track(i,undefined,j)
    if(t.kind==='value'||t.kind==='method')t.transitions[j]=finite(f(v))
    this.changed.emit()
  }
  track_set_key_time(i:number,j:number,time:number){
    finite(time)
    const t=this.#track(i,undefined,j),transition=t.transitions[j],integer=t.integers?.[j]??!!t.round
    const data={value:t.values[j],handles:t.handles?.[j],args:t.args?.[j],offsets:t.offsets?.[j]}
    removeKey(t,j)
    // 4.8 moves the existing key in place without a changed signal.
    insertKey(t,time,data,transition,integer)
  }
  copy_track(i:number,dest:Animation){
    const t=this.#track(i)
    const idx=dest.add_track(this.track_get_type(i))
    dest.track_set_path(idx,t.path)
    dest.track_set_imported(idx,!!t.imported)
    dest.track_set_enabled(idx,t.enabled!==false)
    dest.track_set_interpolation_type(idx,t.interpolation)
    dest.track_set_interpolation_loop_wrap(idx,t.wrap!==false)
    if(t.kind==='value')dest.value_track_set_update_mode(idx,t.update)
    for(let j=0;j<t.times.length;j++)
      dest.track_insert_key(idx,t.times[j],this.track_get_key_value(i,j),t.transitions[j],t.integers?.[j]??!!t.round)
  }
  method_track_get_name(i:number,j:number){return this.#track(i,'method',j).values[j] as string}
  method_track_get_params(i:number,j:number){return [...this.#track(i,'method',j).args![j]]}
  bezier_track_insert_key(i:number,time:number,value:number,a=new Vector2(),b=new Vector2()){
    this.#track(i,'bezier')
    return this.track_insert_key(i,time,[value,Math.min(0,a.x),a.y,Math.max(0,b.x),b.y])
  }
  bezier_track_set_key_value(i:number,j:number,v:number){
    this.#track(i,'bezier',j).values[j]=finite(f(v));this.changed.emit()
  }
  bezier_track_set_key_in_handle(i:number,j:number,h:Vector2,_ratio=1){
    const row=this.#track(i,'bezier',j).handles![j]
    row[0]=Math.min(0,finite(h.x));row[1]=finite(h.y);this.changed.emit()
  }
  bezier_track_set_key_out_handle(i:number,j:number,h:Vector2,_ratio=1){
    const row=this.#track(i,'bezier',j).handles![j]
    row[2]=Math.max(0,finite(h.x));row[3]=finite(h.y);this.changed.emit()
  }
  bezier_track_get_key_value(i:number,j:number){return this.#track(i,'bezier',j).values[j] as number}
  bezier_track_get_key_in_handle(i:number,j:number){
    const [x,y]=this.#track(i,'bezier',j).handles![j]
    return new Vector2(x,y)
  }
  bezier_track_get_key_out_handle(i:number,j:number){
    const [,,x,y]=this.#track(i,'bezier',j).handles![j]
    return new Vector2(x,y)
  }
  bezier_track_interpolate(i:number,time:number){return sample(this.#track(i,'bezier'),finite(time)) as number}
  audio_track_insert_key(i:number,time:number,stream:Resource|null,start=0,end=0){
    this.#track(i,'audio')
    return this.track_insert_key(i,time,new Map<string,unknown>([
      ['stream',stream],['start_offset',Math.max(0,start)],['end_offset',Math.max(0,end)]]))
  }
  audio_track_set_key_stream(i:number,j:number,stream:Resource|null){
    if(stream!==null&&!(stream instanceof Resource))throw TypeError('Expected audio resource')
    this.#track(i,'audio',j).values[j]=stream;this.changed.emit()
  }
  audio_track_set_key_start_offset(i:number,j:number,n:number){
    this.#track(i,'audio',j).offsets![j][0]=Math.max(0,finite(f(n)));this.changed.emit()
  }
  audio_track_set_key_end_offset(i:number,j:number,n:number){
    this.#track(i,'audio',j).offsets![j][1]=Math.max(0,finite(f(n)));this.changed.emit()
  }
  audio_track_get_key_stream(i:number,j:number){return this.#track(i,'audio',j).values[j] as Resource|null}
  audio_track_get_key_start_offset(i:number,j:number){return this.#track(i,'audio',j).offsets![j][0]}
  audio_track_get_key_end_offset(i:number,j:number){return this.#track(i,'audio',j).offsets![j][1]}
  animation_track_insert_key(i:number,time:number,name:string){
    this.#track(i,'animation')
    return this.track_insert_key(i,time,name)
  }
  animation_track_set_key_animation(i:number,j:number,name:string){
    this.#track(i,'animation',j).values[j]=name;this.changed.emit()
  }
  animation_track_get_key_animation(i:number,j:number){return this.#track(i,'animation',j).values[j] as string}
  #markerIndex(time:number){
    finite(time)
    return keyAt({times:this.markers.map(row=>row[1])},time)
  }
  add_marker(name:string,time:number){
    const i=this.#markerIndex(time),row=this.markers[i]
    const color=new Color(1,1,1)
    if(row&&near(row[1],time)){
      this.#markerTimes.delete(row[0])
      this.#markerColors.delete(row[0])
      this.markers[i]=[name,row[1],color]
    }else this.markers.splice(i+1,0,[name,time,color])
    this.#markerTimes.set(name,time)
    this.#markerColors.set(name,color)
  }
  remove_marker(name:string){
    const at=this.#markerTimes.get(name)
    if(at===undefined)return
    const idx=this.#markerIndex(at)
    if(idx<0||!near(this.markers[idx][1],at))return
    this.markers.splice(idx,1)
    this.#markerTimes.delete(name)
    this.#markerColors.delete(name)
  }
  has_marker(name:string){return this.#markerTimes.has(name)}
  get_marker_at_time(time:number){
    const row=this.markers[this.#markerIndex(time)]
    return row&&near(row[1],time)?row[0]:''
  }
  get_next_marker(time:number){return this.markers[this.#markerIndex(time)+1]?.[0]??''}
  get_prev_marker(time:number){return this.markers[this.#markerIndex(time)]?.[0]??''}
  get_marker_time(name:string){return this.#markerTimes.get(name)??-1}
  get_marker_names(){return markPacked(this.markers.map(row=>row[0]),34)}
  get_marker_color(name:string){return this.#markerColors.get(name)??new Color()}
  set_marker_color(name:string,color:Color){this.#markerColors.set(name,color)}
}
const ClipBase=(typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS?
  EditableAnimation:StoredAnimation) as typeof EditableAnimation
export class Animation extends ClipBase {}

export function validAnimationName(name:string,library=false){
  return typeof name==='string'&&(library||name.length>0)&&!/[/:,\[]/.test(name)
}

class StoredLibrary extends Resource {
  protected readonly clips:Map<string,Animation>
  constructor(path='',clips:readonly (readonly [string,Animation])[]=[]){
    super(path)
    this.clips=new Map(clips)
    if(this.clips.size!==clips.length)throw Error('Duplicate clip')
  }
  get_animation_list(){return typedArray([...this.clips.keys()].sort(),'StringName')}
  get_animation_list_size(){return this.clips.size}
  has_animation(name:string){return this.clips.has(name)}
  get_animation(name:string){return this.clips.get(name)??null}
}
class EditableLibrary extends StoredLibrary {
  readonly animation_added=new Signal<[string]>(this)
  readonly animation_removed=new Signal<[string]>(this)
  readonly animation_renamed=new Signal<[string,string]>(this)
  readonly animation_changed=new Signal<[string]>(this)
  readonly #listeners=new Map<string,()=>void>()
  constructor(path='',clips:readonly (readonly [string,Animation])[]=[]){
    super(path,clips)
    for(const [name,clip] of this.clips)this.#watch(name,clip)
  }
  duplicate(deep=false):AnimationLibrary{
    if(deep)throw Error('Deep library duplication is not linked')
    return new AnimationLibrary('',[...this.clips])
  }
  #watch(name:string,clip:Animation){
    const notify=trackCallable(()=>this.animation_changed.emit(name),this)
    this.#listeners.set(name,notify)
    clip.changed.connect(notify)
  }
  #detach(name:string,clip:Animation){
    clip.changed.disconnect(this.#listeners.get(name)!)
    this.#listeners.delete(name)
    this.clips.delete(name)
  }
  add_animation(name:string,clip:Animation){
    if(!validAnimationName(name)||!(clip instanceof Animation))return 31
    const old=this.clips.get(name)
    if(old){
      this.#detach(name,old)
      this.animation_removed.emit(name)
    }
    this.clips.set(name,clip)
    this.#watch(name,clip)
    this.animation_added.emit(name)
    this.notify_property_list_changed?.()
    return 0
  }
  remove_animation(name:string){
    const clip=this.clips.get(name)
    if(!clip)return
    this.#detach(name,clip)
    this.animation_removed.emit(name)
    this.notify_property_list_changed?.()
  }
  rename_animation(name:string,next:string){
    const clip=this.clips.get(name)
    if(!clip||!validAnimationName(next)||this.has_animation(next))return
    this.#detach(name,clip)
    this.clips.set(next,clip)
    this.#watch(next,clip)
    this.animation_renamed.emit(name,next)
  }
}
const LibraryBase=(typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS?
  EditableLibrary:StoredLibrary) as typeof EditableLibrary
export class AnimationLibrary extends LibraryBase {}

/** Sample without resolving nodes, mutating resources or dispatching events. */
export function samplePose(clip:Animation,at:number):Map<string,MotionValue>{
  const pose=new Map<string,MotionValue>()
  for(const t of clip.tracks)if(isPoseTrack(t)&&isLiveTrack(t))pose.set(t.path,sample(t,at))
  return pose
}
