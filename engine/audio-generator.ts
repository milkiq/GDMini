import {AudioStream,AudioStreamPlaybackResampled} from './audio.js'
import type {AudioBackend,AudioMixSource,AudioOptions,AudioPCMVoice,AudioVoice} from './audio-port.js'
import type {Vector2} from './value.js'

type Settings={mode:number;rate:number;seconds:number;panning:number}
const block=128
const f=Math.fround

export class AudioStreamGenerator extends AudioStream {
  static readonly MIX_RATE_OUTPUT=0
  static readonly MIX_RATE_INPUT=1
  static readonly MIX_RATE_CUSTOM=2
  static readonly MIX_RATE_MAX=3
  #mode=2
  #rate=44100
  #seconds=.5
  constructor(config?:Settings,path='',audio?:AudioMixSource){
    super(path,0,config?.panning,audio)
    if(config){
      this.mix_rate_mode=config.mode
      this.mix_rate=config.rate
      this.buffer_length=config.seconds
    }
  }
  get mix_rate_mode(){return this.#mode}
  set mix_rate_mode(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>2)throw RangeError('Invalid generator rate mode')
    this.#mode=mode
  }
  get mix_rate(){return this.#rate}
  set mix_rate(rate:number){
    rate=f(rate)
    if(!(rate>0&&rate<=384000))throw RangeError('Invalid generator rate')
    this.#rate=rate
  }
  get buffer_length(){return this.#seconds}
  set buffer_length(seconds:number){
    seconds=f(seconds)
    if(!(seconds>=0&&seconds<=60))throw RangeError('Invalid generator buffer length')
    this.#seconds=seconds
  }
  set_mix_rate(rate:number){this.mix_rate=rate}
  get_mix_rate(){return this.mix_rate}
  set_mix_rate_mode(mode:number){this.mix_rate_mode=mode}
  get_mix_rate_mode(){return this.mix_rate_mode}
  set_buffer_length(seconds:number){this.buffer_length=seconds}
  get_buffer_length(){return this.buffer_length}
  override is_monophonic(){return true}
  override _playback(audio=this._audio){
    const output=audio?.sampleRate??44100
    const rate=this.#mode===2?this.#rate:this.#mode===1?audio?.inputSampleRate??output:output
    return new AudioStreamGeneratorPlayback(rate,this.#seconds,audio)
  }
  override instantiate_playback(){return this._playback()}
  override duplicate(){
    return new AudioStreamGenerator({mode:this.#mode,rate:this.#rate,seconds:this.#seconds,panning:this.panning},'',this._audio)
  }
}

export class AudioStreamGeneratorPlayback extends AudioStreamPlaybackResampled {
  #left:Float32Array
  #right:Float32Array
  #mask:number
  #head=0
  #count=0
  #skips=0
  #scheduled=0
  #submitted=false
  #blocks=0
  #device?:AudioPCMVoice
  constructor(private readonly rate=44100,seconds=.5,audio?:AudioMixSource){
    super(undefined,audio)
    const target=Math.trunc(f(rate*seconds))
    if(!(rate>0&&target>=0&&target<4194304))throw RangeError('Invalid generator capacity')
    // nearest_shift uses the next *strictly* greater power of two.
    // One cell stays empty to distinguish a full ring from an empty one.
    const length=2**(32-Math.clz32(target))
    this.#mask=length-1
    this.#left=new Float32Array(length)
    this.#right=new Float32Array(length)
  }
  get_frames_available(){this.#poll();return this.#mask-this.#count}
  can_push_buffer(amount:number){return this.get_frames_available()>=amount}
  get_skips(){this.#poll();return this.#skips}
  clear_buffer(){
    if(this.is_playing()||this.#device)return
    this.#head=this.#count=this.#scheduled=this.#blocks=0
    this._time=0
  }
  #write(frame:Vector2){
    const index=(this.#head+this.#count)&this.#mask
    this.#left[index]=frame.x
    this.#right[index]=frame.y
    this.#count++
  }
  push_frame(frame:Vector2){
    if(this.#count===this.#mask&&!this.can_push_buffer(1))return false
    this.#write(frame)
    this.#defer()
    return true
  }
  push_buffer(frames:readonly Vector2[]){
    if(!this.can_push_buffer(frames.length))return false
    for(const frame of frames)this.#write(frame)
    this.#defer()
    return true
  }
  #consume(count:number){
    this.#head=(this.#head+count)&this.#mask
    this.#count-=count
  }
  // Only submitted frames can have reached a device. Credits advance in
  // 128-frame refills even when the JS game frame arrives very late.
  #poll(){
    if(!this.#device)return
    const total=Math.floor((this.#device.position()*this.rate+1e-7)/block)
    const requests=total-this.#blocks
    if(requests<=0)return
    const read=Math.min(requests*block,this.#scheduled)
    this.#skips+=requests-Math.floor(read/block)
    this.#consume(read)
    this.#scheduled-=read
    this.#blocks=total
    this._time=total*block/this.rate
  }
  #defer(){
    if(!this.#device||this.#submitted)return
    // Coalesce thousands of push_frame calls into one stereo buffer. A
    // promise also flushes input callbacks before the next game frame.
    this.#submitted=true
    Promise.resolve().then(()=>{this.#submitted=false;this.#flush()})
  }
  #flush(){
    if(!this.#device)return
    this.#poll()
    while(this.#scheduled<this.#count){
      const start=(this.#head+this.#scheduled)&this.#mask
      const n=Math.min(this.#count-this.#scheduled,this.#left.length-start)
      // The resampler primes one empty block before start and interpolates
      // with two history frames. Keep that delay on the device timeline.
      const at=((this.#blocks+1)*block+2+this.#scheduled)/this.rate
      this.#device.enqueue(at,this.rate,this.#left.subarray(start,start+n),this.#right.subarray(start,start+n))
      this.#scheduled+=n
    }
  }
  override _start(backend:AudioBackend,options:AudioOptions):AudioVoice{
    if(!backend.stream)throw Error('AudioStreamGenerator requires a buffered PCM audio backend')
    if(!this.#device){
      this.#skips=this.#blocks=this.#scheduled=this._time=0
      this.#device=backend.stream(options)
    }else{
      this.#device.mix(options.gain,options.pan,options.pitch)
      this.#device.setPaused(false)
    }
    this.#flush()
    const position=()=>{this.#poll();return this._time}
    return {
      position,
      pause:()=>{this.#device?.setPaused(true);return position()},
      mix:(gain,pan,pitch)=>this.#device?.mix(gain,pan,pitch),
      stop:()=>this._close()
    }
  }
  override _step(){this.#flush()}
  override _close(){
    this.#poll()
    this.#device?.stop()
    this.#device=undefined
    this.#scheduled=0
  }
  override seek(_time=0){} // A generator has no seekable backing media.
  protected override get _sourceRate(){return this.rate}
  protected override _begin(){
    if(this._time===0)this.begin_resample()
    this.#skips=this._time=0
    this._active=true
  }
  protected override _fill(left:Float32Array,right:Float32Array){
    if(!this._active)return 0
    const count=Math.min(block,this.#count)
    for(let i=0;i<count;i++){
      const at=(this.#head+i)&this.#mask
      left[4+i]=this.#left[at]
      right[4+i]=this.#right[at]
    }
    this.#consume(count)
    if(count<block){left.fill(0,4+count);right.fill(0,4+count);this.#skips++}
    this._time=f(this._time+f(block/this.rate))
    return block
  }
}
