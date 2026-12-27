import {AudioStream,AudioStreamPlayback} from './audio.js'
import type {AudioBackend,AudioMixSource,AudioOptions,AudioVoice} from './audio-port.js'
import {RandomStream,randf_range} from './random.js'
import {Vector2} from './value.js'

const f=Math.fround
function checkCount(count:number,max:number){
  if(!Number.isInteger(count)||count<0||count>max)throw RangeError('Invalid audio stream count')
}
function finite(n:number){
  n=f(n)
  if(!Number.isFinite(n))throw RangeError('Invalid audio parameter')
  return n
}
function linear(db:number){return db===-Infinity?0:10**(finite(db)/20)}
function positive(n:number){
  if(!(finite(n)>0))throw RangeError('Invalid stream pitch')
  return f(n)
}

// A layer can outlive several host voices across pauses. Only the current
// voice may signal completion, even if an SDK queues onended during stop().
class Layer {
  readonly playback:AudioStreamPlayback
  voice?:AudioVoice
  offset:number
  loops=0
  generation=0
  gain=1
  pitch=1
  bus?:string
  synchronized=false
  constructor(readonly stream:AudioStream,from:number,backend?:AudioMixSource){
    this.playback=stream._playback(backend)
    this.offset=stream._offset(from)
  }
  parameters(mix:AudioOptions){
    // Stream playback is mixed through the parent. An explicit sample
    // playback has its own bus, as in AudioStreamPlaybackPolyphonic.
    const gain=this.bus===undefined?mix.gain:mix.server?.busGain(this.bus)??1
    return {gain:gain*this.gain,pan:mix.pan,pitch:this.playback._pitch(this.pitch,mix.pitch)}
  }
  update(mix:AudioOptions){
    const {gain,pan,pitch}=this.parameters(mix)
    this.voice?.mix(gain,pan,pitch)
  }
  open(audio:AudioBackend,mix:AudioOptions,done:()=>void){
    const generation=++this.generation
    const route=this.bus===undefined?mix.route:()=>mix.server?.busEffects?.(this.bus!)
    const voice=this.playback._start(audio,{...mix,...this.parameters(mix),offset:this.offset,
      route,synchronized:this.synchronized||mix.synchronized},()=>{
      if(generation!==this.generation)return
      this.voice=undefined
      done()
    })
    if(this.generation===generation)this.voice=voice
    else voice.stop()
  }
  release(paused=false){
    this.generation++
    const voice=this.voice
    if(voice){
      this.loops+=voice.loops?.()??0
      this.voice=undefined
      if(paused&&voice.pause)this.offset=voice.pause()
      else{this.offset=voice.position();voice.stop()}
    }
    if(!paused)this.playback._close()
  }
}

