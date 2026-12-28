import {InputState,InputEventKey,InputEventMouseButton,InputEventJoypadButton,InputEventJoypadMotion,InputEventAction,
        type InputEvent,type InputEventMouseMotion,type GameInputEvent,type KeyModifiers} from './ports.js'
import {Vector2} from './value.js'
import {GDObject,Signal} from './object.js'
export type {KeyModifiers} from './ports.js'
type PadBinding={kind:'pad',button:number,device:number}|{kind:'axis',axis:number,direction:-1|1,device:number}
type DigitalBinding=({kind:'key',logical?:number,physical?:number,label?:number,location?:number}|
  {kind:'mouse',button:number,double_click?:boolean})&{modifiers?:KeyModifiers,device?:number,auto?:boolean}
export type Binding=DigitalBinding|PadBinding
export type ActionConfig=Readonly<Record<string,{deadzone?:number,events:readonly Binding[]}>>
type Entry={name:string,binding:DigitalBinding}
const f=Math.fround
const standard=(b:DigitalBinding)=>b.kind==='key'?16:32
const device=(b:DigitalBinding)=>b.device||standard(b)
function binding(event:InputEvent):Binding{
  if(event instanceof InputEventKey)return {kind:'key',physical:event.physical_keycode,logical:event.keycode,
    label:event.key_label,location:event.location,auto:event.command_or_control_autoremap,
    modifiers:{...event.modifiers},device:event.device||16}
  if(event instanceof InputEventMouseButton)return {kind:'mouse',button:event.button_index,
    double_click:event.double_click,auto:event.command_or_control_autoremap,modifiers:{...event.modifiers},device:event.device||32}
  if(event instanceof InputEventJoypadButton)return {kind:'pad',button:event.button_index,device:event.device}
  if(event instanceof InputEventJoypadMotion)return {kind:'axis',axis:event.axis,direction:event.axis_value<0?-1:1,device:event.device}
  throw TypeError('Unsupported action event')
}
function eventFromBinding(b:Binding){
  const event=b.kind==='key'?new InputEventKey(b.physical,b.logical,false,{...b.modifiers},false,0,false,b.label,b.location):
    b.kind==='mouse'?new InputEventMouseButton(undefined,b.button,false,false,false,undefined,0,{...b.modifiers},1,b.double_click):
    b.kind==='pad'?new InputEventJoypadButton(b.button):new InputEventJoypadMotion(b.axis,b.direction)
  event.device=b.kind==='key'||b.kind==='mouse'?device(b):b.device
  return event
}
export function shortcutEvent(map:InputMap,binding:Binding){
  const event=map.attach(eventFromBinding(binding))
  if('auto' in binding&&binding.auto&&(event instanceof InputEventKey||event instanceof InputEventMouseButton))
    event.command_or_control_autoremap=true
  return event
}
function sameMods(a:KeyModifiers={},b:KeyModifiers={}){
  return !!a.shift===!!b.shift&&!!a.ctrl===!!b.ctrl&&!!a.alt===!!b.alt&&!!a.meta===!!b.meta
}
function sameBinding(a:Binding,b:Binding){
  if(a.kind!==b.kind)return false
  if(a.kind==='axis'&&b.kind==='axis')return (a.device===-1||a.device===b.device)&&a.axis===b.axis&&a.direction===b.direction
  if(a.kind==='pad'&&b.kind==='pad')return (a.device===-1||a.device===b.device)&&a.button===b.button
  if(a.kind==='key'&&b.kind==='key')return (device(a)===-1||device(a)===device(b))&&sameMods(a.modifiers,b.modifiers)&&
    (a.logical?a.logical===b.logical:a.physical?a.physical===b.physical&&(!a.location||a.location===b.location):a.label===b.label)
  return a.kind==='mouse'&&b.kind==='mouse'&&(device(a)===-1||device(a)===device(b))&&sameMods(a.modifiers,b.modifiers)&&a.button===b.button
}

