import {Node,entered,leaving,internalActive,internalStep,processingChanged,nodeViewport} from './tree.js'
import {Node2D} from './canvas.js'
import {RefCounted,Signal,dispose} from './object.js'
import {Resource} from './resource.js'
import {Vector2,markPacked} from './value.js'
import {AudioResampler} from './audio-mix.js'
import type {AudioBackend,AudioBusMixer,AudioChannels,AudioMixSource,AudioOptions,AudioVoice} from './audio-port.js'

declare const GDMINI_AUDIO_PLAYBACK:boolean
declare const GDMINI_AUDIO_MIX:boolean
declare const GDMINI_AUDIO_EFFECTS:boolean
declare const GDMINI_AUDIO_LISTENER_2D:boolean
declare const GDMINI_SPATIAL:boolean

type Sample={
  asset:string;duration:number;rate:number;stereo:boolean;format:number
  loop:number;begin:number;end:number;panning:number
}
export class AudioStream extends Resource {
  // Late spatial assets remain available across a player's pause/resume.
  declare _retain?:()=>()=>void
  constructor(path='',readonly duration=0,readonly panning=.5,readonly _audio?:AudioMixSource){super(path)}
  get_length(){return this.duration}
  is_monophonic(){return false}
  is_meta_stream(){return false}
  can_be_sampled(){return false}
  get _countsLoops(){return true}
  instantiate_playback(){return this._playback(this._audio)}
  _contains(stream:AudioStream):boolean{return this===stream}
  _offset(_at:number){return 0}
  _playback(_backend?:AudioMixSource):AudioStreamPlayback{throw Error('Unsupported audio stream')}
}
export abstract class AudioSample extends AudioStream {
  abstract readonly asset:string
  abstract readonly mix_rate:number
  abstract readonly loop_mode:number
  get loop_offset(){return 0}
  get bpm(){return 0}
  get beat_count(){return 0}
  get bar_beats(){return 0}
  override _offset(at:number){return Math.max(0,Math.min(at,Math.max(0,this.duration-1/this.mix_rate)))}
  override can_be_sampled(){return true}
  override _playback(backend=this._audio){
    return typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK?
      new AudioStreamPlaybackResampled(this,backend):new AudioStreamPlayback(this)
  }
  _open(backend:AudioBackend,options:AudioOptions,ended:()=>void){
    return backend.play(this.asset,{...options,loop:this.loop_mode===1,loopOffset:this.loop_offset},ended)
  }
}
// An attached playback observes its player's handle. Detached playbacks
// advance only through mix_audio(), without starting a second host voice.
class ScriptPlayback extends RefCounted {
  protected _active=false
  protected _time=0
  protected _loops=0
  protected _live?:Playback
  _bind(p:Playback){this._live=p}
  _unbind(){
    this._time=this.get_playback_position()
    this._loops=this.get_loop_count()
    this._live=undefined
    this._active=false
  }
  is_playing(){return this._live?!!this._live.started&&!this._live.ended:this._active}
  get_playback_position(){return this._live?.pending?0:this._live?.handle?.position()??this._live?.offset??this._time}
  get_loop_count(){return this._live?(this._live.loops??0)+(this._live.handle?.loops?.()??0):this._loops}
  start(from=0){
    if(!Number.isFinite(from))throw RangeError('Invalid playback offset')
    if(this._live){this._live.restart!(from);return}
    this._loops=0
    this._begin(from)
  }
  stop(){
    if(this._live){
      const p=this._live
      disconnect(p)
      p.ended=true
    }else this._halt()
  }
  seek(at=0){
    if(!Number.isFinite(at))throw RangeError('Invalid playback offset')
    if(this._live)this._live.restart!(at)
    else this._seek(at)
  }
  mix_audio(rate:number,frames:number):Vector2[]{
    if(this._live)throw Error('Use instantiate_playback() for manual mixing')
    if(!Number.isInteger(frames)||frames<0||frames>4194304)throw RangeError('Invalid audio frame count')
    if(!Number.isFinite(rate)||rate<0)throw RangeError('Invalid audio rate')
    return markPacked(this._hasAudio()?this._mix(Math.fround(rate),frames):[],35)
  }
  protected _hasAudio(){return this._active}
  protected _begin(from:number){this._seek(from);this._active=true}
  protected _halt(){this._active=false}
  protected _seek(at:number){this._time=at}
  protected _mix(_rate:number,_frames:number):Vector2[]{throw Error('Manual mixing unavailable for this stream')}
}
const PlaybackBase=(typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK?
  ScriptPlayback:RefCounted) as typeof ScriptPlayback
