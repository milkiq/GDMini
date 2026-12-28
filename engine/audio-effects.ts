import {AudioEffect,AudioEffectInstance,finite} from './audio-effect-core.js'
import {AudioEffectCapture,AudioEffectSpectrumAnalyzer} from './audio-bus-taps.js'
import {AudioEffectReverb} from './audio-reverb.js'
import type {AudioStage,AudioFilterStage} from './audio-port.js'
export {AudioEffect,AudioEffectInstance} from './audio-effect-core.js'
export {AudioEffectCapture,AudioEffectSpectrumAnalyzer,AudioEffectSpectrumAnalyzerInstance} from './audio-bus-taps.js'
export {AudioEffectReverb} from './audio-reverb.js'

declare const GDMINI_AUDIO_EFFECT_INSTANCES:boolean
declare const GDMINI_AUDIO_BUS_DSP:boolean
declare const GDMINI_AUDIO_REVERB:boolean
declare const GDMINI_AUDIO_CAPTURE:boolean
declare const GDMINI_AUDIO_SPECTRUM:boolean
type FilterKind=AudioFilterStage['kind']
type Settings={volume_db?:number|null;pan?:number;cutoff_hz?:number;resonance?:number;gain?:number;db?:number;
  buffer_length?:number;fft_size?:number;predelay_msec?:number;predelay_feedback?:number;room_size?:number;
  damping?:number;spread?:number;hipass?:number;dry?:number;wet?:number}
export type EffectSpec={kind:string;properties:Settings;path?:string}
export type EffectSlot={effect:AudioEffect;enabled:boolean;instance?:AudioEffectInstance}
export type EffectConfig={effect:AudioEffect|EffectSpec;enabled:boolean}

