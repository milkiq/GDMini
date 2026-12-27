import {Node,entered,leaving,internalActive,internalStep} from './tree.js'
import {Node2D} from './canvas.js'
import {GDObject,Signal,dispose} from './object.js'
import {Resource} from './resource.js'
import type {AudioBackend,AudioOptions,AudioVoice} from './audio-port.js'

type Sample={
  asset:string;duration:number;rate:number;stereo:boolean;format:number
  loop:number;begin:number;end:number;panning:number
}
export class AudioStream extends Resource {
  constructor(path='',readonly duration=0,readonly panning=.5){super(path)}
  get_length(){return this.duration}
  is_monophonic(){return false}
  _offset(_at:number){return 0}
  _playback():AudioStreamPlayback{throw Error('Unsupported audio stream')}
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
  override _playback(){return new AudioStreamPlayback(this)}
  _open(backend:AudioBackend,options:AudioOptions,ended:()=>void){
    return backend.play(this.asset,{...options,loop:this.loop_mode===1,loopOffset:this.loop_offset},ended)
  }
}
export class AudioStreamPlayback extends GDObject {
  constructor(private readonly sample?:AudioSample){super()}
  _start(backend:AudioBackend,options:AudioOptions,ended:()=>void):AudioVoice{
    if(!this.sample)throw Error('No sample attached to playback')
    return this.sample._open(backend,options,ended)
  }
  _step(_delta:number){}
  _close(){}
}
export class AudioStreamWAV extends AudioSample {
  readonly asset:string
  readonly mix_rate:number
  readonly stereo:boolean
  readonly format:number
  readonly loop_mode:number
  readonly loop_begin:number
  readonly loop_end:number
  constructor(data?:Sample,path=''){
    super(path,data?.duration,data?.panning)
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
  cue?:AudioSample;endAt?:number}
type Mix={gain:number;pan:number}
type Mixer=(node:Node,stream:AudioStream,gain:number)=>Mix
const positive=(v:number,name:string)=>{
  if(!(v>0)||!Number.isFinite(v))throw RangeError('Invalid '+name)
  return v
}
function disconnect(playback:Playback,paused=false){
  const handle=playback.handle
  playback.generation++
  playback.handle=undefined
  if(paused&&handle?.pause)playback.offset=handle.pause()
  else if(handle){
    playback.offset=handle.position()
    handle.stop()
  }
  if(!paused)playback.binding._close()
}

// Both Godot nodes share a playback manager but have different native base
// classes. A 2D voice starts on a physics step. A non-positional voice starts
// immediately. Only a natural end reaches the script-visible finished signal.
function player<Base extends new (...args:any[])=>Node>(base:Base,spatial?:Mixer){
  return class extends base {
    readonly finished=new Signal(this)
    autoplay=false
    #stream:AudioStream|null=null
    #volume=0
    #pitch=1
    #max=1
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
    get bus(){return 'Master'}
    set bus(value:string){if(value!=='Master')throw Error('Only the Master audio bus is supported')}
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
          this.#start(p)
        }
      }
    }
    #mix(stream=this.#stream!):Mix{
      const gain=this.volume_linear
      return spatial?spatial(this,stream,gain):{gain,pan:0}
    }
    #update(){
      if(!this.is_inside_tree()||!this.#playbacks.length)return
      for(const p of this.#playbacks){
        const {gain,pan}=this.#mix(p.cue)
        p.handle?.mix(gain,pan,this.#pitch)
      }
    }
    #start(p:Playback){
      const backend=this.get_tree().services.audio
      if(!backend)throw Error('Audio backend required')
      const version=++p.generation
      const options={...this.#mix(p.cue),pitch:this.#pitch,loop:false,
        offset:p.offset,spatial:!!spatial}
      p.handle=p.binding._start(backend,options,()=>{
        // A stopped BufferSource can still deliver an already queued callback.
        if(version!==p.generation)return
        p.ended=true
        p.handle=undefined
      })
    }
    play(from_position=0){
      const stream=this.#stream
      if(!stream)return
      if(!this.is_inside_tree())throw Error('Playback requires the node to be inside a scene tree')
      if(!Number.isFinite(from_position))throw RangeError('Invalid playback offset')
      if(stream.is_monophonic())this.stop()
      const p:Playback={binding:stream._playback(),offset:stream._offset(from_position),paused:false,ended:false,generation:0}
      if(!spatial)this.#start(p)
      this.#playbacks.push(p)
      while(this.#playbacks.length>this.#max)disconnect(this.#playbacks.shift()!)
      if(this.#clip)this._setAnimationParameter('parameters/switch_to_clip',this.#clip)
    }
    _playAnimationCue(sample:Resource,start:number,end:number){
      if(!(sample instanceof AudioSample)||!this.is_inside_tree())throw Error('Invalid animation audio target')
      if(start+end>=sample.duration)return
      // Animation tracks have separate polyphonic voices. Never replace the
      // stream assigned in the inspector or interrupt unrelated voices.
      const p:Playback={binding:sample._playback(),offset:sample._offset(start),cue:sample,
        endAt:end?sample.duration-end:undefined,paused:false,ended:false,generation:0}
      if(!spatial)this.#start(p)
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
    seek(seconds:number){if(this.is_playing()){this.stop();this.play(seconds)}}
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
      if(this.autoplay)this.play()
      this.stream_paused=false
    }
    [leaving](){this.stream_paused=true;super[leaving]()}
    [dispose](){this.stop();super[dispose]()}
    [internalActive](physics:boolean){return physics===!!spatial&&this.#playbacks.length!==0}
    [internalStep](_physics:boolean,_delta:number){
      if(spatial){
        for(const p of this.#playbacks)if(!p.handle&&!p.ended&&!p.paused)this.#start(p)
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
    }
  }
}

function spatialMix(node:Node,stream:AudioStream,gain:number):Mix{
  const player=node as AudioStreamPlayer2D
  const view=player.get_tree().viewport
  if(!view)throw Error('Positional audio requires a viewport')
  const p=player.global_position,centre=view.size.times(.5)
  const distance=p.minus(view.viewportToWorld(centre)).length()
  if(distance>player.max_distance)return {gain:0,pan:0}
  const relative=(view.worldToViewport(p).x-centre.x)/view.size.x
  const pan=Math.max(-1,Math.min(1,relative))*player.panning_strength*stream.panning
  return {gain:gain*.5*(1-distance/player.max_distance)**player.attenuation,
          pan:Math.max(-1,Math.min(1,pan))}
}

// Name the mixin interface explicitly. Emitting an inferred intersection
// would expose the private internal symbols of Node in third-party .d.ts files.
interface PlayerAPI {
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
  set_bus(v:string):void
  get_bus():string
  set_playing(v:boolean):void
  set_stream_paused(v:boolean):void
  get_stream_paused():boolean
  set_autoplay(v:boolean):void
  is_autoplay_enabled():boolean
}
const FlatPlayer:new()=>Node&PlayerAPI=/* @__PURE__ */player(Node)
const SpatialPlayer:new()=>Node2D&PlayerAPI=/* @__PURE__ */player(Node2D,spatialMix)
export class AudioStreamPlayer extends FlatPlayer {}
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
