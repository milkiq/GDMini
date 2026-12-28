import {AudioSample,AudioStream,AudioStreamPlayback} from './audio.js'
import type {AudioBackend,AudioMixSource,AudioOptions,AudioVoice} from './audio-port.js'
import {RandomStream} from './random.js'
import {Vector2} from './value.js'

declare const GDMINI_AUDIO_MIX:boolean
type Settings={loop:boolean;shuffle:boolean;fade:number;panning:number}
type Entry={slot:number;stream:AudioStream;length:number}
type Track=Entry&{playback:AudioStreamPlayback;voice?:AudioVoice;offset:number;generation:number;ended:boolean}
const limit=64
const slotValid=(n:number)=>Number.isInteger(n)&&n>=0&&n<limit
const f=Math.fround
function bpm(stream:AudioStream):number{
  return stream instanceof AudioSample?stream.bpm:stream instanceof AudioStreamPlaylist?stream.get_bpm():0
}
function length(stream:AudioStream){
  return stream instanceof AudioSample&&stream.beat_count>0&&stream.bpm>0?
    stream.beat_count*60/stream.bpm:stream.get_length()
}
function loops(stream:AudioStream){
  return stream instanceof AudioSample?stream.loop_mode!==0:stream instanceof AudioStreamPlaylist&&stream.loop
}

export interface AudioStreamPlaylist {[name:`stream_${number}`]:AudioStream|null}
export class AudioStreamPlaylist extends AudioStream {
  static get MAX_STREAMS(){return limit}
  private readonly slots:(AudioStream|null)[]
  private count=0
  private fade=f(.3)
  readonly _listeners=new Set<()=>void>()
  shuffle=false
  loop=true
  constructor(info?:Settings,streams:readonly (AudioStream|null)[]=[],path='',
              private readonly random=new RandomStream(),source?:AudioMixSource){
    super(path,0,info?.panning,source)
    this.slots=streams.slice(0,limit)
    this.count=this.slots.length
    if(info){this.shuffle=info.shuffle;this.loop=info.loop;this.fade_time=info.fade}
    // Godot exposes indexed properties even for slots beyond stream_count.
    const proto=AudioStreamPlaylist.prototype
    if(!('stream_0' in proto))for(let i=0;i<limit;i++){
      Object.defineProperty(proto,'stream_'+i,{
        get(this:AudioStreamPlaylist){return this.get_list_stream(i)},
        set(this:AudioStreamPlaylist,stream:AudioStream|null){this.set_list_stream(i,stream)}
      })
    }
  }
  get stream_count(){return this.count}
  set stream_count(n:number){if(Number.isInteger(n)&&n>=0&&n<=limit)this.count=n}
  get fade_time(){return this.fade}
  set fade_time(seconds:number){if(Number.isFinite(seconds))this.fade=f(seconds)}
  set_stream_count(n:number){this.stream_count=n}
  get_stream_count(){return this.stream_count}
  set_shuffle(enabled:boolean){this.shuffle=enabled}
  get_shuffle(){return this.shuffle}
  set_loop(enabled:boolean){this.loop=enabled}
  has_loop(){return this.loop}
  set_fade_time(seconds:number){this.fade_time=seconds}
  get_fade_time(){return this.fade_time}
  set_list_stream(i:number,stream:AudioStream|null){
    if(!slotValid(i)||stream?._contains(this))return
    this.slots[i]=stream
    for(const reset of [...this._listeners])reset()
  }
  get_list_stream(i:number){return slotValid(i)?this.slots[i]??null:null}
  override _contains(target:AudioStream):boolean{
    return this===target||this.slots.some(stream=>stream?._contains(target))
  }
  override is_meta_stream(){return true}
  override is_monophonic(){return true}
  get_bpm(){
    for(let i=0;i<this.count;i++){
      const stream=this.slots[i],tempo=stream?bpm(stream):0
      if(tempo)return tempo
    }
    return 0
  }
  override get_length(){
    let result=0
    for(let i=0;i<this.count;i++){
      const stream=this.slots[i]
      if(stream)result+=length(stream)
    }
    return result
  }
  _order(){
    const indices=Array.from({length:this.count},(_,i)=>i)
    if(this.shuffle)for(let i=0;i<this.count;i++){
      const j=this.random.randi()%this.count,other=indices[j]
      indices[j]=indices[i];indices[i]=other
    }
    const entries:Entry[]=[]
    for(const slot of indices){
      const stream=this.slots[slot]
      if(!stream)continue
      const seconds=length(stream)
      if(seconds>0&&Number.isFinite(seconds))entries.push({slot,stream,length:seconds})
    }
    return entries
  }
  override _offset(at:number){return Math.max(0,at)}
  override _playback(source=this._audio){return new AudioStreamPlaybackPlaylist(this,source)}
  override duplicate(){
    return new AudioStreamPlaylist({loop:this.loop,shuffle:this.shuffle,fade:this.fade,panning:this.panning},
      this.slots.slice(0,this.count),'',this.random,this._audio)
  }
}