abstract class LayerPlayback extends AudioStreamPlayback {
  protected layers=new Set<Layer>()
  protected audio?:AudioBackend
  protected options?:AudioOptions
  protected persistent=false
  #ended?:()=>void
  #opening=false
  protected add(layer:Layer){
    this.layers.add(layer)
    if(this.audio)this.attach(layer)
  }
  protected remove(layer:Layer){
    if(!this.layers.delete(layer))return
    layer.release()
  }
  private attach(layer:Layer){
    layer.open(this.audio!,this.options!,()=>{
      this.remove(layer)
      if(!this.#opening&&!this.layers.size&&!this.persistent)this.finish()
    })
  }
  protected finish(){
    const done=this.#ended
    this._close()
    done?.()
  }
  protected position(){
    let at=0
    for(const layer of this.layers)at=Math.max(at,layer.voice?.position()??layer.offset)
    return at
  }
  protected loops(){
    let minimum=Infinity
    for(const layer of this.layers){
      if(!layer.stream._countsLoops)return 0
      minimum=Math.min(minimum,layer.loops+(layer.voice?.loops?.()??0))
    }
    return minimum===Infinity?0:minimum
  }
  protected update(){
    if(this.options)for(const layer of this.layers)layer.update(this.options)
  }
  protected prepare(_backend:AudioBackend,_options:AudioOptions){}
  override _start(backend:AudioBackend,options:AudioOptions,ended:()=>void):AudioVoice{
    this.prepare(backend,options)
    this.audio=backend
    this.options=options
    this.#ended=ended
    this.#opening=true
    try{for(const layer of this.layers)this.attach(layer)}
    catch(error){this._close();throw error}
    finally{this.#opening=false}
    if(!this.layers.size&&!this.persistent)this.finish()
    return {
      position:()=>this.position(),loops:()=>this.loops(),
      mix:(gain,pan,pitch)=>{this.options={...options,gain,pan,pitch};this.update()},
      pause:()=>{
        for(const layer of this.layers)layer.release(true)
        this.audio=this.options=undefined
        return this.position()
      },
      stop:()=>this._close()
    }
  }
  override _step(delta:number){
    for(const layer of this.layers)layer.playback._step(delta)
  }
  override _close(){
    for(const layer of this.layers)this.remove(layer)
    this.audio=this.options=this.#ended=undefined
  }
  protected override _halt(){
    for(const layer of this.layers)layer.playback.stop()
    this._close()
    super._halt()
  }
}

export class AudioStreamPolyphonic extends AudioStream {
  #polyphony=32
  constructor(count=32,path='',panning=.5){
    super(path,0,panning)
    this.polyphony=count
  }
  get polyphony(){return this.#polyphony}
  set polyphony(count:number){checkCount(count,128);this.#polyphony=count}
  set_polyphony(count:number){this.polyphony=count}
  get_polyphony(){return this.polyphony}
  override is_monophonic(){return true}
  override is_meta_stream(){return true}
  override _playback(){return new AudioStreamPlaybackPolyphonic(this.polyphony)}
  override instantiate_playback(){return this._playback()}
  override duplicate(){return new AudioStreamPolyphonic(this.polyphony,'',this.panning)}
}

type Slot=Layer&{id:number;index:number;stopping:boolean;pending:boolean;previous:number}
const slotShift=4294967296
export class AudioStreamPlaybackPolyphonic extends LayerPlayback {
  static readonly INVALID_ID=-1
  #counter=1
  #voices:(Slot|undefined)[]
  constructor(count=32){
    super()
    this.#voices=new Array(count)
    this.persistent=true
  }
  #find(id:number){
    const slot=this.#voices[Math.floor(id/slotShift)]
    return slot?.id===id?slot:undefined
  }
  play_stream(stream:AudioStream|null,from_offset=0,volume_db=0,pitch_scale=1,playback_type=0,bus='Master'){
    if(!stream)return -1
    const index=this.#voices.findIndex(v=>!v)
    if(index<0)return -1
    const gain=linear(volume_db),pitch=positive(pitch_scale)
    const slot=Object.assign(new Layer(stream,finite(from_offset),this.audio),{
      index,id:index*slotShift+this.#counter,stopping:false,pending:true,gain,previous:gain,pitch
    })
    this.#counter=(this.#counter+1)>>>0
    if(playback_type===2&&stream.can_be_sampled())slot.bus=bus
    this.#voices[index]=slot
    try{this.add(slot)}
    catch(error){this.remove(slot);throw error}
    return slot.id
  }
  set_stream_volume(id:number,db:number){
    const slot=this.#find(id)
    if(!slot)return
    slot.gain=linear(db)
    if(this.options)slot.update(this.options)
  }
  set_stream_pitch_scale(id:number,scale:number){
    const slot=this.#find(id)
    if(!slot)return
    slot.pitch=positive(scale)
    if(this.options)slot.update(this.options)
  }
  is_stream_playing(id:number){return !!this.#find(id)}
  stop_stream(id:number){
    const slot=this.#find(id)
    if(slot)slot.stopping=true
  }
  protected override remove(layer:Slot){
    if(this.#voices[layer.index]===layer)this.#voices[layer.index]=undefined
    super.remove(layer)
  }
  protected override position(){return 0}
  protected override loops(){return 0}
  override seek(_time=0){} // The slot pool has no shared cursor.
  override _step(delta:number){
    for(const slot of this.#voices)if(slot?.stopping)this.remove(slot)
    super._step(delta)
  }
  protected override _begin(){
    if(this._active)this._halt()
    this._active=true
  }
  protected override _mix(rate:number,frames:number){
    const left=new Float32Array(frames),right=new Float32Array(frames)
    for(const slot of this.#voices){
      if(!slot)continue
      if(slot.pending){
        if(slot.stopping){this.remove(slot);continue}
        slot.playback.start(slot.offset)
        slot.pending=false
      }
      const next=slot.stopping?0:slot.gain
      const data=slot.playback.mix_audio(rate*slot.pitch,frames)
      for(let i=0;i<data.length;i++){
        const level=slot.previous+(next-slot.previous)*i/frames
        left[i]+=data[i].x*level
        right[i]+=data[i].y*level
      }
      slot.previous=next
      if(slot.stopping||data.length<frames)this.remove(slot)
    }
    return Array.from(left,(x,i)=>new Vector2(x,right[i]))
  }
}

type Choice={stream:AudioStream|null;weight:number}
type RandomSettings={mode:number;pitch:number;volume:number;panning:number}
export class AudioStreamRandomizer extends AudioStream {
  static readonly PLAYBACK_RANDOM_NO_REPEATS=0
  static readonly PLAYBACK_RANDOM=1
  static readonly PLAYBACK_SEQUENTIAL=2
  #pool:Choice[]=[]
  #last:AudioStream|null=null
  #mode=0
  #pitch=1
  #volume=0
  constructor(config?:RandomSettings,entries:readonly Choice[]=[],path='',private readonly random=new RandomStream()){
    super(path,0,config?.panning)
    if(config){
      this.playback_mode=config.mode
      this.random_pitch=config.pitch
      this.random_volume_offset_db=config.volume
    }
    this.#pool=entries.map(({stream,weight})=>({stream,weight:finite(weight)}))
  }
  get streams_count(){return this.#pool.length}
  set streams_count(n:number){
    checkCount(n,65536)
    while(this.#pool.length<n)this.#pool.push({stream:null,weight:1})
    this.#pool.length=n
  }
  get playback_mode(){return this.#mode}
  set playback_mode(mode:number){checkCount(mode,2);this.#mode=mode}
  get random_pitch(){return this.#pitch}
  set random_pitch(pitch:number){this.#pitch=Math.max(1,finite(pitch))}
  get random_pitch_semitones(){return f(12*f(Math.log2(Math.max(1,this.#pitch))))}
  set random_pitch_semitones(n:number){this.#pitch=positive(2**f(finite(n)*f(.08333333)))}
  get random_volume_offset_db(){return this.#volume}
  set random_volume_offset_db(n:number){this.#volume=Math.max(0,finite(n))}
  get_streams_count(){return this.streams_count}
  set_streams_count(n:number){this.streams_count=n}
  get_playback_mode(){return this.playback_mode}
  set_playback_mode(n:number){this.playback_mode=n}
  get_random_pitch(){return this.random_pitch}
  set_random_pitch(n:number){this.random_pitch=n}
  get_random_pitch_semitones(){return this.random_pitch_semitones}
  set_random_pitch_semitones(n:number){this.random_pitch_semitones=n}
  get_random_volume_offset_db(){return this.random_volume_offset_db}
  set_random_volume_offset_db(n:number){this.random_volume_offset_db=n}
  override _contains(target:AudioStream):boolean{
    return this===target||this.#pool.some(({stream})=>stream?._contains(target))
  }
  add_stream(index:number,stream:AudioStream|null,weight=1){
    if(index<0)index=this.streams_count
    checkCount(index,this.streams_count)
    if(stream?._contains(this))throw Error('Recursive audio stream')
    this.#pool.splice(index,0,{stream,weight:finite(weight)})
    this.emit_changed?.()
  }
  move_stream(from:number,to:number){
    if(!this.#pool[from])return
    checkCount(to,this.streams_count)
    const [entry]=this.#pool.splice(from,1)
    this.#pool.splice(to>from?to-1:to,0,entry)
    this.emit_changed?.()
  }
  remove_stream(index:number){
    if(!this.#pool[index])return
    this.#pool.splice(index,1)
    this.emit_changed?.()
  }
  set_stream(index:number,stream:AudioStream|null){
    if(!this.#pool[index])return
    if(stream?._contains(this))throw Error('Recursive audio stream')
    this.#pool[index].stream=stream
    this.emit_changed?.()
  }
  get_stream(index:number){return this.#pool[index]?.stream??null}
  set_stream_probability_weight(index:number,weight:number){
    if(!this.#pool[index])return
    this.#pool[index].weight=finite(weight)
    this.emit_changed?.()
  }
  get_stream_probability_weight(index:number){return this.#pool[index]?.weight??0}
  override is_meta_stream(){return true}
  override is_monophonic(){return this.#pool.some(entry=>entry.stream?.is_monophonic())}
  override get_length():number{return this.#last?.get_length()??0}
  override _offset(at:number):number{return Math.max(0,at)}
  #choose(){
    if(this.#mode===2){
      // Sequential mode ignores weights and deduplicates by resource.
      const pool=[...new Set(this.#pool.map(x=>x.stream).filter((v):v is AudioStream=>!!v))]
      if(!pool.length)return null
      return pool[this.#last?(pool.indexOf(this.#last)+1)%pool.length:0]
    }
    const valid=this.#pool.filter(x=>x.stream&&x.weight>0)
    if(!valid.length)return null
    let pool=this.#mode===0?valid.filter(x=>x.stream!==this.#last):valid
    if(!pool.length)pool=valid
    let draw=randf_range(this.random,0,pool.reduce((total,x)=>total+x.weight,0))
    for(const entry of pool)if((draw-=entry.weight)<0)return entry.stream
    return pool[pool.length-1].stream
  }
  override _playback(backend?:AudioMixSource):AudioStreamPlayback{
    const selected=this.#choose()
    if(selected)this.#last=selected
    return new RandomPlayback(this,selected,this.random,backend)
  }
  override duplicate(){
    return new AudioStreamRandomizer({mode:this.#mode,pitch:this.#pitch,volume:this.#volume,panning:this.panning},
      this.#pool,'',this.random)
  }
}

class RandomPlayback extends LayerPlayback {
  #layer?:Layer
  #started=false
  constructor(private readonly owner:AudioStreamRandomizer,stream:AudioStream|null,
              private readonly random:RandomStream,backend?:AudioMixSource){
    super()
    if(stream)this.#layer=new Layer(stream,0,backend)
  }
  #select(from:number){
    const low=f(Math.log(f(1/this.owner.random_pitch))),high=f(Math.log(this.owner.random_pitch))
    const pitch=f(Math.exp(f(low+f(this.random.randf()*f(high-low)))))
    const range=this.owner.random_volume_offset_db
    const gain=f(linear(f(-range+f(this.random.randf()*2*range))))
    const layer=this.#layer
    if(layer){
      layer.offset=layer.stream._offset(from)
      layer.gain=gain
      layer.pitch=pitch
      this.layers.add(layer)
    }
  }
  protected override prepare(_backend:AudioBackend,options:AudioOptions){
    if(!this.layers.size)this.#select(options.offset)
  }
  protected override _begin(from:number){
    this.#select(from)
    const layer=this.#layer
    if(layer)layer.playback.start(layer.offset)
    this.#started=true
    this._active=!!layer?.playback.is_playing()
  }
  protected override _seek(at:number){if(this.#started)this.#layer?.playback.seek(at)}
  override get_playback_position():number{
    return this._live?super.get_playback_position():this.#layer?.playback.get_playback_position()??0
  }
  override get_loop_count():number{
    return this._live?super.get_loop_count():this.#layer?.playback.get_loop_count()??0
  }
  // Empty selections fill the caller's block with silence. A selected clip
  // may still have a primed block to drain after its source reaches EOF.
  protected override _hasAudio(){return true}
  protected override _mix(rate:number,frames:number){
    const layer=this.#layer
    if(!this.#started||!layer)return Array.from({length:frames},()=>new Vector2())
    const data=layer.playback.mix_audio(rate*layer.pitch,frames)
    this._active=layer.playback.is_playing()
    return data.map(v=>v.times(layer.gain))
  }
}

type Track={stream:AudioStream|null;db:number}
export class AudioStreamSynchronized extends AudioStream {
  static readonly MAX_STREAMS=32
  #tracks:Track[]=[]
  #count=0
  readonly _listeners=new Set<(reset:boolean)=>void>()
  constructor(tracks:readonly Track[]=[],path='',panning=.5){
    super(path,0,panning)
    this.stream_count=tracks.length
    this.#tracks=tracks.map(item=>({...item}))
  }
  get stream_count(){return this.#count}
  set stream_count(count:number){checkCount(count,32);this.#count=count}
  set_stream_count(n:number){this.stream_count=n}
  get_stream_count(){return this.stream_count}
  override _contains(target:AudioStream):boolean{
    return this===target||this.#tracks.some(({stream})=>stream?._contains(target))
  }
  set_sync_stream(i:number,stream:AudioStream|null){
    checkCount(i,31)
    if(stream?._contains(this))throw Error('Recursive audio stream')
    this.#tracks[i]={stream,db:this.get_sync_stream_volume(i)}
    for(const listener of [...this._listeners])listener(true)
  }
  get_sync_stream(i:number){return this.#tracks[i]?.stream??null}
  set_sync_stream_volume(i:number,db:number){
    checkCount(i,31)
    this.#tracks[i]={stream:this.get_sync_stream(i),db:db===-Infinity?db:finite(db)}
    for(const listener of this._listeners)listener(false)
  }
  get_sync_stream_volume(i:number){return this.#tracks[i]?.db??0}
  override get_length():number{
    let length=0
    for(let i=0;i<this.#count;i++)length=Math.max(length,this.get_sync_stream(i)?.get_length()??0)
    return length
  }
  override is_monophonic(){return true}
  override is_meta_stream(){return true}
  override _offset(at:number){return Math.max(0,at)}
  override _playback(backend?:AudioMixSource){return new AudioStreamPlaybackSynchronized(this,backend)}
  override duplicate(){
    const tracks=Array.from({length:this.#count},(_,i)=>({
      stream:this.get_sync_stream(i),db:this.get_sync_stream_volume(i)
    }))
    return new AudioStreamSynchronized(tracks,'',this.panning)
  }
}

export class AudioStreamPlaybackSynchronized extends LayerPlayback {
  #track=new Map<Layer,number>()
  constructor(private readonly owner=new AudioStreamSynchronized(),backend?:AudioMixSource){super(undefined,backend)}
  #changed=(reset:boolean)=>{
    if(reset){
      if(this._active)this.stop()
      else this.finish()
      return
    }
    for(const [layer,i] of this.#track)layer.gain=linear(this.owner.get_sync_stream_volume(i))
    this.update()
  }
  #create(from:number,audio?:AudioMixSource){
    for(let i=0;i<this.owner.stream_count;i++){
      const stream=this.owner.get_sync_stream(i)
      if(!stream)continue
      const layer=new Layer(stream,from,audio)
      layer.gain=linear(this.owner.get_sync_stream_volume(i))
      layer.synchronized=true
      this.#track.set(layer,i)
      this.add(layer)
    }
    this.owner._listeners.add(this.#changed)
  }
  protected override prepare(backend:AudioBackend,options:AudioOptions){
    if(!this.layers.size)this.#create(options.offset,backend)
  }
  protected override remove(layer:Layer){
    this.#track.delete(layer)
    super.remove(layer)
  }
  override _close(){
    this.owner._listeners.delete(this.#changed)
    super._close()
  }
  protected override _begin(from:number){
    if(this._active)this._halt()
    this.#create(from,this.backend)
    for(const layer of this.layers)layer.playback.start(layer.offset)
    this._active=!!this.layers.size
    if(!this._active)this._close()
  }
  protected override _seek(at:number){
    for(const layer of this.layers)layer.playback.seek(at)
  }
  override get_playback_position(){
    if(this._live)return super.get_playback_position()
    let position=0
    for(const {playback} of this.layers)if(playback.is_playing())position=Math.max(position,playback.get_playback_position())
    return position
  }
  override get_loop_count(){
    if(this._live)return super.get_loop_count()
    let count=Infinity
    for(const {playback} of this.layers)if(playback.is_playing())count=Math.min(count,playback.get_loop_count())
    return count===Infinity?0:count
  }
  protected override _mix(rate:number,frames:number){
    const left=new Float32Array(frames),right=new Float32Array(frames)
    let playing=false
    for(const {playback,gain} of this.layers){
      if(!playback.is_playing())continue
      playing=true
      const data=playback.mix_audio(rate,frames)
      for(let i=0;i<data.length;i++){
        left[i]+=data[i].x*gain
        right[i]+=data[i].y*gain
      }
    }
    if(!playing)this._halt()
    return Array.from(left,(x,i)=>new Vector2(x,right[i]))
  }
}