export class AudioStreamPlayback extends PlaybackBase {
  constructor(protected readonly sample?:AudioSample,protected readonly backend?:AudioMixSource){super()}
  _pitch(local:number,global:number){return local*global}
  _start(backend:AudioBackend,options:AudioOptions,ended:()=>void):AudioVoice{
    if(!this.sample)throw Error('No sample attached to playback')
    return this.sample._open(backend,options,ended)
  }
  _step(_delta:number){}
  _close(){}
}
export class AudioStreamPlaybackResampled extends AudioStreamPlayback {
  #mixer?:AudioResampler
  #data?:AudioChannels
  #cursor=0
  protected get _sourceRate(){return this.#data?.rate??this.sample?.mix_rate??44100}
  protected get _outputRate(){return this.backend?.sampleRate??44100}
  override get_loop_count(){return this.sample?._countsLoops===false?0:super.get_loop_count()}
  protected override _begin(from:number){
    this.#data=this.sample?this.backend?.channels?.(this.sample.asset):undefined
    super._begin(from)
    if(this.#data)this.begin_resample()
  }
  protected override _seek(at:number){
    this._time=this.sample?this.sample._offset(at):0
    this.#cursor=Math.floor(this._time*this._sourceRate)
  }
  // A short WAV can reach its end during the initial 128-frame read.
  // Godot still lets mix_audio drain that block, even when is_playing is false.
  protected override _hasAudio(){return this._active||!!(this.#data&&this.#mixer)}
  protected _fill(left:Float32Array,right:Float32Array){
    if(!this.#data||!this.sample)throw Error('Manual sample mixing requires decoded PCM channels')
    if(!this._active)return 0
    const source=this.#data
    let written=0
    while(written<128){
      if(this.#cursor>=source.left.length){
        if(!this.sample.loop_mode){this._active=false;break}
        this.#cursor=Math.floor(this.sample.loop_offset*source.rate)
        this._loops++
      }
      left[4+written]=source.left[this.#cursor]
      right[4+written]=source.right[this.#cursor++]
      written++
    }
    if(written<128){left.fill(0,4+written);right.fill(0,4+written)}
    this._time=this.#cursor/source.rate
    return written
  }
  begin_resample(){
    if(this._live)throw Error('Cannot reset the live audio resampler')
    if(typeof GDMINI_AUDIO_MIX==='undefined'||GDMINI_AUDIO_MIX){
      this.#mixer??=new AudioResampler()
      this.#mixer.reset(this._active?(l,r)=>this._fill(l,r):undefined)
    }
  }
  protected override _mix(rate:number,frames:number){
    if(!this.#mixer)this.begin_resample()
    const speed=this.backend?.playback_speed_scale??1
    const ratio=Math.fround(Math.fround(this._sourceRate*rate)*speed)/this._outputRate
    return this.#mixer!.mix(frames,ratio,(l,r)=>this._fill(l,r))
  }
}
export class AudioStreamWAV extends AudioSample {
  // AudioStreamPlaybackWAV reports zero even while the source is looping.
  override get _countsLoops(){return false}
  readonly asset:string
  readonly mix_rate:number
  readonly stereo:boolean
  readonly format:number
  readonly loop_mode:number
  readonly loop_begin:number
  readonly loop_end:number
  constructor(data?:Sample,path='',backend?:AudioMixSource){
    super(path,data?.duration,data?.panning,backend)
    this.asset=data?.asset??''
    this.mix_rate=data?.rate??44100
    this.stereo=data?.stereo??false
    this.format=data?.format??0
    this.loop_mode=data?.loop??0
    this.loop_begin=data?.begin??0
    this.loop_end=data?.end??0
  }
  get_format(){return this.format}
  get_loop_mode(){return this.loop_mode}
  get_loop_begin(){return this.loop_begin}
  get_loop_end(){return this.loop_end}
  get_mix_rate(){return this.mix_rate}
  is_stereo(){return this.stereo}
}

type Playback={binding:AudioStreamPlayback;offset:number;handle?:AudioVoice;paused:boolean;ended:boolean;generation:number;
  cue?:AudioSample;endAt?:number;started?:boolean;loops?:number;restart?:(from:number)=>void;pending?:boolean;release?:()=>void}
type Mix={gain:number;pan:number;pitch?:number;shelf?:AudioOptions['shelf'];bus?:string}
type Mixer=(node:Node,stream:AudioStream,gain:number)=>Mix
const positive=(v:number,name:string)=>{
  if(!(v>0)||!Number.isFinite(v))throw RangeError('Invalid '+name)
  return v
}
function disconnect(playback:Playback,paused=false){
  const handle=playback.handle
  playback.generation++
  if(handle?.loops)playback.loops=(playback.loops??0)+handle.loops()
  playback.handle=undefined
  if(paused&&handle?.pause)playback.offset=handle.pause()
  else if(handle){
    playback.offset=handle.position()
    handle.stop()
  }
  if(!paused){
    if(typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK)playback.binding._unbind()
    playback.binding._close()
    playback.restart=undefined
    if(typeof GDMINI_SPATIAL==='undefined'||GDMINI_SPATIAL){playback.release?.();playback.release=undefined}
  }
}

// Both Godot nodes share a playback manager but have different native base
// classes. A 2D voice starts on a physics step. A non-positional voice starts
// immediately. Only a natural end reaches the script-visible finished signal.
function player<Base extends new (...args:any[])=>Node>(base:Base,spatial?:Mixer,physicsStart=false){
  return class extends base {
    readonly finished=new Signal(this)
    autoplay=false
    #stream:AudioStream|null=null
    #bus='Master'
    #override?:string
    #server?:AudioBusMixer
    #unsubscribe?:()=>void
    #processing=false
    #processingChanged=()=>{
      if(!this.is_inside_tree())return
      const active=this.can_process()
      if(active===this.#processing)return
      this.#processing=active
      this.stream_paused=!active
    }
    #volume=0
    #pitch=1
    #max=1
    #playbackType=0
    #playbacks:Playback[]=[]
    #clip=''
    get stream(){return this.#stream}
    set stream(value:AudioStream|null){
      if(value!=null&&!(value instanceof AudioStream))throw TypeError('Expected AudioStream')
      this.stop()
      this.#stream=value
      this.#clip=''
    }
    _getAnimationParameter(path:string){
      if(path!=='parameters/switch_to_clip')throw Error('Unknown audio parameter '+path)
      return this.#clip
    }
    _setAnimationParameter(path:string,value:unknown){
      if(path!=='parameters/switch_to_clip'||typeof value!=='string')throw Error('Invalid audio parameter '+path)
      const playback=this.get_stream_playback()
      if(playback){
        if(!('switch_to_clip_by_name' in playback)||typeof playback.switch_to_clip_by_name!=='function')
          throw Error('Expected an interactive stream')
        playback.switch_to_clip_by_name(value)
      }
      this.#clip=value
    }
    get bus(){
      return this.is_inside_tree()&&(!this.#server||this.#server.get_bus_index(this.#bus)<0)?'Master':this.#bus
    }
    set bus(value:string){
      if(typeof value!=='string')throw TypeError('Expected an audio bus name')
      if(!physicsStart&&this.is_inside_tree()&&!this.#server&&value!=='Master')throw Error('Only the Master audio bus is configured')
      this.#bus=value
      this.#update()
    }
    get volume_db(){return this.#volume}
    set volume_db(value:number){
      if(!Number.isFinite(value)&&value!==-Infinity)throw RangeError('Invalid volume')
      this.#volume=Math.fround(value)
      if(!spatial)this.#update()
    }
    get volume_linear(){return Math.fround(10**(this.#volume/20))}
    set volume_linear(v:number){
      if(v<0)throw RangeError('Invalid volume')
      this.volume_db=20*Math.log10(v)
    }
    get pitch_scale(){return this.#pitch}
    set pitch_scale(value:number){
      this.#pitch=positive(Math.fround(value),'pitch_scale')
      this.#update()
    }
    get max_polyphony(){return this.#max}
    set max_polyphony(value:number){
      if(!Number.isInteger(value)||value<=0)throw RangeError('Invalid polyphony')
      this.#max=value
    }
    get playback_type(){return this.#playbackType}
    set playback_type(value:number){
      if(!Number.isInteger(value)||value<0||value>2)throw RangeError('Invalid audio playback type')
      this.#playbackType=value
    }
    set_playback_type(type:number){this.playback_type=type}
    get_playback_type(){return this.playback_type}
    get playing(){return this.is_playing()}
    set playing(value:boolean){if(value)this.play();else this.stop()}
    get stream_paused(){return this.#playbacks[0]?.paused??false}
    set stream_paused(value:boolean){
      for(const p of this.#playbacks){
        if(p.ended||p.paused===value)continue
        if(value){
          // Pending spatial playbacks have not reached the mixer yet.
          if(!p.handle&&this.is_inside_tree()&&spatial)continue
          p.paused=true
          disconnect(p,true)
        }else if(this.is_inside_tree()){
          p.paused=false
          if(!p.pending)this.#start(p)
        }
      }
    }
    #mix(stream=this.#stream!):Mix{
      const gain=this.volume_linear
      const mix=spatial?spatial(this,stream,gain):{gain,pan:0}
      if(physicsStart)this.#override=mix.bus
      mix.gain*=this.#server?.busGain(this.#override??this.#bus)??1
      return mix
    }
    #rate(p:Playback,mix:Mix){return p.binding._pitch(mix.pitch??this.#pitch,this.#server?.playback_speed_scale??1)}
    #update(){
      if(!this.is_inside_tree()||!this.#playbacks.length)return
      for(const p of this.#playbacks){
        if(!p.handle)continue
        const mix=this.#mix(p.cue)
        p.handle.mix(mix.gain,mix.pan,this.#rate(p,mix))
      }
    }
    #start(p:Playback){
      const backend=this.get_tree().services.audio
      if(!backend)throw Error('Audio backend required')
      const version=++p.generation
      const mix=this.#mix(p.cue)
      const options:AudioOptions={...mix,pitch:this.#rate(p,mix),loop:false,
        offset:p.offset,spatial:!!spatial,server:this.#server}
      if(typeof GDMINI_AUDIO_EFFECTS==='undefined'||GDMINI_AUDIO_EFFECTS)
        options.route=()=>this.#server?.busEffects?.(this.#override??this.#bus)
      p.started=true
      p.pending=false
      const handle=p.binding._start(backend,options,()=>{
        // A stopped BufferSource can still deliver an already queued callback.
        if(version!==p.generation)return
        p.ended=true
        if(p.handle)p.offset=p.handle.position()
        if(typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK)p.binding._unbind()
        p.handle=undefined
        p.restart=undefined
        if(typeof GDMINI_SPATIAL==='undefined'||GDMINI_SPATIAL){p.release?.();p.release=undefined}
      })
      if(!p.ended)p.handle=handle
      else handle.stop()
    }
    play(from_position=0){
      const stream=this.#stream
      if(!stream)return
      if(!this.is_inside_tree())throw Error('Playback requires the node to be inside a scene tree')
      if(!Number.isFinite(from_position))throw RangeError('Invalid playback offset')
      if(stream.is_monophonic())this.stop()
      const p:Playback={binding:stream._playback(this.get_tree().services.audio),offset:stream._offset(from_position),
        paused:!this.can_process(),ended:false,generation:0}
      if(typeof GDMINI_SPATIAL==='undefined'||GDMINI_SPATIAL){
        p.release=stream._retain?.()
        if(physicsStart){
          // Godot has a single pending slot. Earlier play() calls from the
          // same tick are culled together on the next physics notification.
          const prev=this.#playbacks[this.#playbacks.length-1]
          if(prev?.pending&&!prev.cue){disconnect(prev);prev.ended=true}
          p.pending=true
        }
      }
      if(typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK){
        p.binding._bind(p)
        p.restart=from=>{
          disconnect(p,true)
          p.binding._close()
          p.offset=stream._offset(from)
          p.loops=0
          if(!p.paused)this.#start(p)
        }
      }
      if(!spatial&&!p.paused){
        try{this.#start(p)}catch(error){disconnect(p);throw error}
      }
      this.#playbacks.push(p)
      if(!physicsStart)while(this.#playbacks.length>this.#max)disconnect(this.#playbacks.shift()!)
      if(this.#clip)this._setAnimationParameter('parameters/switch_to_clip',this.#clip)
    }
    _playAnimationCue(sample:Resource,start:number,end:number){
      if(!(sample instanceof AudioSample)||!this.is_inside_tree())throw Error('Invalid animation audio target')
      if(start+end>=sample.duration)return
      // Animation tracks have separate polyphonic voices. Never replace the
      // stream assigned in the inspector or interrupt unrelated voices.
      const p:Playback={binding:sample._playback(),offset:sample._offset(start),cue:sample,
        endAt:end?sample.duration-end:undefined,paused:!this.can_process(),ended:false,generation:0}
      if(typeof GDMINI_SPATIAL==='undefined'||GDMINI_SPATIAL)p.release=sample._retain?.()
      if(!spatial&&!p.paused){
        try{this.#start(p)}catch(error){disconnect(p);throw error}
      }
      this.#playbacks.push(p)
      if(this.#playbacks.length>32+this.#max){
        const i=this.#playbacks.findIndex(v=>v.cue)
        if(i!==-1)disconnect(this.#playbacks.splice(i,1)[0])
      }
    }
    stop(){
      for(const p of this.#playbacks)disconnect(p)
      this.#playbacks.length=0
    }
    seek(seconds:number){
      if(this.#playbacks.some(p=>!p.paused&&!p.ended&&!p.pending)){this.stop();this.play(seconds)}
    }
    is_playing(){return this.#playbacks.some(p=>!p.paused&&!p.ended)}
    has_stream_playback(){return this.#playbacks.length!==0}
    get_stream_playback(){return this.#playbacks[this.#playbacks.length-1]?.binding??null}
    get_playback_position(){
      const p=this.#playbacks[this.#playbacks.length-1]
      return p?.handle?.position()??p?.offset??0
    }
    set_stream(v:AudioStream|null){this.stream=v}
    get_stream(){return this.stream}
    set_volume_db(v:number){this.volume_db=v}
    get_volume_db(){return this.volume_db}
    set_volume_linear(v:number){this.volume_linear=v}
    get_volume_linear(){return this.volume_linear}
    set_pitch_scale(v:number){this.pitch_scale=v}
    get_pitch_scale(){return this.pitch_scale}
    set_max_polyphony(v:number){this.max_polyphony=v}
    get_max_polyphony(){return this.max_polyphony}
    set_bus(v:string){this.bus=v}
    get_bus(){return this.bus}
    set_playing(v:boolean){this.playing=v}
    set_stream_paused(v:boolean){this.stream_paused=v}
    get_stream_paused(){return this.stream_paused}
    set_autoplay(v:boolean){this.autoplay=v}
    is_autoplay_enabled(){return this.autoplay}
    [entered](){
      super[entered]()
      const tree=this.get_tree()
      this.#server=tree.services.audioServer
      this.#unsubscribe=this.#server?.subscribeMix(()=>this.#update())
      const listeners=tree[processingChanged]??=new Set()
      listeners.add(this.#processingChanged)
      this.#processing=this.can_process()
      if(this.autoplay)this.play()
      this.stream_paused=!this.#processing
    }
    [leaving](){
      this.get_tree()[processingChanged]?.delete(this.#processingChanged)
      this.#unsubscribe?.()
      this.#unsubscribe=undefined
      this.#server=undefined
      this.stream_paused=true
      super[leaving]()
    }
    [dispose](){this.stop();super[dispose]()}
    [internalActive](physics:boolean){return physics===!!spatial&&this.#playbacks.length!==0}
    [internalStep](_physics:boolean,_delta:number){
      if(spatial){
        for(const p of this.#playbacks)if(!p.handle&&!p.ended&&!p.paused){
          try{this.#start(p)}catch(error){disconnect(p);p.ended=true;throw error}
        }
        this.#update()
      }
      for(const p of this.#playbacks)if(p.handle&&!p.ended&&!p.paused){
        if(p.endAt!==undefined&&p.handle.position()>=p.endAt){disconnect(p);p.ended=true}
        else p.binding._step(_delta)
      }
      if(this.#playbacks.some(p=>p.ended)){
        const notify=this.#playbacks.some(p=>p.ended&&!p.cue)
        this.#playbacks=this.#playbacks.filter(p=>!p.ended)
        if(notify)this.finished.emit()
      }
      if(physicsStart&&this.#playbacks.length>this.#max){
        let count=0
        for(const p of this.#playbacks)if(!p.cue)count++
        while(count-- > this.#max)disconnect(this.#playbacks.splice(this.#playbacks.findIndex(p=>!p.cue),1)[0])
      }
    }
  }
}

function listenerMix(view:NonNullable<ReturnType<typeof nodeViewport>>,player:AudioStreamPlayer2D,
                     stream:AudioStream,gain:number,p:Vector2):Mix{
  let distance:number,relative:number
  if((typeof GDMINI_AUDIO_LISTENER_2D==='undefined'||GDMINI_AUDIO_LISTENER_2D)&&view.audioListener2DEnabled===false)
    return {gain:0,pan:0}
  if((typeof GDMINI_AUDIO_LISTENER_2D==='undefined'||GDMINI_AUDIO_LISTENER_2D)&&view.audioListener2D){
    const listener=view.audioListener2D,delta=p.minus(listener.global_position),angle=listener.global_rotation
    const canvas=view.canvasTransform
    distance=delta.length()
    relative=(delta.x*Math.cos(angle)+delta.y*Math.sin(angle))*Math.hypot(canvas[0],canvas[1])/view.size.x
  }else{
    const centre=view.size.times(.5)
    distance=p.minus(view.viewportToWorld(centre)).length()
    relative=(view.worldToViewport(p).x-centre.x)/view.size.x
  }
  if(distance>player.max_distance)return {gain:0,pan:0}
  const pan=Math.max(-1,Math.min(1,relative))*player.panning_strength*stream.panning
  return {gain:gain*.5*(1-distance/player.max_distance)**player.attenuation,
          pan:Math.max(-1,Math.min(1,pan))}
}

function spatialMix(node:Node,stream:AudioStream,gain:number):Mix{
  const player=node as AudioStreamPlayer2D,view=player.get_tree().viewport
  if(!view)throw Error('Positional audio requires a viewport')
  const p=player.global_position,main=listenerMix(view,player,stream,gain,p)
  if((typeof GDMINI_AUDIO_LISTENER_2D==='undefined'||GDMINI_AUDIO_LISTENER_2D)&&view.audioSubViews?.size){
    // Viewports sharing a World2D contribute their loudest value per channel.
    let left=main.gain*(1-main.pan),right=main.gain*(1+main.pan)
    for(const child of view.audioSubViews){
      if(!child.audioListener2DEnabled)continue
      const mix=listenerMix(child,player,stream,gain,p)
      left=Math.max(left,mix.gain*(1-mix.pan))
      right=Math.max(right,mix.gain*(1+mix.pan))
    }
    return {gain:(left+right)*.5,pan:left+right?(right-left)/(left+right):0}
  }
  return main
}

// Name the mixin interface explicitly. Emitting an inferred intersection
// would expose the private internal symbols of Node in third-party .d.ts files.
export interface PlayerAPI {
  readonly finished:Signal
  _getAnimationParameter(path:string):string
  _setAnimationParameter(path:string,value:unknown):void
  _playAnimationCue(sample:Resource,start:number,end:number):void
  stream:AudioStream|null
  autoplay:boolean
  playing:boolean
  stream_paused:boolean
  volume_db:number
  volume_linear:number
  pitch_scale:number
  max_polyphony:number
  playback_type:number
  bus:string
  play(from_position?:number):void
  stop():void
  seek(seconds:number):void
  is_playing():boolean
  has_stream_playback():boolean
  get_stream_playback():AudioStreamPlayback|null
  get_playback_position():number
  set_stream(v:AudioStream|null):void
  get_stream():AudioStream|null
  set_volume_db(v:number):void
  get_volume_db():number
  set_volume_linear(v:number):void
  get_volume_linear():number
  set_pitch_scale(v:number):void
  get_pitch_scale():number
  set_max_polyphony(v:number):void
  get_max_polyphony():number
  set_playback_type(v:number):void
  get_playback_type():number
  set_bus(v:string):void
  get_bus():string
  set_playing(v:boolean):void
  set_stream_paused(v:boolean):void
  get_stream_paused():boolean
  set_autoplay(v:boolean):void
  is_autoplay_enabled():boolean
}
// The 3D profile uses SpatialNode / Node3D as its native bases. Share the
// voice manager without importing either scene hierarchy into the other.
export function spatialAudioPlayer<T extends Node,A extends any[]>(base:new(...args:A)=>T,mixer?:Mixer):
    new(...args:A)=>T&PlayerAPI{
  return player(base,mixer,!!mixer)
}
const FlatPlayer:new()=>Node&PlayerAPI=/* @__PURE__ */player(Node)
const SpatialPlayer:new()=>Node2D&PlayerAPI=/* @__PURE__ */player(Node2D,spatialMix)
export class AudioStreamPlayer extends FlatPlayer {
  // All three Godot mix targets use the same pair on stereo devices.
  #target=0
  get mix_target(){return this.#target}
  set mix_target(v:number){
    if(!Number.isInteger(v)||v<0||v>2)throw RangeError('Invalid mix target')
    this.#target=v
  }
  set_mix_target(v:number){this.mix_target=v}
  get_mix_target(){return this.mix_target}
}
export class AudioStreamPlayer2D extends SpatialPlayer {
  #distance=2000
  #attenuation=1
  #panning=1
  get max_distance(){return this.#distance}
  set max_distance(v:number){this.#distance=positive(v,'max_distance')}
  get attenuation(){return this.#attenuation}
  set attenuation(v:number){
    if(!Number.isFinite(v)||v<0)throw RangeError('Invalid attenuation')
    this.#attenuation=v
  }
  get panning_strength(){return this.#panning}
  set panning_strength(v:number){
    if(!Number.isFinite(v)||v<0)throw RangeError('Invalid panning_strength')
    this.#panning=v
  }
  set_max_distance(v:number){this.max_distance=v}
  get_max_distance(){return this.max_distance}
  set_attenuation(v:number){this.attenuation=v}
  get_attenuation(){return this.attenuation}
  set_panning_strength(v:number){this.panning_strength=v}
  get_panning_strength(){return this.panning_strength}
}
