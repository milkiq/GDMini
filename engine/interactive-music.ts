import {AudioSample,AudioStream,AudioStreamPlayback} from './audio.js'
import type {AudioBackend,AudioMixSource,AudioOptions,AudioVoice} from './audio-port.js'
import {Vector2} from './value.js'

declare const GDMINI_AUDIO_MIX:boolean

type Source={
  asset:string;duration:number;rate:number;loop:boolean;offset:number
  bpm:number;beats:number;bar:number;panning:number
}

class CompressedSample extends AudioSample {
  constructor(private readonly source?:Source,path='',backend?:AudioMixSource){
    super(path,source?.duration,source?.panning,backend)
  }
  get asset(){return this.source?.asset??''}
  get mix_rate(){return this.source?.rate??44100}
  get loop(){return this.source?.loop??false}
  get loop_mode(){return Number(this.loop)}
  override get loop_offset(){return this.source?.offset??0}
  override get bpm(){return this.source?.bpm??0}
  override get beat_count(){return this.source?.beats??0}
  override get bar_beats(){return this.source?.bar??4}
  has_loop(){return this.loop}
  get_loop_offset(){return this.loop_offset}
  get_bpm(){return this.bpm}
  get_beat_count(){return this.beat_count}
  get_bar_beats(){return this.bar_beats}
}
export class AudioStreamOggVorbis extends CompressedSample {}
export class AudioStreamMP3 extends CompressedSample {}

type Clip={name:string;stream:AudioSample;advance:number;next:number}
type Transition={from:number;to:number;when:number;seek:number;fade:number;beats:number;hold:boolean}
type StreamInfo={initial:number;panning:number;transitions:readonly Transition[]}
const automatic={from:-1,to:-1,when:1,seek:1,fade:4,beats:1,hold:false}