// The detached PCM mixer and live host share the order, seek and loop cursor.
// A transition starts the destination at full gain and fades only the old tail.
export class AudioStreamPlaybackPlaylist extends AudioStreamPlayback {
  private order:Entry[]=[]
  private index=0
  private remaining=0
  private current?:Track
  private tail?:Track
  private tailGain=0
  private audio?:AudioBackend
  private options?:AudioOptions
  private ended?:()=>void
  private lastTime?:number
  constructor(private readonly owner:AudioStreamPlaylist,source?:AudioMixSource){super(undefined,source)}
  private invalidate=()=>{
    if(this.ended)this.finish()
    else this.stop()
  }
  private track(entry:Entry,offset:number):Track{
    return {...entry,offset,playback:entry.stream._playback(this.audio??this.backend),generation:0,ended:false}
  }
  private begin(from:number){
    const total=f(this.owner.get_length())
    if(!(total>0))return
    from=Math.max(0,from)
    if(from>=total){
      if(!this.owner.loop)return
      from=f(from)%total
    }
    this.order=this.owner._order()
    let offset=from
    for(this.index=0;this.index<this.order.length;this.index++){
      const entry=this.order[this.index]
      if(offset>=entry.length){offset-=entry.length;continue}
      this.remaining=entry.length-offset
      this.current=this.track(entry,offset)
      this._time=from;this._loops=0;this._active=true
      this.owner._listeners.add(this.invalidate)
      return
    }
  }
  private next(wrappedTime:number):boolean{
    if(++this.index>=this.order.length){
      if(!this.owner.loop)return false
      this.order=this.owner._order()
      if(!this.order.length)return false
      this.index=0
      this._loops++
      this._time=wrappedTime
    }
    const entry=this.order[this.index],previous=this.current!
    this.remaining=entry.length
    this.release(this.tail)
    this.tail=undefined
    if(entry.slot===previous.slot&&loops(previous.stream))return true
    if(entry.slot!==previous.slot&&this.owner.fade_time>0&&!previous.ended){
      this.tail=previous;this.tailGain=1
    }else this.release(previous)
    this.current=this.track(entry,0)
    return true
  }
  private fade(seconds:number){
    if(!this.tail)return
    this.tailGain=this.owner.fade_time>0?this.tailGain-seconds/this.owner.fade_time:0
    if(this.tailGain<=0){this.release(this.tail);this.tail=undefined}
  }
  private release(track?:Track,pause=false){
    if(!track)return
    track.generation++
    const voice=track.voice
    track.voice=undefined
    if(voice){
      if(pause&&voice.pause)track.offset=voice.pause()
      else{track.offset=voice.position();voice.stop()}
    }
    if(!pause){
      if(!this.audio)track.playback.stop()
      track.playback._close()
    }
  }
  private finish(){
    const done=this.ended
    this._close()
    done?.()
  }
  override _close(){
    this.owner._listeners.delete(this.invalidate)
    this.release(this.current);this.release(this.tail)
    this.current=this.tail=undefined
    this.options=this.audio=this.ended=this.lastTime=undefined
    this.order=[]
    this._active=false
  }
  protected override _halt(){this._close()}
  protected override _begin(from:number){
    this._close()
    this.begin(from)
    if(this.current)this.current.playback.start(this.current.offset)
  }
  protected override _seek(at:number){this._begin(at)}
  protected override _mix(_rate:number,frames:number){
    if(typeof GDMINI_AUDIO_MIX!=='undefined'&&!GDMINI_AUDIO_MIX)return []
    const zero=new Vector2(),output=new Array<Vector2>(frames).fill(zero)
    const dt=1/(this.backend?.sampleRate??44100)
    for(let base=0;base<frames&&this._active;base+=128){
      const count=Math.min(128,frames-base)
      let data=this.current!.playback.mix_audio(1,count),start=0
      let tail=this.tail?.playback.mix_audio(1,count),tailStart=0
      this._time+=dt*count
      for(let i=0;i<count;i++){
        let value=data[i-start]??zero
        this.remaining-=dt
        let changed=false
        if(this.remaining<0){
          const prior=this.current
          if(!this.next(dt*(count-i))){
            this._close()
            break
          }
          if(prior!==this.current){
            changed=true
            tail=data;tailStart=start
            const next=this.current!.playback
            next.start()
            // Godot fills the destination from the transition frame, whose
            // output already came from the previous track.
            data=next.mix_audio(1,count-i);start=i
          }
        }
        if(this.tail){
          const extra=changed?undefined:tail?.[i-tailStart]
          if(extra)value=value.plus(extra.times(this.tailGain))
          this.fade(dt)
        }
        output[base+i]=value
      }
    }
    return output
  }
  // Playlist scheduling follows the output clock. Godot passes a local
  // playback rate of one to its children, independent of the player's pitch.
  override _pitch(_local:number,global:number){return global}
  private open(track:Track,gain:number){
    if(track.ended||track.voice)return
    const audio=this.audio!,mix=this.options!,generation=++track.generation
    const voice=track.playback._start(audio,{...mix,offset:track.stream._offset(track.offset),
      gain:mix.gain*gain,pitch:track.playback._pitch(1,mix.pitch)},()=>{
      if(track.generation!==generation)return
      track.ended=true;track.voice=undefined
    })
    if(track.generation===generation&&!track.ended)track.voice=voice
    else voice.stop()
  }
  private update(){
    const options=this.options!
    for(const track of [this.current,this.tail]){
      if(!track)continue
      const gain=track===this.tail?this.tailGain:1
      if(!track.voice)this.open(track,gain)
      else track.voice.mix(options.gain*gain,options.pan,track.playback._pitch(1,options.pitch))
    }
  }
  override _start(audio:AudioBackend,options:AudioOptions,ended:()=>void):AudioVoice{
    this.audio=audio;this.options=options;this.ended=ended
    this.lastTime=audio.audioTime?.()
    try{
      if(!this.current)this.begin(options.offset)
      if(this.current)this.update()
      else this.finish()
    }catch(error){this._close();throw error}
    // The parent collects loop deltas when pausing. Count only this session
    // after reopening the voices.
    const base=this._loops
    return {
      position:()=>this._time+Math.min(this.remaining,Math.max(0,(this.audio?.audioTime?.()??0)-(this.lastTime??0))),
      loops:()=>this._loops-base,
      mix:(gain,pan,pitch)=>{
        if(!this.audio)return
        this.options={...options,gain,pan,pitch}
        this.update()
      },
      pause:()=>{
        this._step(0)
        this.release(this.current,true);this.release(this.tail,true)
        this.audio=this.options=this.lastTime=this.ended=undefined
        return this._time
      },
      stop:()=>this._close()
    }
  }
  override _step(delta:number){
    if(!this.audio||!this.current)return
    const now=this.audio.audioTime?.()
    let elapsed=now===undefined?delta:Math.max(0,now-(this.lastTime??now))
    this.lastTime=now
    if(now===undefined&&this.current.ended&&this.current.length===this.current.stream.get_length())
      elapsed=Math.max(elapsed,this.remaining)
    if(!(elapsed>0&&Number.isFinite(elapsed)))return
    while(elapsed>0&&this.current){
      const step=Math.min(elapsed,this.remaining)
      this._time+=step
      this.current.offset+=step
      this.current.playback._step(step)
      if(this.tail){
        this.tail.offset+=step
        this.tail.playback._step(step)
        this.fade(step)
      }
      this.remaining-=step;elapsed-=step
      if(this.remaining<=0&&!this.next(0)){this.finish();return}
    }
    // A slow frame may cross several tracks. Open only audible voices at the
    // current offset, without briefly playing every skipped track.
    this.update()
  }
}