export class InputMap extends GDObject {
  readonly project_settings_loaded=new Signal(this)
  readonly preferMeta:boolean
  readonly #config:ActionConfig
  readonly #actions=new Map<string,{events:Binding[],deadzone:number}>()
  #events=new WeakMap<Binding,InputEvent>()
  #keys:Entry[]=[]
  #buttons:Entry[]=[]
  #pads:{name:string,binding:PadBinding}[]=[]
  changed?:(name:string)=>void
  get hasJoypads(){return this.#pads.length>0}
  constructor(config:ActionConfig={},features:readonly string[]=[]){
    super()
    this.preferMeta=features.some(f=>f==='ios'||f==='web_ios'||f==='web_macos')
    this.#config=config
    this.load_from_project_settings()
  }
  load_from_project_settings(){
    for(const name of this.#actions.keys())this.changed?.(name)
    this.#actions.clear();this.#keys=[];this.#buttons=[];this.#pads=[]
    this.#events=new WeakMap()
    for(const [name,spec] of Object.entries(this.#config)){
      this.add_action(name,spec.deadzone)
      for(const event of spec.events)this.#add(name,'auto' in event&&event.auto?
        {...event,modifiers:{...event.modifiers,ctrl:!this.preferMeta,meta:this.preferMeta}}:event)
    }
    this.project_settings_loaded.emit()
  }
  #add(name:string,event:Binding){
    const action=this.#actions.get(name)
    if(!action)throw Error('Unknown action '+name)
    if(event.kind==='axis'||event.kind==='pad'){
      const code=event.kind==='pad'?event.button:event.axis
      if(!Number.isInteger(event.device)||event.device< -1||!Number.isInteger(code)||code<0||
        (event.kind==='axis'&&Math.abs(event.direction)!==1))throw RangeError('Invalid joypad binding')
      this.#pads.push({name,binding:event})
    }else{
      if(event.kind==='key'&&!event.logical&&!event.physical&&!event.label)throw Error('Missing key code')
      if(event.kind!=='key'&&event.kind!=='mouse')throw Error('Unsupported input binding')
      const target=event.kind==='key'?this.#keys:this.#buttons
      target.push({name,binding:event})
    }
    action.events.push(event)
  }
  get_actions(){return [...this.#actions.keys()]}
  // A script receives the actual InputEvent from action_get_events(). Keep
  // untouched project bindings compact, but observe edits after exposure.
  #live<T extends Binding>(b:T):T{
    const event=this.#events.get(b)
    return event?binding(event) as T:b
  }
  bindingCount(name:string){return this.#actions.get(name)?.events.length??0}
  get_action_description(name:string){
    if(!this.has_action(name))return ''
    const keys=this.action_get_events(name).filter(e=>e instanceof InputEventKey)
    return keys.length?keys.map(e=>e.as_text()).join(' or '):'Action has no bound inputs'
  }
  attach<T extends InputEvent>(event:T):T{event.actionMap=this;return event}
  add_action(name:string,deadzone=.5){
    if(!name)throw Error('Empty action')
    if(this.has_action(name))return
    if(!Number.isFinite(deadzone)||deadzone<0||deadzone>1)throw RangeError('Invalid action deadzone')
    this.#actions.set(name,{events:[],deadzone:f(deadzone)})
  }
  erase_action(name:string){this.action_erase_events(name);this.#actions.delete(name)}
  action_get_deadzone(name:string){return this.#actions.get(name)?.deadzone??0}
  action_set_deadzone(name:string,deadzone:number){
    const a=this.#actions.get(name)
    if(a&&Number.isFinite(deadzone))a.deadzone=f(Math.min(1,Math.max(0,deadzone)))
  }
  action_add_event(name:string,event:InputEvent){
    if(!this.has_action(name)||this.action_has_event(name,event))return
    const b=binding(event)
    event.device=b.device??0
    event.actionMap=this
    this.#events.set(b,event)
    this.#add(name,b)
  }
  action_has_event(name:string,event:InputEvent){
    const b=binding(event)
    return this.#actions.get(name)?.events.some(v=>sameBinding(this.#live(v),b))??false
  }
  action_erase_event(name:string,event:InputEvent){
    const b=binding(event)
    const events=this.#actions.get(name)?.events
    const index=events?.findIndex(v=>sameBinding(this.#live(v),b))??-1
    if(events&&index>=0){
      const [old]=events.splice(index,1)
      this.#keys=this.#keys.filter(v=>v.binding!==old)
      this.#buttons=this.#buttons.filter(v=>v.binding!==old)
      this.#pads=this.#pads.filter(v=>v.binding!==old)
      this.changed?.(name)
    }
  }
  action_erase_events(name:string){
    const a=this.#actions.get(name)
    if(!a)return
    this.#keys=this.#keys.filter(v=>v.name!==name)
    this.#buttons=this.#buttons.filter(v=>v.name!==name)
    this.#pads=this.#pads.filter(v=>v.name!==name)
    a.events=[]
    this.changed?.(name)
  }
  action_get_events(name:string):InputEvent[]{
    return (this.#actions.get(name)?.events??[]).map(b=>{
      let event=this.#events.get(b)
      if(!event){
        event=this.attach(eventFromBinding(b))
        if('auto' in b&&b.auto&&(event instanceof InputEventKey||event instanceof InputEventMouseButton))
          event.command_or_control_autoremap=true
        this.#events.set(b,event)
      }
      return event
    })
  }
  // Match and pressed state are independent. An axis in its dead zone is
  // a release for this action, a pressed action may have zero strength.
  // undefined = unrelated, -1 = released, [0,1] = pressed.
  eventStrength(event:InputEvent,name:string,exact=false):number|undefined{
    if(!this.event_is_action(event,name,exact))return
    if(event instanceof InputEventAction)return event.is_pressed()?event.strength:-1
    if(event instanceof InputEventJoypadMotion){
      const amount=f(Math.abs(event.axis_value)),deadzone=this.action_get_deadzone(name)
      if(amount<deadzone||amount&&!this.event_is_action(event,name,true))return -1
      return deadzone>=1?1:Math.min(1,f(f(amount-deadzone)/f(1-deadzone)))
    }
    return event.is_pressed()?1:-1
  }
  event_is_action(event:InputEvent,name:string,exact=false){
    if(event instanceof InputEventAction)return event.action===name&&this.has_action(name)
    if(event instanceof InputEventKey)
      return this.matches(event.physical_keycode,event.keycode,0,event.modifiers,exact,event.is_pressed(),false,
        event.key_label,event.location,event.device).has(name)
    if(event instanceof InputEventMouseButton)
      return this.matches(0,0,event.button_index,event.modifiers,exact,event.is_pressed(),event.emulated,0,0,event.device).has(name)
    if(event instanceof InputEventJoypadButton||event instanceof InputEventJoypadMotion){
      return this.#pads.some(p=>{
        const b=this.#live(p.binding)
        if(p.name!==name||b.device!==-1&&b.device!==event.device)return false
        return b.kind==='pad'?event instanceof InputEventJoypadButton&&b.button===event.button_index:
          event instanceof InputEventJoypadMotion&&b.axis===event.axis&&(!exact||(b.direction<0)===(event.axis_value<0))
      })
    }
    return false
  }
  joy(device:number,kind:'pad'|'axis',code:number,amount:number,raw?:Map<string,number>){
    const values=new Map<string,number>()
    if(!Number.isInteger(device)||device<0||!Number.isFinite(amount))throw RangeError('Invalid joypad input')
    const v=f(Math.min(1,Math.max(-1,amount))),magnitude=Math.abs(v)
    for(const {name,binding:original} of this.#pads){
      const b=this.#live(original)
      if(b.kind!==kind||(b.device!==-1&&device!==b.device))continue
      if(b.kind==='pad'){
        if(v&&code===b.button)values.set(name,1)
      }else if(code===b.axis&&v*b.direction>=0){
        if(magnitude)raw?.set(name,magnitude)
        const deadzone=this.action_get_deadzone(name)
        if(magnitude>=deadzone){
          const strength=deadzone===1?1:f(f(magnitude-deadzone)/f(1-deadzone))
          values.set(name,Math.max(values.get(name)??0,strength))
        }
      }
    }
    return values
  }
  has_action(name:string){return this.#actions.has(name)}
  matches(physical:number,logical:number,button:number,mods:KeyModifiers,exact=false,pressed=true,emulated=false,
          label=0,location=0,source=emulated?-1:button?32:16){
    const names=new Set<string>()
    // InputMap normalizes device 0 to keyboard 16 or mouse 32. Emulated
    // mouse input uses -1, so only ALL_DEVICES bindings can match it.
    for(const {name,binding:original} of button?this.#buttons:this.#keys){
      const b=this.#live(original)
      if(device(b)!==-1&&device(b)!==source)continue
      if(b.kind==='mouse'?b.button!==button:b.logical?b.logical!==logical:
        b.physical?b.physical!==physical||b.location&&b.location!==location:b.label!==label)continue
      const m=b.modifiers??{}
      if(pressed&&((m.shift&&!mods.shift)||(m.alt&&!mods.alt)||(m.ctrl&&!mods.ctrl)||(m.meta&&!mods.meta)))continue
      if(exact&&!sameMods(m,mods))continue
      names.add(name)
    }
    return names
  }
}

declare const GDMINI_TOUCH_CONTROLS:boolean
declare const GDMINI_BUFFERED_INPUT:boolean
const buffered=typeof GDMINI_BUFFERED_INPUT==='undefined'||GDMINI_BUFFERED_INPUT
type Stamp={physical:number,idle:number,event?:InputEvent}
type Action={sources:Map<string,number>,press?:Stamp,release?:Stamp,exactPress?:Stamp,exactRelease?:Stamp,inexact:Set<string>}

export class ActionState extends InputState {
  readonly joy_connection_changed=new Signal<[number,boolean]>(this)
  #states=new Map<string,Action>()
  #held=new Map<string,Set<string>>()
  #keys=new Map<string,{physical:number;logical:number;label:number}>()
  #raw=new Map<string,Map<string,number>>()
  #pads=new Map<number,{name:string,axes:Map<number,number>,buttons:Set<number>}>()
  #ticks=0
  #draws=0
  #physical=false
  constructor(readonly map=new InputMap()){
    super()
    map.changed=name=>{
      this.#states.delete(name)
      for(const names of this.#held.values())names.delete(name)
      for(const values of this.#raw.values())values.delete(name)
    }
  }
  #queue?:{event:GameInputEvent,local:boolean}[]
  #accumulating=true
  get use_accumulated_input(){return this.#accumulating}
  set use_accumulated_input(v:boolean){this.#accumulating=v}
  set_use_accumulated_input(v:boolean){this.use_accumulated_input=v}
  is_using_accumulated_input(){return this.use_accumulated_input}
  override parse_input_event(event:GameInputEvent){
    if(buffered&&this.#accumulating)this.#enqueue(event,false)
    else super.parse_input_event(event)
  }
  queueHostMotion(event:GameInputEvent){this.#enqueue(event,true)}
  #enqueue(event:GameInputEvent,local:boolean){
    const queue=this.#queue??=[]
    const last=queue[queue.length-1]
    if(!last||last.local!==local||!last.event.accumulate(event))queue.push({event,local})
  }
  flush_buffered_events(){
    if(!buffered)return
    // Remove each event before delivery so recursive flushes cannot deliver it twice.
    while(this.#queue?.length){
      const {event,local}=this.#queue.shift()!
      if(local)this.inject?.(event)
      else super.parse_input_event(event)
    }
  }
  beginStep(physics:boolean){
    if(buffered&&this.#queue?.length)this.flush_buffered_events()
    this.#physical=physics
    if(physics)this.#ticks++
  }
  endStep(physics:boolean){if(!physics)this.#draws++;this.#physical=false}
  #stamp(event?:InputEvent){return {physical:this.#ticks+1,idle:this.#draws,event}}
  #current(stamp?:Stamp){
    return this.#physical?stamp?.physical===this.#ticks:stamp?.idle===this.#draws
  }
  #action(name:string){
    if(!this.map.has_action(name))throw Error('Unknown action '+name)
    let a=this.#states.get(name)
    if(!a){a={sources:new Map(),inexact:new Set()};this.#states.set(name,a)}
    return a
  }
  #bind(source:string,down:boolean,names:Set<string>,exact=names,event?:InputEvent){
    if(down){
      if(this.#held.has(source))return
      this.#held.set(source,names)
      for(const name of names){
        const a=this.#action(name)
        if(!a.sources.size)a.press=this.#stamp(event)
        if(!exact.has(name))a.inexact.add(source)
        else if(a.sources.size===a.inexact.size)a.exactPress=this.#stamp(event)
        a.sources.set(source,1)
      }
    }else{
      for(const name of this.#held.get(source)??[]){
        const a=this.#action(name)
        const wasExact=!a.inexact.delete(source)
        if(a.sources.delete(source)){
          if(!a.sources.size)a.release=this.#stamp(event)
          if(wasExact&&a.sources.size===a.inexact.size)a.exactRelease=this.#stamp(event)
        }
      }
      this.#held.delete(source)
    }
  }
  #joy(source:string,values:Map<string,number>,event?:InputEvent){
    for(const name of this.#held.get(source)??[]){
      if(values.has(name))continue
      const a=this.#action(name)
      if(a.sources.delete(source)&&a.sources.size===a.inexact.size){
        if(!a.sources.size)a.release=this.#stamp(event)
        a.exactRelease=this.#stamp(event)
      }
    }
    if(values.size)this.#held.set(source,new Set(values.keys()));else this.#held.delete(source)
    for(const [name,strength] of values){
      const a=this.#action(name)
      if(!a.sources.size)a.press=this.#stamp(event)
      if(a.sources.size===a.inexact.size)a.exactPress=this.#stamp(event)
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
  joyConnect(device:number,name=''){
    let pad=this.#pads.get(device)
    if(!pad){
      pad={name,axes:new Map(),buttons:new Set()}
      this.#pads.set(device,pad)
      this.joy_connection_changed.emit(device,true)
    }
    else if(name)pad.name=name
    return pad
  }
  joyMotion(device:number,axis:number,value:number,event?:InputEvent){
    const source='j'+device+'a'+axis,raw=new Map<string,number>()
    const values=this.map.joy(device,'axis',axis,value,raw)
    this.joyConnect(device).axes.set(axis,f(Math.min(1,Math.max(-1,value))))
    if(raw.size)this.#raw.set(source,raw);else this.#raw.delete(source)
    this.#joy(source,values,event)
  }
  joyButton(device:number,button:number,down:boolean,event?:InputEvent){
    const values=this.map.joy(device,'pad',button,Number(down))
    const buttons=this.joyConnect(device).buttons
    if(down)buttons.add(button);else buttons.delete(button)
    this.#joy('j'+device+'b'+button,values,event)
  }
  joyDisconnect(device:number){
    if(!this.#pads.delete(device))return
    for(const source of this.#raw.keys())if(source.startsWith('j'+device+'a'))this.#raw.delete(source)
    for(const source of this.#held.keys())if(source.startsWith('j'+device+'a')||source.startsWith('j'+device+'b'))
      this.#joy(source,new Map())
    this.joy_connection_changed.emit(device,false)
  }
  is_joy_known(device:number){return this.#pads.has(device)}
  ignore_joypad_on_unfocused_application=false
  set_ignore_joypad_on_unfocused_application(v:boolean){this.ignore_joypad_on_unfocused_application=v}
  is_ignoring_joypad_on_unfocused_application(){return this.ignore_joypad_on_unfocused_application}
  get_connected_joypads(){return [...this.#pads.keys()].sort((a,b)=>a-b)}
  get_joy_name(device:number){return this.#pads.get(device)?.name??''}
  get_joy_axis(device:number,axis:number){return this.#pads.get(device)?.axes.get(axis)??0}
  is_joy_button_pressed(device:number,button:number){return this.#pads.get(device)?.buttons.has(button)??false}
  key(physical:number,logical:number,down:boolean,modifiers:KeyModifiers={},virtual=false,event?:InputEventKey,
      label=event?.key_label??0,location=event?.location??0){
    // Touch controls synthesize matching physical/logical codes. Keep their
    // source independent so a pad release cannot erase a real held key.
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&virtual){
      this.#bind('vk'+physical,down,this.map.matches(physical,logical,0,modifiers),undefined,event)
      return
    }
    const source='k'+(physical||-logical||-label)+':'+location
    if(down)this.#keys.set(source,{physical,logical,label});else this.#keys.delete(source)
    this.#bind(source,down,this.map.matches(physical,logical,0,modifiers,false,down,false,label,location,event?.device),
      this.map.matches(physical,logical,0,modifiers,true,down,false,label,location,event?.device),event)
  }
  is_key_label_pressed(code:number){
    for(const key of this.#keys.values())if(code>0&&code===key.label)return true
    return false
  }
  is_physical_key_pressed(code:number){
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&code>0&&this.#held.has('vk'+code))return true
    for(const key of this.#keys.values())if(code>0&&key.physical===code)return true
    return false
  }
  is_key_pressed(code:number){
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&code>0&&this.#held.has('vk'+code))return true
    for(const key of this.#keys.values())if(key.logical===code&&code>0)return true
    return false
  }
  is_mouse_button_pressed(button:number){
    return this.#held.has('m'+button)||
      (typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&this.#held.has('vm'+button)
  }
  get_mouse_button_mask(){
    let mask=0
    for(let button=1;button<=9;button++)if(this.is_mouse_button_pressed(button))mask|=1<<(button-1)
    return mask
  }
  #velocity=new Vector2()
  #screenVelocity=new Vector2()
  get #window(){return this.pointing?.viewport?.display?.windowState}
  get mouse_mode(){return this.#window?.mouseMode??0}
  set mouse_mode(mode:number){this.#window?.setMouseMode?.(mode)}
  set_mouse_mode(mode:number){this.mouse_mode=mode}
  get_mouse_mode(){return this.mouse_mode}
  set_default_cursor_shape(shape:number){this.#window?.setCursor?.(shape)}
  get_current_cursor_shape(){return this.#window?.cursor??0}
  get emulate_touch_from_mouse(){return !!this.pointing?.emulateTouchFromMouse}
  set emulate_touch_from_mouse(v:boolean){(this.pointing??={}).emulateTouchFromMouse=v}
  get emulate_mouse_from_touch(){return !!this.pointing?.emulateMouseFromTouch}
  set emulate_mouse_from_touch(v:boolean){(this.pointing??={}).emulateMouseFromTouch=v}
  set_emulate_touch_from_mouse(v:boolean){this.emulate_touch_from_mouse=v}
  set_emulate_mouse_from_touch(v:boolean){this.emulate_mouse_from_touch=v}
  is_emulating_touch_from_mouse(){return this.emulate_touch_from_mouse}
  is_emulating_mouse_from_touch(){return this.emulate_mouse_from_touch}
  motion(event:InputEventMouseMotion){
    this.#velocity=event.velocity
    this.#screenVelocity=event.screen_velocity
  }
  get_last_mouse_velocity(){return this.#velocity}
  get_last_mouse_screen_velocity(){return this.#screenVelocity}
  button(button:number,down:boolean,modifiers:KeyModifiers={},emulated=false,virtual=false,event?:InputEventMouseButton){
    const source=(typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&virtual?'vm':'m'
    this.#bind(source+button,down,this.map.matches(0,0,button,modifiers,false,down,emulated,0,0,event?.device),
      this.map.matches(0,0,button,modifiers,true,down,emulated,0,0,event?.device),event)
  }
  actionEvent(event:InputEventAction){
    if(!this.map.has_action(event.action))return
    const index=event.event_index<0?this.map.bindingCount(event.action):event.event_index
    if(index>=32)return
    const a=this.#action(event.action),source='a'+event.device+':'+index
    if(event.is_pressed()){
      if(!a.sources.size)a.press=this.#stamp(event)
      if(a.sources.size===a.inexact.size)a.exactPress=this.#stamp(event)
      a.sources.set(source,event.strength)
    }else{
      const active=a.sources.delete(source)
      if((a.sources.delete('api')||active)&&a.sources.size===a.inexact.size){
        if(!a.sources.size)a.release=this.#stamp(event)
        a.exactRelease=this.#stamp(event)
      }
    }
  }
  set(name:string,down:boolean){if(down)this.action_press(name);else this.action_release(name)}
  action_press(name:string,strength=1){
    if(!Number.isFinite(strength))throw Error('Invalid action strength')
    const a=this.#action(name)
    if(!a.sources.size)a.press=this.#stamp()
    if(a.sources.size===a.inexact.size)a.exactPress=this.#stamp()
    a.sources.set('api',Math.fround(Math.max(0,Math.min(1,strength))))
  }
  action_release(name:string){
    const a=this.#action(name)
    a.sources.clear();a.inexact.clear()
    for(const values of this.#raw.values())values.delete(name)
    a.exactRelease=a.release=this.#stamp()
  }
  is_anything_pressed(){
    if(this.#keys.size)return true
    for(const source of this.#held.keys())if(source.startsWith('m')||source.startsWith('v'))return true
    for(const pad of this.#pads.values())if(pad.buttons.size)return true
    for(const a of this.#states.values())if(a.sources.size)return true
    return false
  }
  is_action_pressed(name:string,exact=false){
    const a=this.#action(name)
    return a.sources.size>(exact?a.inexact.size:0)
  }
  is_action_just_pressed(name:string,exact=false){
    const a=this.#action(name)
    return this.#current(exact?a.exactPress:a.press)
  }
  is_action_just_released(name:string,exact=false){
    const a=this.#action(name)
    return this.#current(exact?a.exactRelease:a.release)
  }
  is_action_just_pressed_by_event(name:string,event:InputEvent,exact=false){
    const a=this.#action(name),stamp=exact?a.exactPress:a.press
    return this.#current(stamp)&&stamp?.event===event
  }
  is_action_just_released_by_event(name:string,event:InputEvent,exact=false){
    const a=this.#action(name),stamp=exact?a.exactRelease:a.release
    return this.#current(stamp)&&stamp?.event===event
  }
  get_action_strength(name:string,exact=false){
    let strength=0
    const a=this.#action(name)
    for(const [k,v] of a.sources)if(!exact||!a.inexact.has(k))strength=Math.max(v,strength)
    return strength
  }
  get_action_raw_strength(name:string,exact=false){
    let value=this.get_action_strength(name,exact)
    for(const raw of this.#raw.values())value=Math.max(value,raw.get(name)??0)
    return value
  }
  get_vector(left:string,right:string,up:string,down:string,deadzone=-1){
    const x=f(this.get_action_raw_strength(right)-this.get_action_raw_strength(left))
    const y=f(this.get_action_raw_strength(down)-this.get_action_raw_strength(up))
    const vector=new Vector2(x,y)
    if(deadzone<0)deadzone=f([left,right,up,down].reduce((s,n)=>f(s+this.map.action_get_deadzone(n)),0)/4)
    const length=vector.length()
    if(length<=deadzone)return new Vector2()
    if(length>1)return vector.normalized()
    return vector.times(f(f(f(length-f(deadzone))/f(1-deadzone))/length))
  }
  get_axis(negative:string,positive:string){
    return Math.fround(this.get_action_strength(positive)-this.get_action_strength(negative))
  }
  // Losing focus releases window-owned inputs. A connected standard pad is
  // still connected and may be allowed to keep controlling the game.
  releaseWindowInput(){
    if(buffered)this.#queue=undefined
    const ignore=this.ignore_joypad_on_unfocused_application
    this.#keys.clear()
    for(const source of this.#held.keys())if(ignore||!source.startsWith('j'))this.#held.delete(source)
    for(const a of this.#states.values()){
      const held=a.sources.size,exact=held>a.inexact.size
      for(const source of a.sources.keys())if(ignore||!source.startsWith('j')){
        a.sources.delete(source)
        a.inexact.delete(source)
      }
      if(held&&!a.sources.size)a.release=this.#stamp()
      if(exact&&a.sources.size===a.inexact.size)a.exactRelease=this.#stamp()
    }
    if(ignore){
      this.#raw.clear()
      for(const pad of this.#pads.values()){pad.axes.clear();pad.buttons.clear()}
    }
    if(this.pointing?.viewport)this.pointing.viewport.mouseButtonMask=0
    this.#velocity=this.#screenVelocity=new Vector2()
  }
  reset(){
    if(buffered)this.#queue=undefined
    this.#states.clear();this.#held.clear();this.#keys.clear();this.#raw.clear();this.#pads.clear()
    this.#velocity=this.#screenVelocity=new Vector2()
  }
}