export class AudioEffectAmplify extends AudioEffect {
  #volume=0
  constructor(data:Settings={},path=''){
    super(path)
    this.volume_db=data.volume_db===null?-Infinity:data.volume_db??0
  }
  get volume_db(){return this.#volume}
  set volume_db(db:number){
    const value=db===-Infinity?db:finite(db)
    if(this.#volume===value)return
    this.#volume=value
    this._notify()
  }
  get volume_linear(){return Math.fround(10**(this.#volume/20))}
  set volume_linear(level:number){this.volume_db=20*Math.log10(Math.fround(level))}
  get_volume_db(){return this.volume_db}
  set_volume_db(db:number){this.volume_db=db}
  get_volume_linear(){return this.volume_linear}
  set_volume_linear(level:number){this.volume_linear=level}
  override duplicate(){return new AudioEffectAmplify({volume_db:this.#volume})}
}

export class AudioEffectPanner extends AudioEffect {
  #pan=0
  constructor(data:Settings={},path=''){super(path);this.pan=data.pan??0}
  get pan(){return this.#pan}
  set pan(value:number){
    this.#pan=finite(value)
    this._notify({kind:'pan',pan:Math.min(1,Math.max(-1,this.#pan))})
  }
  set_pan(value:number){this.pan=value}
  get_pan(){return this.pan}
  override duplicate(){return new AudioEffectPanner({pan:this.#pan})}
}

export class AudioEffectFilter extends AudioEffect {
  static readonly FILTER_6DB=0
  static readonly FILTER_12DB=1
  static readonly FILTER_18DB=2
  static readonly FILTER_24DB=3
  #cutoff=2000
  #resonance=.5
  #gain=1
  #db=0
  protected get mode():FilterKind{return 'lowpass'}
  constructor(data:Settings={},path=''){
    super(path)
    this.cutoff_hz=data.cutoff_hz??2000
    this.resonance=data.resonance??.5
    this.gain=data.gain??1
    this.db=data.db??0
  }
  #changed(){
    this._notify({kind:this.mode,cutoff:this.#cutoff,q:this.#resonance,gain:this.#gain,stages:this.#db+1})
  }
  get cutoff_hz(){return this.#cutoff}
  set cutoff_hz(value:number){this.#cutoff=Math.max(1,finite(value));this.#changed()}
  get resonance(){return this.#resonance}
  set resonance(value:number){this.#resonance=finite(value);this.#changed()}
  get gain(){return this.#gain}
  set gain(value:number){this.#gain=finite(value);this.#changed()}
  get db(){return this.#db}
  set db(value:number){
    if(!Number.isInteger(value)||value<0||value>3)throw RangeError('Invalid audio filter stages')
    this.#db=value
    this.#changed()
  }
  set_cutoff(value:number){this.cutoff_hz=value}
  get_cutoff(){return this.cutoff_hz}
  set_resonance(value:number){this.resonance=value}
  get_resonance(){return this.resonance}
  set_gain(value:number){this.gain=value}
  get_gain(){return this.gain}
  set_db(value:number){this.db=value}
  get_db(){return this.db}
  override duplicate():AudioEffectFilter{
    const Kind=this.constructor as typeof AudioEffectFilter
    return new Kind({cutoff_hz:this.#cutoff,resonance:this.#resonance,gain:this.#gain,db:this.#db})
  }
}
export class AudioEffectLowPassFilter extends AudioEffectFilter {}
export class AudioEffectHighPassFilter extends AudioEffectFilter {
  protected override get mode():FilterKind{return 'highpass'}
}
export class AudioEffectBandPassFilter extends AudioEffectFilter {
  protected override get mode():FilterKind{return 'bandpass'}
}
export class AudioEffectNotchFilter extends AudioEffectFilter {
  protected override get mode():FilterKind{return 'notch'}
}
export class AudioEffectLowShelfFilter extends AudioEffectFilter {
  protected override get mode():FilterKind{return 'lowshelf'}
}
export class AudioEffectHighShelfFilter extends AudioEffectFilter {
  protected override get mode():FilterKind{return 'highshelf'}
}

const constructors:Record<string,new(data?:Settings,path?:string)=>AudioEffect>={
  AudioEffectAmplify,AudioEffectPanner,AudioEffectFilter,AudioEffectLowPassFilter,AudioEffectHighPassFilter,
  AudioEffectBandPassFilter,AudioEffectNotchFilter,AudioEffectLowShelfFilter,AudioEffectHighShelfFilter,
  ...(typeof GDMINI_AUDIO_SPECTRUM==='undefined'||GDMINI_AUDIO_SPECTRUM?{AudioEffectSpectrumAnalyzer}:{}),
  ...(typeof GDMINI_AUDIO_REVERB==='undefined'||GDMINI_AUDIO_REVERB?{AudioEffectReverb}:{}),
  ...(typeof GDMINI_AUDIO_CAPTURE==='undefined'||GDMINI_AUDIO_CAPTURE?{AudioEffectCapture}:{})
}
type Level={kind:'level';gain:number}
export class AudioEffectRack {
  #resources=new Map<string,AudioEffect>()
  #watched=new Set<AudioEffect>()
  #chains:(readonly AudioStage[]|undefined)[]=[]
  #ordered=false
  #levels?:WeakMap<object,Level>
  #sends?:WeakMap<readonly AudioStage[],AudioStage>
  constructor(private readonly refresh:()=>void){}
  resource(spec:EffectSpec){
    const existing=spec.path&&this.#resources.get(spec.path)
    if(existing)return existing
    const Kind=constructors[spec.kind]
    if(!Object.prototype.hasOwnProperty.call(constructors,spec.kind))throw Error('Unsupported audio effect '+spec.kind)
    const effect=new Kind(spec.properties,spec.path)
    if(spec.path)this.#resources.set(spec.path,effect)
    return effect
  }
  watch(buses:readonly {effects:EffectSlot[]}[],rate:number){
    const next=new Set<AudioEffect>()
    this.#chains.length=buses.length
    this.#ordered=false
    for(const bus of buses)for(const slot of bus.effects){
      const {effect}=slot
      if(typeof GDMINI_AUDIO_EFFECT_INSTANCES==='undefined'||GDMINI_AUDIO_EFFECT_INSTANCES)
        slot.instance??=effect._instantiate?.(rate)??new AudioEffectInstance(undefined,
          (Object.keys(constructors).find(name=>effect.constructor===constructors[name])??'AudioEffect')+'Instance')
      if((typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)&&
         (slot.instance?._stage||effect._stage?.kind==='reverb'))this.#ordered=true
      if(!this.#watched.has(effect))effect._listeners.add(this.refresh)
      next.add(effect)
    }
    for(const effect of this.#watched)if(!next.has(effect))effect._listeners.delete(this.refresh)
    this.#watched=next
  }
  route(index:number){return this.#chains[index]}
  routes(){return this.#ordered?this.#chains as (readonly AudioStage[])[]:undefined}
  #level(owner:object,gain:number){
    const levels=this.#levels??=new WeakMap()
    let stage=levels.get(owner)
    if(!stage)levels.set(owner,stage={kind:'level',gain})
    stage.gain=gain
    return stage
  }
  // Only linear, unobserved routes can fold amplification into the voice.
  // A capture or an analyzer sees the level at its exact slot. Share each
  // parent bus so that its inputs sum before its processors run.
  apply(index:number,parent:number,slots:readonly EffectSlot[],bypass:boolean,volume:number){
    let gain=1
    const next:AudioStage[]=[]
    if(!bypass)for(const {effect,enabled,instance} of slots)if(enabled){
      if((typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)&&this.#ordered&&effect instanceof AudioEffectAmplify)
        next.push(this.#level(effect,effect.volume_linear))
      else if(effect instanceof AudioEffectAmplify)gain*=effect.volume_linear
      else if((typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)&&instance?._stage)
        next.push(instance._stage)
      else if(effect._stage)next.push(effect._stage)
    }
    if((typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)&&this.#ordered){
      next.push(this.#level(slots,volume))
      if(index){
        const target=this.#chains[parent]!,sends=this.#sends??=new WeakMap()
        let stage=sends.get(target)
        if(!stage)sends.set(target,stage={kind:'send',target})
        next.push(stage)
      }
    }else if(index&&this.#chains[parent])next.push(...this.#chains[parent]!)
    const prior=this.#chains[index]
    if(!next.length)this.#chains[index]=undefined
    else if(prior?.length!==next.length||next.some((stage,i)=>stage!==prior[i]))this.#chains[index]=next
    return gain
  }
}
