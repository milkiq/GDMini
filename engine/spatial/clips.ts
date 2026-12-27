import {Signal,trackCallable} from '../object.js'
import {Color,Quaternion,Vector2,Vector3} from '../value.js'
import {array,copyContainer,Dictionary} from './containers.js'
import {DataObject} from './resources.js'
import {AUDIO,POSITION,ROTATION,SCALE,VALUE,epsilon,keyAt,sample,type Track} from './tracks.js'

type Marker={name:string,time:number,color:Color}
const white=/* @__PURE__ */new Color(1,1,1)
const valid=(s:string)=>!/[/:,\[]/.test(s)
function copyTrack(t:Track){
  return {...t,keys:t.keys.map(k=>({...k,value:copyContainer(k.value)}))}
}

export class Animation extends DataObject {
  readonly changed=new Signal(this)
  override resource_name=''
  step=1/30
  private $length=1
  private $loop=0
  readonly $tracks:Track[]=[]
  private $markers:Marker[]=[]
  get length(){return this.$length}
  set length(t:number){this.$length=Math.max(.001,t);this.changed.emit()}
  get loop_mode(){return this.$loop}
  set loop_mode(mode:number){this.$loop=mode;this.changed.emit()}
  get capture_included(){return this.$tracks.some(t=>t.type===VALUE&&t.mode===2)}
  set gdmini_tracks(tracks:any[][]){
    for(const [type,path,enabled,interpolation,wrap,mode,imported,keys] of tracks){
      this.$tracks.push({type,path,enabled,interpolation,wrap,mode,imported,
        keys:keys.map(([time,value,transition,integer]:any[])=>({time,value,transition,integer}))})
    }
  }
  set gdmini_markers(markers:[string,number,Color][]){
    this.$markers=markers.map(([name,time,color])=>({name,time,color}))
  }
  duplicate(deep=false){
    const c=new Animation(this.$world,this.$kind)
    c.resource_name=this.resource_name
    c.length=this.length;c.loop_mode=this.loop_mode;c.step=this.step
    c.$markers=this.$markers.map(m=>({...m}))
    for(const t of this.$tracks){
      const copy=copyTrack(t)
      if(deep)for(const k of copy.keys)if(k.value instanceof DataObject)k.value=k.value.duplicate(true)
      c.$tracks.push(copy)
    }
    return c
  }
  clear(){
    this.$tracks.length=0;this.$markers.length=0
    this.$length=1;this.$loop=0
    this.changed.emit()
  }
  add_track(type:number,at=-1){
    if(type<0||type>8)throw RangeError('Unsupported spatial track '+type)
    if(at<0||at>this.$tracks.length)at=this.$tracks.length
    this.$tracks.splice(at,0,{type,path:'',enabled:true,interpolation:1,wrap:true,mode:0,imported:false,keys:[]})
    this.changed.emit()
    return at
  }
  remove_track(i:number){this.$tracks.splice(i,1);this.changed.emit()}
  copy_track(i:number,destination:Animation){destination.$tracks.push(copyTrack(this.$tracks[i]));destination.changed.emit()}
  find_track(path:string,type:number){return this.$tracks.findIndex(t=>t.path===path&&t.type===type)}
  get_track_count(){return this.$tracks.length}
  track_get_type(i:number){return this.$tracks[i].type}
  track_get_path(i:number){return this.$tracks[i].path}
  track_set_path(i:number,s:string){this.$tracks[i].path=s;this.changed.emit()}
  track_is_compressed(_i:number){return false}
  track_is_imported(i:number){return this.$tracks[i].imported}
  track_set_imported(i:number,v:boolean){this.$tracks[i].imported=v;this.changed.emit()}
  track_is_enabled(i:number){return this.$tracks[i].enabled}
  track_set_enabled(i:number,v:boolean){this.$tracks[i].enabled=v;this.changed.emit()}
  track_set_interpolation_type(i:number,v:number){
    if(v<0||v>4)throw RangeError('Unsupported spatial interpolation '+v)
    this.$tracks[i].interpolation=v;this.changed.emit()
  }
  track_get_interpolation_type(i:number){return this.$tracks[i].interpolation}
  track_set_interpolation_loop_wrap(i:number,v:boolean){this.$tracks[i].wrap=v;this.changed.emit()}
  track_get_interpolation_loop_wrap(i:number){return this.$tracks[i].wrap}
  value_track_set_update_mode(i:number,v:number){this.$tracks[i].mode=v;this.changed.emit()}
  value_track_get_update_mode(i:number){return this.$tracks[i].mode}
  track_swap(i:number,j:number){
    const a=this.$tracks
    if(!a[i]||!a[j])return
    const tmp=a[i];a[i]=a[j];a[j]=tmp;this.changed.emit()
  }
  track_move_up(i:number){this.track_swap(i,i+1)}
  track_move_down(i:number){this.track_swap(i,i-1)}
  track_move_to(i:number,j:number){
    const [item]=this.$tracks.splice(i,1)
    this.$tracks.splice(i<j?j-1:j,0,item);this.changed.emit()
  }
  track_insert_key(i:number,time:number,value:any,transition=1){
    const t=this.$tracks[i],keys=t.keys
    if(t.type===ROTATION&&!(value instanceof Quaternion)||
       (t.type===POSITION||t.type===SCALE)&&!(value instanceof Vector3))throw TypeError('Invalid spatial key for '+t.path)
    if(t.type===AUDIO&&(value.get('start_offset')||value.get('end_offset')))throw RangeError('Audio offsets require a seekable host')
    const j=keyAt(keys,time),entry={time,value,transition}
    if(j>=0&&Math.abs(keys[j].time-time)<epsilon){
      keys[j]=entry;this.changed.emit()
      return j
    }
    keys.splice(j+1,0,entry);this.changed.emit()
    return j+1
  }
  position_track_insert_key(i:number,t:number,v:Vector3){return this.track_insert_key(i,t,v)}
  rotation_track_insert_key(i:number,t:number,v:Quaternion){return this.track_insert_key(i,t,v)}
  scale_track_insert_key(i:number,t:number,v:Vector3){return this.track_insert_key(i,t,v)}
  blend_shape_track_insert_key(i:number,t:number,v:number){return this.track_insert_key(i,t,v)}
  track_get_key_count(i:number){return this.$tracks[i].keys.length}
  track_get_key_time(i:number,j:number){return this.$tracks[i].keys[j].time}
  track_get_key_value(i:number,j:number){return this.$tracks[i].keys[j].value}
  track_get_key_transition(i:number,j:number){return this.$tracks[i].keys[j].transition}
  track_set_key_value(i:number,j:number,v:any){this.$tracks[i].keys[j].value=v;this.changed.emit()}
  track_set_key_transition(i:number,j:number,v:number){this.$tracks[i].keys[j].transition=v;this.changed.emit()}
  track_set_key_time(i:number,j:number,t:number){
    const [k]=this.$tracks[i].keys.splice(j,1)
    const pos=this.track_insert_key(i,t,k.value,k.transition)
    this.$tracks[i].keys[pos].integer=k.integer
  }
  track_find_key(i:number,time:number,mode=0,limit=false,backward=false){
    const keys=this.$tracks[i].keys
    let j=keyAt(keys,time)
    if(backward&&(j<0||keys[j].time<time-epsilon))j++
    if(!keys[j]||limit&&keys[j].time>this.length+epsilon)return -1
    const delta=Math.abs(keys[j].time-time)
    return mode===2&&delta||mode===1&&delta>epsilon?-1:j
  }
  track_remove_key(i:number,j:number){this.$tracks[i].keys.splice(j,1);this.changed.emit()}
  track_remove_key_at_time(i:number,time:number){
    const j=this.track_find_key(i,time,1)
    if(j>=0)this.track_remove_key(i,j)
  }
  value_track_interpolate(i:number,time:number,backward=false){
    return sample(this.$tracks[i],time,this.length,this.loop_mode,backward)
  }
  position_track_interpolate(i:number,t:number,back=false){return this.value_track_interpolate(i,t,back)}
  rotation_track_interpolate(i:number,t:number,back=false){return this.value_track_interpolate(i,t,back)}
  scale_track_interpolate(i:number,t:number,back=false){return this.value_track_interpolate(i,t,back)}
  blend_shape_track_interpolate(i:number,t:number,back=false){return this.value_track_interpolate(i,t,back)}
  method_track_get_name(i:number,j:number){return this.track_get_key_value(i,j).get('method')}
  method_track_get_params(i:number,j:number){return this.track_get_key_value(i,j).get('args')}
  animation_track_insert_key(i:number,t:number,name:string){return this.track_insert_key(i,t,name)}
  animation_track_get_key_animation(i:number,j:number){return this.track_get_key_value(i,j)}
  animation_track_set_key_animation(i:number,j:number,name:string){this.track_set_key_value(i,j,name)}
  audio_track_insert_key(i:number,t:number,stream:DataObject,start=0,end=0){
    return this.track_insert_key(i,t,new Dictionary(['stream',stream,'start_offset',start,'end_offset',end]))
  }
  audio_track_get_key_stream(i:number,j:number){return this.track_get_key_value(i,j).get('stream')}
  audio_track_set_key_stream(i:number,j:number,stream:DataObject){this.track_get_key_value(i,j).set('stream',stream);this.changed.emit()}
  bezier_track_insert_key(i:number,t:number,v:number,a=new Vector2(),b=new Vector2()){
    return this.track_insert_key(i,t,[v,Math.min(0,a.x),a.y,Math.max(0,b.x),b.y])
  }
  bezier_track_interpolate(i:number,t:number){return this.value_track_interpolate(i,t)}
  bezier_track_get_key_value(i:number,j:number){return this.track_get_key_value(i,j)[0]}
  bezier_track_set_key_value(i:number,j:number,v:number){this.track_get_key_value(i,j)[0]=v;this.changed.emit()}
  bezier_track_get_key_in_handle(i:number,j:number){
    const k=this.track_get_key_value(i,j)
    return new Vector2(k[1],k[2])
  }
  bezier_track_get_key_out_handle(i:number,j:number){
    const k=this.track_get_key_value(i,j)
    return new Vector2(k[3],k[4])
  }
  bezier_track_set_key_in_handle(i:number,j:number,h:Vector2){
    const k=this.track_get_key_value(i,j);k[1]=Math.min(h.x,0);k[2]=h.y;this.changed.emit()
  }
  bezier_track_set_key_out_handle(i:number,j:number,h:Vector2){
    const k=this.track_get_key_value(i,j);k[3]=Math.max(h.x,0);k[4]=h.y;this.changed.emit()
  }
  add_marker(name:string,time:number){
    this.$markers=this.$markers.filter(m=>m.name!==name&&Math.abs(m.time-time)>epsilon)
    this.$markers.push({name,time,color:white});this.$markers.sort((a,b)=>a.time-b.time)
    this.changed.emit()
  }
  remove_marker(name:string){this.$markers=this.$markers.filter(m=>m.name!==name);this.changed.emit()}
  has_marker(name:string){return this.$markers.some(m=>m.name===name)}
  get_marker_names(){return array('PackedStringArray',this.$markers.map(m=>m.name))}
  get_marker_time(name:string){return this.$markers.find(m=>m.name===name)?.time??-1}
  get_marker_color(name:string){return this.$markers.find(m=>m.name===name)?.color??white}
  set_marker_color(name:string,color:Color){
    const marker=this.$markers.find(m=>m.name===name)
    if(marker){marker.color=color;this.changed.emit()}
  }
  get_marker_at_time(time:number){return this.$markers.find(m=>Math.abs(m.time-time)<epsilon)?.name??''}
  get_next_marker(time:number){return this.$markers.find(m=>m.time>time+epsilon)?.name??''}
  get_prev_marker(time:number){
    for(let i=this.$markers.length-1;i>=0;i--)if(this.$markers[i].time<=time+epsilon)return this.$markers[i].name
    return ''
  }
}

export class AnimationLibrary extends DataObject {
  readonly animation_added=new Signal<[string]>(this)
  readonly animation_removed=new Signal<[string]>(this)
  readonly animation_renamed=new Signal<[string,string]>(this)
  readonly animation_changed=new Signal<[string]>(this)
  private readonly $clips=new Map<string,{clip:Animation,callback:()=>void}>()
  set gdmini_clip([name,clip]:[string,Animation]){this.add_animation(name,clip)}
  private $put(name:string,clip:Animation){
    const callback=trackCallable(()=>this.animation_changed.emit(name),this)
    clip.changed.connect(callback)
    this.$clips.set(name,{clip,callback})
  }
  private $take(name:string){
    const slot=this.$clips.get(name)
    if(!slot)return null
    slot.clip.changed.disconnect(slot.callback)
    this.$clips.delete(name)
    return slot.clip
  }
  add_animation(name:string,clip:Animation){
    if(!name||!valid(name)||!(clip instanceof Animation))return 31
    this.remove_animation(name)
    this.$put(name,clip)
    this.animation_added.emit(name)
    return 0
  }
  remove_animation(name:string){if(this.$take(name))this.animation_removed.emit(name)}
  rename_animation(name:string,to:string){
    if(!to||!valid(to)||this.$clips.has(to))return
    const clip=this.$take(name)
    if(clip){this.$put(to,clip);this.animation_renamed.emit(name,to)}
  }
  has_animation(name:string){return this.$clips.has(name)}
  get_animation(name:string){return this.$clips.get(name)?.clip??null}
  get_animation_list(){return [...this.$clips.keys()].sort()}
  get_animation_list_size(){return this.$clips.size}
  duplicate(deep=false){
    const copy=new AnimationLibrary(this.$world,this.$kind)
    for(const [name,{clip}] of this.$clips)copy.add_animation(name,deep?clip.duplicate(true):clip)
    return copy
  }
}
