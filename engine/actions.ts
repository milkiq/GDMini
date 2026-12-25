import {InputState,type KeyModifiers} from './ports.js'
export type {KeyModifiers} from './ports.js'
type PadBinding={kind:'pad',button:number,device:number}|{kind:'axis',axis:number,direction:-1|1,device:number}
type DigitalBinding=({kind:'key',logical?:number,physical?:number}|{kind:'mouse',button:number})&
  {modifiers?:KeyModifiers,device?:number}
export type Binding=DigitalBinding|PadBinding
export type ActionConfig=Readonly<Record<string,{deadzone?:number,events:readonly Binding[]}>>
type Entry={name:string,binding:DigitalBinding}
const f=Math.fround

export class InputMap {
  #names=new Set<string>()
  #keys:Entry[]=[]
  #buttons:Entry[]=[]
  #pads:{name:string,binding:PadBinding,deadzone:number}[]=[]
  get hasJoypads(){return this.#pads.length>0}
  constructor(config:ActionConfig={}){
    for(const [name,spec] of Object.entries(config)){
      if(!name)throw Error('Empty action')
      this.#names.add(name)
      const deadzone=f(spec.deadzone??.5)
      if(!Number.isFinite(deadzone)||deadzone<0||deadzone>1)throw RangeError('Invalid action deadzone')
      for(const event of spec.events){
        if(event.kind==='axis'||event.kind==='pad'){
          const code=event.kind==='pad'?event.button:event.axis
          if(!Number.isInteger(event.device)||event.device< -1||!Number.isInteger(code)||code<0||
            (event.kind==='axis'&&Math.abs(event.direction)!==1))throw RangeError('Invalid joypad binding')
          this.#pads.push({name,binding:{...event},deadzone})
          continue
        }
        if(event.kind==='key'&&!event.logical&&!event.physical)throw Error('Missing key code')
        if(event.kind!=='key'&&event.kind!=='mouse')throw Error('Unsupported input binding')
        const binding={...event,modifiers:{...event.modifiers}}
        const target=event.kind==='key'?this.#keys:this.#buttons
        target.push({name,binding})
      }
    }
  }
  joy(device:number,kind:'pad'|'axis',code:number,amount:number){
    const values=new Map<string,number>()
    if(!Number.isInteger(device)||device<0||!Number.isFinite(amount))throw RangeError('Invalid joypad input')
    const v=f(Math.min(1,Math.max(-1,amount))),magnitude=Math.abs(v)
    for(const {name,binding:b,deadzone} of this.#pads){
      if(b.kind!==kind||(b.device!==-1&&device!==b.device))continue
      if(b.kind==='pad'){
        if(v&&code===b.button)values.set(name,1)
      }else if(code===b.axis&&v*b.direction>=0&&magnitude>=deadzone){
        const strength=deadzone===1?1:f(f(magnitude-deadzone)/f(1-deadzone))
        values.set(name,Math.max(values.get(name)??0,strength))
      }
    }
    return values
  }
  has_action(name:string){return this.#names.has(name)}
  matches(physical:number,logical:number,button:number,mods:KeyModifiers,exact=false,pressed=true,emulated=false){
    const names=new Set<string>()
    // InputMap::action_add_event maps old device 0 to keyboard 16 or mouse 32.
    // Emulated input is device -1. Only ALL_DEVICES bindings can match it.
    const standard=button?32:16,device=emulated?-1:standard
    for(const {name,binding:b} of button?this.#buttons:this.#keys){
      if(b.device!==-1&&(b.device||standard)!==device)continue
      if(b.kind==='mouse'?b.button!==button:b.logical?b.logical!==logical:b.physical!==physical)continue
      const m=b.modifiers??{}
      if(pressed&&((m.shift&&!mods.shift)||(m.alt&&!mods.alt)||(m.ctrl&&!mods.ctrl)||(m.meta&&!mods.meta)))continue
      if(exact&&(!!m.shift!==!!mods.shift||!!m.alt!==!!mods.alt||!!m.ctrl!==!!mods.ctrl||!!m.meta!==!!mods.meta))continue
      names.add(name)
    }
    return names
  }
}

declare const GDMINI_TOUCH_CONTROLS:boolean
type Stamp={physical:number,idle:number}
type Action={sources:Map<string,number>,press?:Stamp,release?:Stamp}

export class ActionState extends InputState {
  #states=new Map<string,Action>()
  #held=new Map<string,Set<string>>()
  #keys=new Map<number,number>()
  #ticks=0
  #draws=0
  #physical=false
  constructor(readonly map=new InputMap()){super()}
  beginStep(physics:boolean){this.#physical=physics;if(physics)this.#ticks++}
  endStep(physics:boolean){if(!physics)this.#draws++;this.#physical=false}
  #stamp(){return {physical:this.#ticks+1,idle:this.#draws}}
  #current(stamp?:Stamp){
    return this.#physical?stamp?.physical===this.#ticks:stamp?.idle===this.#draws
  }
  #action(name:string){
    if(!this.map.has_action(name))throw Error('Unknown action '+name)
    let a=this.#states.get(name)
    if(!a){a={sources:new Map()};this.#states.set(name,a)}
    return a
  }
  #bind(source:string,down:boolean,names:Set<string>){
    if(down){
      if(this.#held.has(source))return
      this.#held.set(source,names)
      for(const name of names){
        const a=this.#action(name)
        if(!a.sources.size)a.press=this.#stamp()
        a.sources.set(source,1)
      }
    }else{
      for(const name of this.#held.get(source)??[]){
        const a=this.#action(name)
        if(a.sources.delete(source)&&!a.sources.size)a.release=this.#stamp()
      }
      this.#held.delete(source)
    }
  }
  #joy(source:string,values:Map<string,number>){
    for(const name of this.#held.get(source)??[]){
      if(values.has(name))continue
      const a=this.#action(name)
      if(a.sources.delete(source)&&!a.sources.size)a.release=this.#stamp()
    }
    if(values.size)this.#held.set(source,new Set(values.keys()));else this.#held.delete(source)
    for(const [name,strength] of values){
      const a=this.#action(name)
      if(!a.sources.size)a.press=this.#stamp()
      a.sources.set(source,strength)
    }
  }
  zone(id:number,action:string|null){
    if(!Number.isInteger(id))throw RangeError('Touch identifier')
    const source='t'+id
    if(action!==null&&!this.map.has_action(action))throw Error('Unknown action '+action)
    if(action!==null&&this.#held.get(source)?.has(action))return
    this.#bind(source,false,new Set())
    if(action!==null)this.#bind(source,true,new Set([action]))
  }
  joyMotion(device:number,axis:number,value:number){
    this.#joy('j'+device+'a'+axis,this.map.joy(device,'axis',axis,value))
  }
  joyButton(device:number,button:number,down:boolean){
    this.#joy('j'+device+'b'+button,this.map.joy(device,'pad',button,Number(down)))
  }
  joyDisconnect(device:number){
    for(const source of this.#held.keys())if(source.startsWith('j'+device+'a')||source.startsWith('j'+device+'b'))
      this.#joy(source,new Map())
  }
  key(physical:number,logical:number,down:boolean,modifiers:KeyModifiers={},virtual=false){
    // Touch controls synthesize matching physical/logical codes. Keep their
    // source independent so a pad release cannot erase a real held key.
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&virtual){
      this.#bind('vk'+physical,down,this.map.matches(physical,logical,0,modifiers))
      return
    }
    const code=physical||-logical
    if(down)this.#keys.set(code,logical);else this.#keys.delete(code)
    this.#bind('k'+(physical||logical),down,this.map.matches(physical,logical,0,modifiers))
  }
  is_physical_key_pressed(code:number){
    return code>0&&(this.#keys.has(code)||
      (typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&this.#held.has('vk'+code))
  }
  is_key_pressed(code:number){
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&code>0&&this.#held.has('vk'+code))return true
    for(const key of this.#keys.values())if(key===code&&code>0)return true
    return false
  }
  is_mouse_button_pressed(button:number){
    return this.#held.has('m'+button)||
      (typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&this.#held.has('vm'+button)
  }
  button(button:number,down:boolean,modifiers:KeyModifiers={},emulated=false,virtual=false){
    const source=(typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&virtual?'vm':'m'
    this.#bind(source+button,down,this.map.matches(0,0,button,modifiers,false,down,emulated))
  }
  set(name:string,down:boolean){if(down)this.action_press(name);else this.action_release(name)}
  action_press(name:string,strength=1){
    if(!Number.isFinite(strength))throw Error('Invalid action strength')
    const a=this.#action(name)
    if(!a.sources.size)a.press=this.#stamp()
    a.sources.set('api',Math.fround(Math.max(0,Math.min(1,strength))))
  }
  action_release(name:string){
    const a=this.#action(name)
    a.sources.clear()
    a.release=this.#stamp()
  }
  is_action_pressed(name:string){return this.#action(name).sources.size!==0}
  is_action_just_pressed(name:string){return this.#current(this.#action(name).press)}
  is_action_just_released(name:string){return this.#current(this.#action(name).release)}
  get_action_strength(name:string){
    let strength=0
    for(const v of this.#action(name).sources.values())strength=Math.max(v,strength)
    return strength
  }
  get_axis(negative:string,positive:string){
    return Math.fround(this.get_action_strength(positive)-this.get_action_strength(negative))
  }
  reset(){this.#states.clear();this.#held.clear();this.#keys.clear()}
}