export class AudioStreamInteractive extends AudioStream {
  readonly initial_clip:number
  readonly clip_count:number
  #transitions=new Map<string,Transition>()
  constructor(info?:StreamInfo,private readonly clips:readonly Clip[]=[],path=''){
    super(path,0,info?.panning)
    this.initial_clip=info?.initial??0
    this.clip_count=clips.length
    for(const rule of info?.transitions??[])this.#transitions.set(rule.from+','+rule.to,rule)
  }
  override is_monophonic(){return true}
  override is_meta_stream(){return true}
  override _playback(){return new AudioStreamPlaybackInteractive(this)}
  _clip(index:number){
    const clip=this.clips[index]
    if(!clip)throw RangeError('Invalid audio clip '+index)
    return clip
  }
  _transition(from:number,to:number){
    return this.#transitions.get(from+','+to)??this.#transitions.get(from+',-1')??
           this.#transitions.get('-1,'+to)??this.#transitions.get('-1,-1')??automatic
  }
  has_transition(from:number,to:number){return this.#transitions.has(from+','+to)}
  get_clip_count(){return this.clip_count}
  get_initial_clip(){return this.initial_clip}
  get_clip_name(index:number){return this._clip(index).name}
  get_clip_stream(index:number){return this._clip(index).stream}
  get_clip_auto_advance(index:number){return this._clip(index).advance}
  get_clip_auto_advance_next_clip(index:number){return this._clip(index).next}
}

type Channel={
  voice?:AudioVoice;index:number;gain:number;slope:number;offset:number
  next:number;ended:boolean;generation:number;manual?:AudioStreamPlayback
}
type Change={target:number;delay:number;offset:number;fade:number;seconds:number;hold:boolean}

function duration(sample:AudioSample){
  return sample.beat_count&&sample.bpm?sample.beat_count*60/sample.bpm:sample.duration
}

// Each player owns an independent clip cursor, fade envelopes, transitions and
// hold memory. The resource holds only immutable clip and transition tables.
export class AudioStreamPlaybackInteractive extends AudioStreamPlayback {
  #current=-1
  #request=-1
  #lastMix?:number
  #requestedAt?:number
  #held=-1
  #change?:Change
  #channels=new Map<number,Channel>()
  #positions=new Map<number,number>()
  #backend?:AudioBackend
  #mix?:AudioOptions
  #ended?:()=>void
  constructor(private readonly stream?:AudioStreamInteractive){super()}
  get_current_clip_index(){return this.#current}
  switch_to_clip(index:number){
    if(index!==-1)this.stream!._clip(index)
    this.#request=index
    this.#requestedAt=this.#backend?.audioTime?.()
  }
  switch_to_clip_by_name(name:string){
    if(!name){this.switch_to_clip(-1);return}
    for(let i=0;i<this.stream!.clip_count;i++){
      if(this.stream!.get_clip_name(i)===name){this.switch_to_clip(i);return}
    }
    throw Error('Unknown audio clip '+name)
  }
  #update(c:Channel){
    if(!c.voice)return
    const {gain,pan,pitch}=this.#mix!
    c.voice.mix(gain*c.gain,pan,pitch)
  }
  #attach(c:Channel){
    const sample=this.stream!.get_clip_stream(c.index),version=++c.generation
    if(!this.#backend){
      c.manual=sample.instantiate_playback()
      c.manual.start(c.offset)
      return
    }
    const options={...this.#mix!,offset:sample._offset(c.offset),gain:this.#mix!.gain*c.gain}
    c.voice=sample._open(this.#backend!,options,()=>{
      if(c.generation!==version)return
      c.ended=true
      // A host callback can precede the next input/idle step. Once the
      // final channel has drained, a stale request cannot revive it.
      if(this.#request!==-1||this.#change)return
      for(const voice of this.#channels.values())if(!voice.ended||voice.next!==-1)return
      this.#finish()
    })
  }
  #detach(c:Channel){
    c.generation++
    if(c.manual){
      c.offset=c.manual.get_playback_position()
      c.manual.stop()
      c.manual=undefined
    }
    if(c.voice){
      c.offset=c.voice.position()
      c.voice.stop()
      c.voice=undefined
    }
  }
  #remove(c:Channel){
    this.#detach(c)
    this.#positions.set(c.index,c.offset)
    this.#channels.delete(c.index)
  }
  #begin(index:number,offset:number,fade:number){
    const clip=this.stream!._clip(index)
    const prior=this.#channels.get(index)
    if(prior)this.#remove(prior)
    let next=-1
    if(clip.advance===1&&clip.next!==index)next=clip.next
    if(clip.advance===2&&this.#held!==-1){next=this.#held;this.#held=-1}
    const c={index,gain:fade>0?0:1,slope:fade>0?1/fade:0,offset,next,ended:false,generation:0}
    this.#attach(c)
    this.#channels.set(index,c)
    this.#current=index
  }
  #plan(target:number,auto:boolean){
    const current=this.#channels.get(this.#current)!
    const rule=this.stream!._transition(this.#current,target)
    const sample=this.stream!.get_clip_stream(this.#current)
    const position=current.voice?.position()??current.manual?.get_playback_position()??current.offset
    const when=auto?3:rule.when
    const beat=sample.bpm?60/sample.bpm:0
    const interval=when===1?beat:when===2?beat*sample.bar_beats:0
    const delay=current.ended?0:when===3?Math.max(0,duration(sample)-position):
      interval?interval-position%interval:0
    let offset=0
    if(rule.seek===2)offset=this.#positions.get(target)??0
    else if(rule.seek===0&&when!==3){
      offset=position+delay
      if(offset>duration(this.stream!.get_clip_stream(target)))offset=0
    }
    const fade=rule.fade===4?(rule.seek===1?2:3):rule.fade
    this.#change={target,delay,offset,fade,seconds:rule.beats*(beat||1),hold:rule.hold}
    current.next=-1
  }
  #commit(){
    const {target,offset,fade,seconds,hold}=this.#change!
    this.#change=undefined
    const source=this.#channels.get(this.#current)!
    if(!source.ended&&seconds>0&&(fade===2||fade===3))source.slope=-1/seconds
    else this.#remove(source)
    this.#begin(target,offset,fade===1||fade===3?seconds:0)
    if(hold)this.#held=source.index
  }
  // Godot's interactive stream ignores the enclosing player's pitch.
  // Each nested sample still follows the server-wide playback rate.
  override _pitch(_local:number,global:number){return global}
  override seek(_time=0){} // An interactive stream has no global timeline.
  protected override _begin(){
    if(this._active)this._halt()
    if(!this.stream?.clip_count)return
    this.#begin(this.stream.initial_clip,0,0)
    this._active=true
  }
  protected override _halt(){
    this._close()
    super._halt()
  }
  protected override _mix(_rate:number,frames:number):Vector2[]{
    if(typeof GDMINI_AUDIO_MIX!=='undefined'&&!GDMINI_AUDIO_MIX)return super._mix(_rate,frames)
    // Reuse the transition queue and envelopes, but read the children
    // directly. Detached playbacks must never start a device voice.
    const left=new Float32Array(frames),right=new Float32Array(frames)
    const hz=this.stream!.get_clip_stream(this.#current)._audio?.sampleRate??44100
    this._step(0)
    for(let offset=0;offset<frames&&this._active;offset+=128){
      const size=Math.min(128,frames-offset)
      for(const c of this.#channels.values()){
        if(!c.manual||c.ended)continue
        const block=c.manual.mix_audio(1,size)
        for(let i=0;i<block.length;i++){
          const gain=Math.min(1,Math.max(0,c.gain+c.slope*i/hz))
          left[offset+i]+=block[i].x*gain
          right[offset+i]+=block[i].y*gain
        }
        if(block.length<size||!c.manual.is_playing())c.ended=true
      }
      this._step(size/hz)
    }
    return Array.from(left,(x,i)=>new Vector2(x,right[i]))
  }
  override _start(backend:AudioBackend,options:AudioOptions,ended:()=>void):AudioVoice{
    this.#backend=backend;this.#mix=options;this.#ended=ended
    this.#lastMix=backend.audioTime?.()
    if(this.#current===-1)this.#begin(this.stream!.initial_clip,0,0)
    else for(const c of this.#channels.values())if(!c.ended)this.#attach(c)
    return {
      position:()=>0,
      mix:(gain,pan,pitch)=>{
        this.#mix={...options,gain,pan,pitch}
        for(const c of this.#channels.values())this.#update(c)
      },
      stop:()=>{for(const c of this.#channels.values())this.#detach(c)}
    }
  }
  override _step(delta:number){
    const current=this.#channels.get(this.#current)
    if(!current)return
    const now=this.#backend?.audioTime?.()
    let time=delta
    if(now!==undefined){
      const previous=this.#lastMix??now
      time=Math.max(0,now-previous)
      this.#lastMix=now
      if(time===0&&!current.ended)return
    }
    // Older fade tails advance by the full elapsed mixer time. A new fade
    // starts only at the request or quantized beat inside that interval.
    let transitionTime=time
    // Match the native one-slot switch request. Until a mix boundary the
    // previous clip remains current, even if switch_to_clip was already called.
    if(this.#request!==-1){
      if(now!==undefined&&this.#requestedAt!==undefined)
        transitionTime=Math.max(0,Math.min(time,now-this.#requestedAt))
      this.#plan(this.#request,false)
      this.#request=-1
    }else if(this.#change){
      this.#change.delay-=time
      transitionTime=Math.max(0,-this.#change.delay)
    }
    if(!this.#change&&current.next!==-1&&(current.slope===0||current.ended))
      this.#plan(current.next,true)
    const switched=this.#change&&(this.#change.delay<=0||current.ended)
    if(switched)this.#commit()
    for(const c of this.#channels.values()){
      if(c.ended){
        // A short destination can finish before a long source fade. Keep the
        // cursor until the tail also drains, or a new request supersedes it.
        if(c.index!==this.#current)this.#remove(c)
      }else if(c.slope){
        const seconds=switched&&(c===current||c.index===this.#current)?transitionTime:time
        c.gain+=seconds*c.slope
        if(c.gain<=0&&c.slope<0)this.#remove(c)
        else{
          if(c.gain>=1){c.gain=1;c.slope=0}
          this.#update(c)
        }
      }
    }
    const last=this.#channels.get(this.#current)
    if(this.#channels.size===1&&last?.ended)this.#remove(last)
    if(!this.#channels.size)this.#finish()
  }
  #finish(){
    const ended=this.#ended
    this._active=false
    this._close()
    ended?.()
  }
  override _close(){
    for(const c of this.#channels.values())this.#detach(c)
    this.#channels.clear();this.#positions.clear()
    this.#current=this.#request=this.#held=-1
    this.#lastMix=this.#requestedAt=undefined
    this.#change=undefined
    this.#backend=undefined
    this.#mix=undefined
    this.#ended=undefined
  }
}
