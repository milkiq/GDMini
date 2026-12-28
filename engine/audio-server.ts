import {GDObject,Signal} from './object.js'
import {Resource} from './resource.js'
import {AudioEffectRack,type AudioEffect,type EffectConfig,type EffectSlot,type EffectSpec} from './audio-effects.js'
import type {AudioBackend,AudioBusMixer,AudioMixSource} from './audio-port.js'

declare const GDMINI_AUDIO_EFFECTS:boolean
declare const GDMINI_AUDIO_BUS_DSP:boolean
declare const GDMINI_AUDIO_EFFECT_INSTANCES:boolean

export function db_to_linear(db:number){return Math.exp(db*Math.LN10/20)}
export function linear_to_db(linear:number){return Math.log(linear)*(20/Math.LN10)}

// A JSON null is silence (-Infinity dB), as opposed to an omitted gain (0 dB).
export type AudioBusConfig={
  name:string;send?:string;db?:number|null;mute?:boolean;solo?:boolean;bypass?:boolean
  effects?:readonly EffectConfig[]
}
type Bus={name:string;send:string;db:number;mute:boolean;solo:boolean;bypass:boolean;effects:EffectSlot[]}
function createBus(config:AudioBusConfig,rack?:AudioEffectRack):Bus{
  const {name,send='',db=0,mute=false,solo=false,bypass=false}=config
  const effects=(config.effects??[]).map(({effect,enabled})=>({
    enabled,effect:'kind' in effect?rack!.resource(effect):effect
  }))
  return {name,send,db:db===null?-Infinity:Math.fround(db),mute,solo,bypass,effects}
}
function copyBuses(layout:readonly AudioBusConfig[],rack?:AudioEffectRack){
  if(layout.length>255||layout[0]?.name!=='Master'||new Set(layout.map(bus=>bus.name)).size!==layout.length)
    throw RangeError('Invalid audio bus layout')
  return layout.map(config=>createBus(config,rack))
}
const snapshot=/* @__PURE__ */Symbol('audioBusLayout')
export class AudioBusLayout extends Resource {
  readonly [snapshot]:readonly Bus[]
  constructor(layout:readonly AudioBusConfig[]=[{name:'Master'}],path='',rack?:AudioEffectRack){
    super(path)
    if((typeof GDMINI_AUDIO_EFFECTS==='undefined'||GDMINI_AUDIO_EFFECTS)&&!rack&&
       layout.some(bus=>bus.effects?.some(slot=>'kind' in slot.effect)))rack=new AudioEffectRack(()=>{})
    this[snapshot]=copyBuses(layout,rack)
  }
  override duplicate(_deep=false){return new AudioBusLayout(this[snapshot])}
}

