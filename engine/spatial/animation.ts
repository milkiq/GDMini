import {Signal,trackCallable} from '../object.js'
import {afterReady,internalActive,internalStep,leaving} from '../tree.js'
import {Animation,AnimationLibrary} from './clips.js'
import {accessors} from './accessors.js'
import {SpatialNode} from './nodes.js'
import {Pose,move,begin,end,type Cursor,type Blend} from './playback.js'
import {epsilon} from './tracks.js'
import {clamp} from './values.js'
import type {SpatialGame} from './runtime.js'

const qualified=(lib:string,name:string)=>lib?lib+'/'+name:name
const pair=(a:string,b:string)=>a+'\0'+b

class AnimationPlayer extends SpatialNode {
  readonly animation_started=new Signal<[string]>(this)
  readonly animation_finished=new Signal<[string]>(this)
  readonly animation_changed=new Signal<[string,string]>(this)
  readonly current_animation_changed=new Signal<[string]>(this)
  readonly animation_list_changed=new Signal(this)
  readonly animation_libraries_updated=new Signal(this)
  readonly caches_cleared=new Signal(this)
  readonly mixer_applied=new Signal(this)
  readonly mixer_updated=new Signal(this)
  root_node='..'
  active=true
  autoplay=''
  callback_mode_process=1
  callback_mode_method=0
  callback_mode_discrete=1
  speed_scale=1
  playback_default_blend_time=0
  playback_auto_capture=true
  playback_auto_capture_duration=-1
  clear_cache_on_stop=true
  reset_on_save=true
  private readonly $libs=new Map<string,AnimationLibrary>()
  private readonly $next=new Map<string,string>()
  private readonly $times=new Map<string,number>()
  private readonly $blends:Blend[]=[]
  private readonly $queue:string[]=[]
  private $assigned=''
  private $cursor:Cursor|null=null
  private $playing=false
  private $dirty=true
  private readonly $pose:Pose
  constructor(game:SpatialGame,kind:string){
    super(game,kind)
    this.$pose=new Pose(game)
  }
  set gdmini_library([name,lib]:[string,AnimationLibrary]){this.add_animation_library(name,lib)}
  set gdmini_next([from,to]:[string,string]){this.animation_set_next(from,to)}
  set blend_times(entries:any[]){
    this.$times.clear()
    for(let i=0;i+2<entries.length;i+=3)this.set_blend_time(entries[i],entries[i+1],entries[i+2])
  }
  private readonly $invalidate=trackCallable(()=>{this.$dirty=true},this)
  private $configure(){
    if(!this.$dirty)return
    this.$pose.configure(this.get_animation_list().map(name=>this.get_animation(name)!))
    this.$dirty=false
    this.mixer_updated.emit()
  }
  private readonly $listChanged=trackCallable(()=>{
    this.$invalidate()
    const c=this.$cursor
    if(c){
      const clip=this.get_animation(c.name)
      if(clip)c.clip=clip
      else this.stop(true)
    }
    this.animation_list_changed.emit()
  },this)
  add_animation_library(name:string,lib:AnimationLibrary){
    if(!lib||/[/:,\[]/.test(name)||this.$libs.has(name)||[...this.$libs.values()].includes(lib))return 31
    this.$libs.set(name,lib)
    lib.animation_added.connect(this.$listChanged)
    lib.animation_removed.connect(this.$listChanged)
    lib.animation_renamed.connect(this.$listChanged)
    lib.animation_changed.connect(this.$invalidate)
    this.$listChanged();this.animation_libraries_updated.emit()
    return 0
  }
  remove_animation_library(name:string){
    const lib=this.$libs.get(name)
    if(!lib)return
    lib.animation_added.disconnect(this.$listChanged)
    lib.animation_removed.disconnect(this.$listChanged)
    lib.animation_renamed.disconnect(this.$listChanged)
    lib.animation_changed.disconnect(this.$invalidate)
    this.$libs.delete(name)
    this.$listChanged();this.animation_libraries_updated.emit()
  }
  rename_animation_library(name:string,to:string){
    const lib=this.$libs.get(name)
    if(!lib||this.$libs.has(to)||/[/:,\[]/.test(to))return
    this.$libs.delete(name);this.$libs.set(to,lib)
    this.$listChanged();this.animation_libraries_updated.emit()
  }
  has_animation_library(name:string){return this.$libs.has(name)}
  get_animation_library(name:string){return this.$libs.get(name)??null}
  get_animation_library_list(){return [...this.$libs.keys()].sort()}
  has_animation(name:string){return this.get_animation(name)!==null}
  get_animation(name:string){
    const i=name.indexOf('/')
    return this.$libs.get(i<0?'':name.slice(0,i))?.get_animation(name.slice(i+1))??null
  }
  get_animation_list(){
    const result:string[]=[]
    for(const [key,lib] of this.$libs)for(const name of lib.get_animation_list())result.push(qualified(key,name))
    return result.sort()
  }
  find_animation(clip:Animation){return this.get_animation_list().find(name=>this.get_animation(name)===clip)??''}
  find_animation_library(clip:Animation){
    const name=this.find_animation(clip)
    return name.includes('/')?name.split('/')[0]:''
  }
  private $make(name:string,start=-1,finish=-1,speed=1,reverse=false):Cursor{
    const clip=this.get_animation(name)
    if(!clip)throw RangeError('Unknown animation '+name)
    const c={name,clip,begin:start,end:finish,speed,pos:0,start:true,seek:false}
    if(begin(c)>=end(c))throw RangeError('Empty animation section '+name)
    c.pos=reverse?end(c):begin(c)
    return c
  }
  get assigned_animation(){return this.$assigned}
  set assigned_animation(name:string){
    if(this.$playing)this.play(name,-1,this.$cursor!.speed,this.$cursor!.speed<0)
    else{
      this.$cursor=this.$make(name)
      this.$cursor.start=false
      this.$assigned=name
      this.current_animation_changed.emit(name)
    }
  }
  get current_animation(){return this.$playing?this.$assigned:''}
  set current_animation(name:string){
    if(!name||name==='[stop]')this.stop()
    else this.play(name)
  }
  get current_animation_position(){return this.$cursor?.pos??0}
  get current_animation_length(){return this.$cursor?.clip.length??0}
  is_playing(){return this.$playing}
  is_animation_active(){return !!this.$cursor}
  get_playing_speed(){return this.$playing?this.speed_scale*this.$cursor!.speed:0}
  set_blend_time(from:string,to:string,sec:number){
    const key=pair(from,to)
    if(sec<=0)this.$times.delete(key)
    else this.$times.set(key,sec)
  }
  get_blend_time(from:string,to:string){return this.$times.get(pair(from,to))??0}
  private $weight(){return Math.max(0,1-this.$blends.reduce((total,b)=>total+b.left,0))}
  private $play(name:string,start:number,finish:number,blend:number,speed:number,
                reverse:boolean,capture?:number,queued=false){
    name=name||this.$assigned
    if(!name)return
    const old=this.$cursor,c=this.$make(name,start,finish,speed,reverse)
    if(!queued)this.clear_queue()
    if(old&&old.name!==name){
      const duration=blend>=0?blend:this.get_blend_time(old.name,name)||this.get_blend_time('*',name)||
        this.get_blend_time(old.name,'*')||this.playback_default_blend_time
      if(duration>0)this.$blends.push({cursor:old,left:this.$weight(),duration})
      else this.$blends.length=0
    }
    this.$cursor=c
    if(this.$assigned!==name){
      this.$assigned=name
      this.current_animation_changed.emit(name)
      if(this.$cursor!==c)return
    }else{
      const pos=old?.pos??0
      if(reverse&&pos<=begin(c)+epsilon||!reverse&&pos>=end(c)-epsilon){
        this.$applyAt(c,c.pos,true)
      }else{
        c.pos=clamp(pos,begin(c),end(c))
        if(this.$playing&&old){c.start=old.start;c.seek=old.seek;c.capture=old.capture;return}
      }
    }
    const root=this.get_node_or_null(this.root_node)
    if(root&&capture!==undefined&&c.clip.capture_included)this.$pose.capture(root,c,capture)
    this.$playing=true
    this.animation_started.emit(name)
    const next=this.animation_get_next(name)
    if(this.$cursor===c&&this.has_animation(next))this.$queue.push(next)
  }
  play(name='',blend=-1,speed=1,reverse=false){
    this.$play(name,-1,-1,blend,speed,reverse,this.playback_auto_capture?this.playback_auto_capture_duration:undefined)
  }
  play_backwards(name='',blend=-1){this.play(name,blend,-1,true)}
  play_with_capture(name='',duration=-1,blend=-1,speed=1,reverse=false){
    this.$play(name,-1,-1,blend,speed,reverse,duration)
  }
  play_section(name='',start=-1,finish=-1,blend=-1,speed=1,reverse=false){
    this.$play(name,start,finish,blend,speed,reverse)
  }
  play_section_backwards(name='',start=-1,finish=-1,blend=-1){this.play_section(name,start,finish,blend,-1,true)}
  play_section_with_markers(name='',start='',finish='',blend=-1,speed=1,reverse=false){
    const clip=this.get_animation(name||this.$assigned)
    if(clip)this.play_section(name,clip.get_marker_time(start),clip.get_marker_time(finish),blend,speed,reverse)
  }
  play_section_with_markers_backwards(name='',start='',finish='',blend=-1){
    this.play_section_with_markers(name,start,finish,blend,-1,true)
  }
  set_section(start=-1,finish=-1){
    const c=this.$cursor
    if(c){c.begin=start;c.end=finish;c.pos=clamp(c.pos,begin(c),end(c))}
  }
  set_section_with_markers(start='',finish=''){
    const clip=this.$cursor?.clip
    if(clip)this.set_section(clip.get_marker_time(start),clip.get_marker_time(finish))
  }
  reset_section(){this.set_section()}
  has_section(){const c=this.$cursor;return !!c&&(c.begin>=0||c.end>=0)}
  get_section_start_time(){return this.$cursor?begin(this.$cursor):0}
  get_section_end_time(){return this.$cursor?end(this.$cursor):0}
  animation_set_next(from:string,to:string){this.$next.set(from,to)}
  animation_get_next(from:string){return this.$next.get(from)??''}
  queue(name:string){if(!this.$playing)this.play(name);else this.$queue.push(name)}
  clear_queue(){this.$queue.length=0}
  get_queue(){return this.$queue.slice()}
  pause(){this.$playing=false;this.clear_queue()}
  stop(keep=false){
    const c=this.$cursor
    this.$blends.length=0
    if(c&&!keep)this.$applyAt(c,begin(c),true)
    this.$cursor=null;this.pause()
    if(this.clear_cache_on_stop)this.clear_caches()
    this.current_animation_changed.emit('')
  }
  clear_caches(){this.$pose.clear();this.$invalidate();this.caches_cleared.emit()}
  seek(time:number,update=false,only=false){
    if(!this.$cursor&&this.$assigned)this.$cursor=this.$make(this.$assigned)
    const c=this.$cursor
    if(!c)return
    c.pos=clamp(time,begin(c),end(c));c.seek=true
    if(update){c.start=false;this.$applyAt(c,c.pos,only);c.seek=false}
  }
  private $applyAt(c:Cursor,pos:number,quiet:boolean){
    this.$configure()
    const root=this.get_node_or_null(this.root_node)
    if(!root)return
    const step={from:pos,to:pos,back:c.speed*this.speed_scale<0,edge:0,initial:false,seek:true}
    this.$pose.read(root,c,step,1,!quiet,this.callback_mode_method===1,this.callback_mode_discrete===2)
    this.$pose.apply();this.mixer_applied.emit()
  }
  private $step(c:Cursor,delta:number,initial:boolean){
    this.$configure()
    const dt=delta*this.speed_scale,step=move(c,dt),root=this.get_node_or_null(this.root_node)
    const limit=step.back?begin(c):end(c)
    const reached=c.clip.loop_mode===0&&Math.abs(c.pos-limit)<=epsilon&&!initial
    if(root){
      const forced=this.callback_mode_discrete===2
      this.$pose.read(root,c,step,reached?1:this.$weight(),true,this.callback_mode_method===1,forced)
      if(reached)this.$blends.length=0
      for(let i=this.$blends.length-1;i>=0;i--){
        const b=this.$blends[i]
        b.left=Math.max(0,b.left-Math.abs(dt)/b.duration)
        this.$pose.read(root,b.cursor,move(b.cursor,dt),Math.max(b.left,.00001),false,false,forced)
        if(!b.left)this.$blends.splice(i,1)
      }
      this.$pose.apply()
      this.mixer_applied.emit()
    }
    if(!reached||this.$cursor!==c)return
    const notify=Math.abs(step.from-limit)>epsilon
    if(!this.$queue.length){
      this.$playing=false
      if(notify){
        this.animation_finished.emit(c.name)
        if(this.$cursor===c)this.current_animation_changed.emit('')
      }
      return
    }
    if(notify)this.animation_finished.emit(c.name)
    if(this.$cursor!==c||!this.$queue.length)return
    const next=this.$queue.shift()!
    this.$play(next,-1,-1,-1,1,false,undefined,true)
    if(notify)this.animation_changed.emit(c.name,next)
  }
  advance(delta:number){
    const c=this.$cursor
    if(!c)return
    if(c.start)this.$step(c,0,true)
    if(this.$cursor===c)this.$step(c,delta,false)
  }
  [afterReady](){
    if(this.autoplay&&this.has_animation(this.autoplay)){
      this.play(this.autoplay)
      if(this.$cursor?.start)this.$step(this.$cursor,0,true)
    }
  }
  [leaving](){this.$pose.clear()}
  [internalActive](physics:boolean){return this.active&&this.$playing&&this.callback_mode_process===(physics?0:1)}
  [internalStep](_physics:boolean,delta:number){this.advance(delta)}
}

// Lazily register ClassDB aliases so the feature can disappear completely
// from a project without players, libraries or script-created animations.
let initialized=false
export function makeAnimation(game:SpatialGame,type:string){
  if(type!=='Animation'&&type!=='AnimationLibrary'&&type!=='AnimationPlayer')return
  if(!initialized){
    initialized=true
    accessors(Animation,'length loop_mode step capture_included:is_capture_included:')
    accessors(AnimationPlayer,`root_node active:is_active autoplay callback_mode_process callback_mode_method
      callback_mode_discrete speed_scale current_animation assigned_animation current_animation_length:get_current_animation_length:
      current_animation_position:get_current_animation_position: playback_default_blend_time:get_default_blend_time:set_default_blend_time
      playback_auto_capture:is_auto_capture:set_auto_capture playback_auto_capture_duration:get_auto_capture_duration:set_auto_capture_duration
      clear_cache_on_stop:is_clear_cache_on_stop_enabled:set_clear_cache_on_stop_enabled reset_on_save:is_reset_on_save_enabled:set_reset_on_save_enabled`)
  }
  if(type==='Animation')return new Animation(game,type)
  if(type==='AnimationLibrary')return new AnimationLibrary(game,type)
  return new AnimationPlayer(game,type)
}