// The host exposes per-voice gain and pitch. For linear buses the product
// of gains along the route is the exact scalar contribution. Recompute
// routes on edits, never once per physics tick for every positional voice.
export class AudioServer extends GDObject implements AudioBusMixer,AudioMixSource {
  readonly bus_layout_changed=new Signal(this)
  readonly bus_renamed=new Signal<[number,string,string]>(this)
  #buses:Bus[]
  #indices=new Map<string,number>()
  #gains:number[]=[]
  #listeners=new Set<()=>void>()
  #speed=1
  readonly _rack=typeof GDMINI_AUDIO_EFFECTS==='undefined'||GDMINI_AUDIO_EFFECTS?
    new AudioEffectRack(()=>this.#refresh()):undefined
  constructor(layout:readonly AudioBusConfig[]=[{name:'Master'}],private readonly audio?:AudioBackend){
    super()
    this.#buses=copyBuses(layout,this._rack)
    this.#refresh()
  }
  get_mix_rate(){return this.audio?.sampleRate??44100}
  get_input_mix_rate(){return this.audio?.inputSampleRate??this.get_mix_rate()}
  get sampleRate(){return this.get_mix_rate()}
  get inputSampleRate(){return this.get_input_mix_rate()}
  channels(asset:string){return this.audio?.channels?.(asset)}
  get_output_latency(){return this.audio?.outputLatency?.()??0}
  get_speaker_mode(){return 0} // SPEAKER_MODE_STEREO
  generate_bus_layout(){return new AudioBusLayout(this.#buses)}
  set_bus_layout(layout:AudioBusLayout){
    if(!(layout instanceof AudioBusLayout))throw TypeError('Expected AudioBusLayout')
    this.#buses=copyBuses(layout[snapshot])
    this.#buses[0].send=''
    this.#refresh()
  }
  subscribeMix(listener:()=>void){
    this.#listeners.add(listener)
    return ()=>{this.#listeners.delete(listener)}
  }
  busGain(name:string){return this.#gains[this.#indices.get(name)??0]}
  busEffects(name:string){return this._rack?.route(this.#indices.get(name)??0)}
  _effectResource(spec:EffectSpec){return this._rack!.resource(spec)}
  #notify(){for(const listener of [...this.#listeners])listener()}
  #refresh(){
    const buses=this.#buses
    this.#indices.clear()
    // A send can only feed a bus closer to Master. Missing, self and
    // forward references all feed Master, also after a rename or move.
    const routes=buses.map(({name,send},index)=>{
      const parent=this.#indices.get(send)??0
      this.#indices.set(name,index)
      return parent
    })
    const active=new Set<number>()
    for(let i=0;i<buses.length;i++)if(buses[i].solo){
      for(let j=i;!active.has(j);j=routes[j])active.add(j)
    }
    this.#gains.length=buses.length
    this._rack?.watch(buses,this.get_mix_rate())
    for(let i=0;i<buses.length;i++){
      const bus=buses[i]
      const silent=active.size?!active.has(i):bus.mute
      const volume=silent?0:db_to_linear(bus.db)
      const effects=this._rack?.apply(i,routes[i],bus.effects,bus.bypass,volume)??1
      this.#gains[i]=volume*effects*(i?this.#gains[routes[i]]:1)
    }
    if((typeof GDMINI_AUDIO_BUS_DSP==='undefined'||GDMINI_AUDIO_BUS_DSP)&&this._rack){
      const routes=this._rack.routes()
      if(routes)this.#gains.fill(1)
      this.audio?.busRoutes?.(routes??[])
    }
    this.#notify()
  }
  #layout(){this.#refresh();this.bus_layout_changed.emit()}
  #unique(name:string){
    let attempt=name
    for(let n=2;this.#buses.some(bus=>bus.name===attempt);n++)attempt=name+' '+n
    return attempt
  }
  get bus_count(){return this.#buses.length}
  set bus_count(count:number){this.set_bus_count(count)}
  get_bus_count(){return this.bus_count}
  set_bus_count(count:number){
    if(!Number.isInteger(count)||count<1||count>255)throw RangeError('Invalid audio bus count')
    if(count<this.bus_count)this.#buses.length=count
    while(this.bus_count<count)this.#buses.push(createBus({name:this.#unique('New Bus'),send:'Master'}))
    this.#layout()
  }
  add_bus(position=-1){
    if(!Number.isInteger(position)||position< -1||this.bus_count===255)throw RangeError('Invalid audio bus insertion')
    const at=position===-1?this.bus_count:Math.max(1,Math.min(this.bus_count,position))
    this.#buses.splice(at,0,createBus({name:this.#unique('New Bus')}))
    this.#layout()
  }
  remove_bus(index:number){
    if(!this.#buses[index]||index===0)return
    this.#buses.splice(index,1)
    this.#layout()
  }
  move_bus(index:number,to:number){
    if(!this.#buses[index]||index===0||index===to)return
    if(to===-1)to=this.bus_count
    if(!Number.isInteger(to)||to<1||to>this.bus_count)return
    const [bus]=this.#buses.splice(index,1)
    this.#buses.splice(to<index?to:to-1,0,bus)
    this.#layout()
  }
  get_bus_name(index:number){return this.#buses[index]?.name??''}
  get_bus_index(name:string){return this.#indices.get(name)??-1}
  set_bus_name(index:number,name:string){
    const bus=this.#buses[index]
    if(!bus||index===0||bus.name===name)return
    const previous=bus.name
    bus.name=this.#unique(name)
    this.#refresh()
    this.bus_renamed.emit(index,previous,bus.name)
  }
  get_bus_send(index:number){return this.#buses[index]?.send??''}
  set_bus_send(index:number,send:string){
    const bus=this.#buses[index]
    if(!bus||bus.send===send)return
    bus.send=send
    this.#refresh()
  }
  get_bus_volume_db(index:number){return this.#buses[index]?.db??0}
  set_bus_volume_db(index:number,db:number){
    const bus=this.#buses[index]
    if(!bus)return
    db=Math.fround(db)
    if(!Number.isFinite(db)&&db!==-Infinity)throw RangeError('Invalid bus volume')
    if(bus.db===db)return
    bus.db=db
    this.#refresh()
  }
  get_bus_volume_linear(index:number){return Math.fround(db_to_linear(this.get_bus_volume_db(index)))}
  set_bus_volume_linear(index:number,value:number){this.set_bus_volume_db(index,linear_to_db(Math.fround(value)))}
  is_bus_mute(index:number){return this.#buses[index]?.mute??false}
  set_bus_mute(index:number,mute:boolean){
    const bus=this.#buses[index]
    if(!bus||bus.mute===mute)return
    bus.mute=mute
    this.#refresh()
  }
  is_bus_solo(index:number){return this.#buses[index]?.solo??false}
  set_bus_solo(index:number,solo:boolean){
    const bus=this.#buses[index]
    if(!bus||bus.solo===solo)return
    bus.solo=solo
    this.#refresh()
  }
  is_bus_bypassing_effects(index:number){return this.#buses[index]?.bypass??false}
  set_bus_bypass_effects(index:number,bypass:boolean){
    if(!this.#buses[index]||this.#buses[index].bypass===bypass)return
    this.#buses[index].bypass=bypass
    this.#refresh()
  }
  get_bus_effect_count(index:number){return this.#buses[index]?.effects.length??0}
  get_bus_effect(index:number,slot:number){return this.#buses[index]?.effects[slot]?.effect??null}
  get_bus_effect_instance(index:number,slot:number,channel=0){
    return channel===0?this.#buses[index]?.effects[slot]?.instance??null:null
  }
  #rebuildEffects(entries:EffectSlot[]){
    if(typeof GDMINI_AUDIO_EFFECT_INSTANCES==='undefined'||GDMINI_AUDIO_EFFECT_INSTANCES)
      for(const entry of entries)entry.instance=undefined
    this.#refresh()
  }
  add_bus_effect(index:number,effect:AudioEffect,at=-1){
    const bus=this.#buses[index]
    if(!bus||!effect)return
    if(!effect._listeners)throw TypeError('Expected AudioEffect')
    const entries=bus.effects
    entries.splice(at<0?entries.length:at,0,{effect,enabled:true})
    this.#rebuildEffects(entries)
  }
  remove_bus_effect(index:number,slot:number){
    const entries=this.#buses[index]?.effects
    if(!entries?.[slot])return
    entries.splice(slot,1)
    this.#rebuildEffects(entries)
  }
  swap_bus_effects(index:number,a:number,b:number){
    const entries=this.#buses[index]?.effects
    if(!entries?.[a]||!entries[b])return
    const first=entries[a]
    entries[a]=entries[b]
    entries[b]=first
    this.#rebuildEffects(entries)
  }
  set_bus_effect_enabled(index:number,slot:number,enabled:boolean){
    const entry=this.#buses[index]?.effects[slot]
    if(!entry||entry.enabled===enabled)return
    entry.enabled=enabled
    this.#refresh()
  }
  is_bus_effect_enabled(index:number,slot:number){return this.#buses[index]?.effects[slot]?.enabled??false}
  get_bus_channels(index:number){return this.#buses[index]?1:0}
  get playback_speed_scale(){return this.#speed}
  set playback_speed_scale(value:number){
    value=Math.fround(value)
    if(!(value>0)||!Number.isFinite(value))throw RangeError('Invalid playback speed')
    if(value===this.#speed)return
    this.#speed=value
    this.#notify()
  }
  set_playback_speed_scale(value:number){this.playback_speed_scale=value}
  get_playback_speed_scale(){return this.#speed}
}
