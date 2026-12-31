import {Vector2,type Color} from './value.js'
import {axisName,joyName,keyString,mouseName,pointText,numberText} from './input-text.js'
import {SensorInput} from './input-sensors.js'
import {GDObject,type TranslationSource,type InstanceScope} from './object.js'
import type {NetworkPort} from './network-port.js'
import type {AudioBackend,AudioBusMixer} from './audio-port.js'
import type {TweenScheduler} from './tween-port.js'
import type {Bounds,Transform2D} from './affine.js'
import type {Sampling,Viewport2D} from './viewport.js'
// Direct-space lookups belong to the selected motion provider. Canvas nodes
// expose them without importing a collision backend or its scene types.
export interface DirectSpacePort {
  intersect_ray(query:object):Map<string,unknown>
  intersect_point(query:object,max?:number):Map<string,unknown>[]
  intersect_shape(query:object,max?:number):Map<string,unknown>[]
  cast_motion(query:object):number[]
  collide_shape(query:object,max?:number):Vector2[]
  get_rest_info(query:object):Map<string,unknown>
}
export interface MotionQuery2D {
  testMotion(origin:Vector2, motion:Vector2): {travel:Vector2; collided:boolean}
  invalidateTopology?():void
  directSpace2D?(tree:unknown):DirectSpacePort|undefined
}
// All columns crossing this boundary count Unicode code points. DOM selection
// indices are UTF-16 offsets and must be converted by the browser adapter.
export type TextInputState={
  text:string; start:number; end:number; backward:boolean; maxLength:number
  secret:boolean; keyboardType:number; keepEditing:boolean; multiline?:boolean
}
export type TextInputListener={
  change(text:string,start?:number,end?:number,backward?:boolean):void
  submit():void
  dismiss():void
}
export type TextInputSession={update(state:TextInputState):void;close():void}
export type TextInputPort={
  open(state:TextInputState,listener:TextInputListener):TextInputSession|undefined
}
export interface Services {
  textureClock?:{advance(seconds:number):void}
  openURI?:(uri:string)=>void
  cursorWindow?:WindowState
  translation?:TranslationSource
  instances?:InstanceScope
  audioServer?:AudioBusMixer
  textInput?:TextInputPort
  network?:NetworkPort
  jitter?:number;maxSteps?:number
  performance?:{ticks():number;record(physics:boolean,start:number):void}
  timing?:{get_frames_per_second?():number;readonly physics_jitter_fix:number;readonly time_scale?:number;recordDelta?(delta:number):void
    attachMainLoop?(loop:unknown):void;recordDraw?():void}
  physicsInterpolation?:boolean
  gravity2d?:Vector2
  damping2d?:readonly [number,number]
  emulateMouseFromTouch?:boolean
  emulateTouchFromMouse?:boolean
  picking?:{push(viewport:Viewport2D,event:PointerEvent2D,handled:boolean):void;step(root:unknown):void}
  motion?:MotionQuery2D;input?:InputState;viewport?:Viewport2D
  audio?:AudioBackend;tweens?:TweenScheduler
}
declare const GDMINI_INPUT_SENSORS:boolean
declare const GDMINI_GESTURE_INPUT:boolean
declare const GDMINI_SCRIPT_CLASSES:boolean
const InputBase=(typeof GDMINI_INPUT_SENSORS==='undefined'||GDMINI_INPUT_SENSORS?SensorInput:GDObject) as typeof SensorInput
export class InputState extends InputBase {
  #down=new Set<string>()
  declare pointing?:Pick<Services,'emulateMouseFromTouch'|'emulateTouchFromMouse'|'viewport'>
  actionEvent?(event:InputEventAction):void
  motion?(event:InputEventMouseMotion):void
  vibration?:(ms:number)=>void
  inject?:(event:GameInputEvent)=>void
  parse_input_event(event:GameInputEvent){
    // Godot 4.8 dispatches a parsed gesture once in its gesture branch and
    // again at the common tail. Both deliveries localize the window event.
    if((typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)&&event instanceof InputEventGesture)
      this.inject?.(this.pointing?.viewport?.localInput(event)??event)
    this.inject?.(this.pointing?.viewport?.localInput(event)??event)
  }
  vibrate_handheld(duration=500,amplitude=-1){
    if(duration>0&&Number.isFinite(duration)&&amplitude!==0)this.vibration?.(Math.floor(duration))
  }
  beginStep(_physics:boolean):void{}
  endStep(_physics:boolean):void{}
  set(action:string,held:boolean){if(held)this.#down.add(action);else this.#down.delete(action)}
  is_action_pressed(action:string){return this.#down.has(action)}
  get_axis(negative:string,positive:string){return Number(this.#down.has(positive))-Number(this.#down.has(negative))}
  reset(){this.#down.clear()}
}
export type Affine=readonly [number,number,number,number,number,number]
/** Pixel rectangle in the underlying image. Logical size may differ from that rectangle. */
export type RuntimePixels={id:string;width:number;height:number;data:Uint8Array;transient?:boolean}
export type PixelReader=(asset:string)=>{width:number;height:number;data:Uint8Array|Uint8ClampedArray}|undefined
export type CanvasMaps={normal_texture:Texture|null;specular_texture:Texture|null;specular_color:Color;
  specular_shininess:number;texture_filter:number;texture_repeat:number}
export type Texture={asset:string;width:number;height:number;source?:readonly [number,number,number,number];filterClip?:boolean;repeat?:number;
  dynamicSource?:boolean;regionSize?:readonly [number,number];
  wrapSize?:readonly [number,number];
  texture_repeat?:number;canvasMaps?:CanvasMaps;runtimePixels?():RuntimePixels|undefined;opaqueAt?(x:number,y:number):boolean}
// The active backend owns the glyph pixels, either a canvas or a GPU texture.
// Widths use the same entry limit but have no pixel cost.
export class GlyphCache<T> {
  private readonly entries=new Map<string,{value:T;pixels:number}>()
  private pixels=0
  constructor(private readonly release?:(key:string,value:T)=>void){}
  get size(){return this.entries.size}
  get(key:string){
    const entry=this.entries.get(key)
    if(!entry)return
    this.entries.delete(key)
    this.entries.set(key,entry)
    return entry.value
  }
  set(key:string,value:T,pixels=0){
    this.delete(key)
    this.entries.set(key,{value,pixels})
    this.pixels+=pixels
    // An oversized glyph may stay alive only through its current draw.
    this.trim(1)
  }
  trim(keep=0){
    while(this.entries.size>keep&&(this.entries.size>512||this.pixels>2**20))
      this.delete(this.entries.keys().next().value)
  }
  delete(key:string){
    const entry=this.entries.get(key)
    if(!entry)return false
    this.entries.delete(key)
    this.pixels-=entry.pixels
    this.release?.(key,entry.value)
    return true
  }
  clear(release=true){
    if(release&&this.release)for(const [key,entry] of this.entries)this.release(key,entry.value)
    this.entries.clear()
    this.pixels=0
  }
}
export type SurfacePass={asset:string;width:number;height:number;logicalSize?:Vector2;mipmaps?:boolean;transparent:boolean;samples:number;items:readonly DrawCommand[];always:boolean}
export type FrameCommands=DrawCommand[] & {passes?:readonly SurfacePass[]}
// Indexed triangles with per-vertex attributes. Every buffer is in local
// coordinates and may be shared by several frames of the same CanvasItem.
export type TriangleMesh={indices:number[];uv?:Vector2[];colors?:Color[];texture?:Texture}
export type UniformSpec={name:string;type:'bool'|'int'|'float'|'vec2'|'vec4'|'color'|'sampler2D'
  filter?:'nearest'|'linear'|'linear_mipmap'|'nearest_mipmap';repeat?:boolean|'mirror';screen?:boolean}
export type CanvasVarying={interp?:string;type:string;name:string}
export type CanvasProgram={vertex:string;fragment:string;common:string;additive:boolean;multiply?:boolean;lightMode?:number;uniforms:readonly UniformSpec[];varyings?:readonly CanvasVarying[]}
export type UniformValue=number|boolean|Vector2|Color|{x:number;y:number;z:number;w:number}|Texture|null
export type CanvasEffect={groupScreen?:boolean;groupMipmaps?:boolean;path:string;program:CanvasProgram;values:ReadonlyMap<string,UniformValue>;time:number}
export type DrawCommand={transform:Affine;clip?:Bounds;snap?:boolean;z?:number;additive?:true;effect?:CanvasEffect;effectCanvas?:number;repeat?:number;
  mask?:{mode:1|2;items:readonly DrawCommand[]}} & (
  | {kind:'polygon';points:Vector2[];color:Color;uv?:Vector2[];mesh?:TriangleMesh;sampling?:Sampling}
  | {kind:'rect';size:Vector2;color:Color}
  | {kind:'image';texture:Texture;tint?:Color;offset:Vector2;size?:Vector2;sampling?:Sampling;flipH?:boolean;flipV?:boolean}
)
export type ScriptDiagnostic={code:'NULL_RECEIVER'|'NODE_NOT_FOUND'|'NODE_MOVE_CHILD';script:string;method:string;
  line:number;member:string;detail:string}
export type SaveStorage={getItem(key:string):string|null;setItem(key:string,value:string):void;
  removeItem?(key:string):void;keys?():readonly string[];isPending?(key:string):boolean}
export type WindowEvent='focus_entered'|'focus_exited'|'mouse_entered'|'mouse_exited'|'dpi_changed'|
  'size_changed'|'paused'|'resumed'|'orientation_changed'
export type WindowState={
  focused:boolean;visible:boolean;fullscreen?:boolean;scale?:number
  screenWidth?:number;screenHeight?:number;orientation?:number
  dark?:boolean;reducedMotion?:boolean;highContrast?:boolean
  mouse?:boolean;virtualKeyboard?:boolean
  cursor?:number;mouseMode?:number;setCursor?:(shape:number)=>void;setMouseMode?:(mode:number)=>void
}
export type DisplaySize={width:number;height:number;renderWidth?:number;renderHeight?:number;locale?:string;
  openURI?:(uri:string)=>void;
  readPixels?:PixelReader;
  textInput?:TextInputPort;
  network?:NetworkPort;now?:()=>number;
  touchscreen?:boolean;platformFeatures?:readonly string[];storage?:SaveStorage;
  windowState?:WindowState;
  safeArea?:{left:number;top:number;width:number;height:number};dpi?:number;vibrate?:(ms:number)=>void;
  onScriptError?:(issue:ScriptDiagnostic)=>void}
export interface PreviewHost {
  audio?: AudioBackend
  mapping?():DisplaySize
  loadImage(key:string,source?:string):Promise<void>
  releaseImage?(key:string):void
  onMemoryWarning?(listener:()=>void):void
  onWindowEvent?(listener:(event:WindowEvent)=>void):void
  present(commands:readonly DrawCommand[]):void
  dispose?():void
  start(frame:(elapsedSeconds:number)=>void|boolean, input:InputState,
        dispatch:(event:PointerEvent2D|InputEventKey,virtual?:boolean)=>void,scene?:()=>unknown):void
}

export type KeyModifiers=Partial<Record<'ctrl'|'shift'|'alt'|'meta',boolean>>
export interface DigitalMap {
  action_get_events?(name:string):InputEvent[]
  event_is_action?(event:InputEvent,name:string,exact?:boolean):boolean
  eventStrength?(event:InputEvent,name:string,exact:boolean):number|undefined
  readonly preferMeta?:boolean
  matches(physical:number,logical:number,button:number,mods:KeyModifiers,exact?:boolean,pressed?:boolean,emulated?:boolean):Set<string>
}
declare const GDMINI_EVENT_ACTIONS:boolean
declare const GDMINI_INPUT_TEXT:boolean
abstract class BasicEvent extends GDObject {
  abstract readonly pressed:boolean
  abstract readonly canceled:boolean
  is_pressed(){return this.pressed&&!this.canceled}
  is_released(){return !this.pressed&&!this.canceled}
  is_canceled(){return this.canceled}
  is_action_type(){return false}
  as_text():string{return ''}
  is_match(_other:InputEvent,_exact=true):boolean{return false}
  accumulate(_other:InputEvent):boolean{return false}
  xformed_by(_transform:Transform2D,_offset=new Vector2()):InputEvent{return this as unknown as InputEvent}
}
// Resolve the specific event against its own project's InputMap. A held
// action in InputState cannot make an unrelated event match.
abstract class ActionEvent extends BasicEvent {
  actionMap?:DigitalMap
  is_echo(){return false}
  is_action(name:string,exact_match=false):boolean{
    if(!this.actionMap)return false
    if(this.actionMap.event_is_action)return this.actionMap.event_is_action(this as unknown as InputEvent,name,exact_match)
    if(this instanceof InputEventKey)
      return this.actionMap.matches(this.physical_keycode,this.keycode,0,this.modifiers,exact_match,this.is_pressed()).has(name)
    if(this instanceof InputEventMouseButton)
      return this.actionMap.matches(0,0,this.button_index,this.modifiers,exact_match,this.is_pressed(),this.emulated).has(name)
    return false
  }
  is_action_pressed(name:string,allow_echo=false,exact_match=false){
    if(!allow_echo&&this.is_echo())return false
    if(this.actionMap?.eventStrength)
      return (this.actionMap.eventStrength(this as unknown as InputEvent,name,exact_match)??-1)>=0
    return this.is_pressed()&&this.is_action(name,exact_match)
  }
  is_action_released(name:string,exact_match=false){
    if(this.actionMap?.eventStrength)
      return this.actionMap.eventStrength(this as unknown as InputEvent,name,exact_match)===-1
    return !this.is_pressed()&&this.is_action(name,exact_match)
  }
  get_action_strength(name:string,exact_match=false){
    if(this.actionMap?.eventStrength)
      return Math.max(0,this.actionMap.eventStrength(this as unknown as InputEvent,name,exact_match)??0)
    return Number(this.is_pressed()&&this.is_action(name,exact_match))
  }
}
const EventBase=(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS?ActionEvent:BasicEvent) as typeof ActionEvent
export abstract class InputEvent extends EventBase {
  #device=0
  get device():number{return this.#device}
  set device(value:number){this.#device=value}
  set_device(v:number){this.device=v}
  get_device(){return this.device}
}
export abstract class InputEventFromWindow extends InputEvent {
  window_id=0
  set_window_id(id:number){this.window_id=id}
  get_window_id(){return this.window_id}
  protected copyWindow<T extends InputEventFromWindow>(copy:T):T{
    copy.device=this.device
    copy.window_id=this.window_id
    if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)copy.actionMap=this.actionMap
    return copy
  }
}
export abstract class InputEventWithModifiers extends InputEventFromWindow {
  constructor(readonly modifiers:KeyModifiers={}){super()}
  #auto=false
  get command_or_control_autoremap(){return this.#auto}
  set command_or_control_autoremap(value:boolean){
    if(value===this.#auto)return
    this.#auto=value
    this.modifiers.ctrl=value&&!this.actionMap?.preferMeta
    this.modifiers.meta=value&&!!this.actionMap?.preferMeta
  }
  set_command_or_control_autoremap(v:boolean){this.command_or_control_autoremap=v}
  is_command_or_control_autoremap(){return this.#auto}
  get alt_pressed(){return !!this.modifiers.alt}
  set alt_pressed(v:boolean){this.modifiers.alt=v}
  get shift_pressed(){return !!this.modifiers.shift}
  set shift_pressed(v:boolean){this.modifiers.shift=v}
  get ctrl_pressed(){return !!this.modifiers.ctrl}
  set ctrl_pressed(v:boolean){if(!this.#auto)this.modifiers.ctrl=v}
  get meta_pressed(){return !!this.modifiers.meta}
  set meta_pressed(v:boolean){if(!this.#auto)this.modifiers.meta=v}
  set_alt_pressed(v:boolean){this.alt_pressed=v}
  is_alt_pressed(){return this.alt_pressed}
  set_ctrl_pressed(v:boolean){this.ctrl_pressed=v}
  is_ctrl_pressed(){return this.ctrl_pressed}
  set_meta_pressed(v:boolean){this.meta_pressed=v}
  is_meta_pressed(){return this.meta_pressed}
  set_shift_pressed(v:boolean){this.shift_pressed=v}
  is_shift_pressed(){return this.shift_pressed}
  is_command_or_control_pressed(){return this.actionMap?.preferMeta?this.meta_pressed:this.ctrl_pressed}
  get_modifiers_mask(){
    return (this.shift_pressed?1<<25:0)|(this.alt_pressed?1<<26:0)|
      (this.meta_pressed?1<<27:0)|(this.ctrl_pressed?1<<28:0)
  }
  protected withModifiers(name:string){
    if(typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT){
      const mods=keyString(this.get_modifiers_mask())
      return mods?mods+'+'+name:name
    }
    return ''
  }
}
export class InputEventKey extends InputEventWithModifiers {
  readonly canceled=false
  constructor(public physical_keycode=0,public keycode=0,public pressed=false,
              modifiers:KeyModifiers={},public echo=false,public unicode=0,readonly nativeEditing=false,
              public key_label=0,public location=0){super(modifiers);this.device=16}
  is_action_type(){return true}
  is_match(other:InputEvent,exact=true){
    if(!(other instanceof InputEventKey)||exact&&this.get_modifiers_mask()!==other.get_modifiers_mask())return false
    if(this.keycode)return this.keycode===other.keycode
    if(this.physical_keycode)return this.physical_keycode===other.physical_keycode&&(!this.location||this.location===other.location)
    return !!this.key_label&&this.key_label===other.key_label
  }
  get_key_label(){return this.key_label}
  set_key_label(v:number){this.key_label=v}
  get_key_label_with_modifiers(){return this.key_label|this.get_modifiers_mask()}
  get_location(){return this.location}
  set_location(v:number){this.location=v}
  as_text_location(){return this.location===1?'left':this.location===2?'right':''}
  #name(code:number){
    return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?
      this.withModifiers(code?keyString(code):'(unset)'):''
  }
  as_text_keycode(){return this.#name(this.keycode)}
  as_text_physical_keycode(){return this.#name(this.physical_keycode)}
  as_text_key_label(){return this.#name(this.key_label)}
  override as_text(){
    if(this.keycode)return this.as_text_keycode()
    if(this.physical_keycode)return this.as_text_physical_keycode()+(this.physical_keycode&1<<22?'':' - Physical')
    return this.key_label?this.as_text_key_label()+' - Unicode':this.as_text_keycode()
  }
  get_unicode(){return this.unicode}
  get_keycode(){return this.keycode}
  get_physical_keycode(){return this.physical_keycode}
  set_unicode(v:number){this.unicode=v}
  set_keycode(v:number){this.keycode=v}
  set_physical_keycode(v:number){this.physical_keycode=v}
  set_pressed(v:boolean){this.pressed=v}
  set_echo(v:boolean){this.echo=v}
  get_keycode_with_modifiers(){return this.keycode|this.get_modifiers_mask()}
  get_physical_keycode_with_modifiers(){return this.physical_keycode|this.get_modifiers_mask()}
  is_echo(){return this.echo}
}
export class InputEventMIDI extends InputEvent {
  readonly pressed=false
  readonly canceled=false
  channel=0
  message=0
  pitch=0
  velocity=0
  instrument=0
  pressure=0
  controller_number=0
  controller_value=0
  override get_class(){return 'InputEventMIDI'}
  override as_text(){return 'MIDI Input on Channel='+this.channel+' Message='+this.message}
  set_channel(v:number){this.channel=v}
  get_channel(){return this.channel}
  set_message(v:number){this.message=v}
  get_message(){return this.message}
  set_pitch(v:number){this.pitch=v}
  get_pitch(){return this.pitch}
  set_velocity(v:number){this.velocity=v}
  get_velocity(){return this.velocity}
  set_instrument(v:number){this.instrument=v}
  get_instrument(){return this.instrument}
  set_pressure(v:number){this.pressure=v}
  get_pressure(){return this.pressure}
  set_controller_number(v:number){this.controller_number=v}
  get_controller_number(){return this.controller_number}
  set_controller_value(v:number){this.controller_value=v}
  get_controller_value(){return this.controller_value}
}

export class InputEventJoypadButton extends InputEvent {
  readonly canceled=false
  constructor(public button_index=0,public pressed=false,public pressure=0){super()}
  is_action_type(){return true}
  override as_text(){return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?joyName(this.button_index,this.pressure):''}
  is_match(other:InputEvent){return other instanceof InputEventJoypadButton&&this.button_index===other.button_index}
  set_button_index(v:number){this.button_index=v}
  get_button_index(){return this.button_index}
  set_pressure(v:number){this.pressure=v}
  get_pressure(){return this.pressure}
  set_pressed(v:boolean){this.pressed=v}
}
export class InputEventJoypadMotion extends InputEvent {
  readonly canceled=false
  constructor(public axis=0,public axis_value=0){super()}
  is_action_type(){return true}
  override as_text(){return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?axisName(this.axis,this.axis_value):''}
  is_match(other:InputEvent,exact=true){
    return other instanceof InputEventJoypadMotion&&this.axis===other.axis&&(!exact||(this.axis_value<0)===(other.axis_value<0))
  }
  get pressed(){return Math.abs(this.axis_value)>=.5}
  get_axis(){return this.axis}
  set_axis(v:number){this.axis=v}
  set_axis_value(v:number){this.axis_value=v}
  get_axis_value(){return this.axis_value}
}
export class InputEventAction extends InputEvent {
  readonly canceled=false
  #strength=1
  constructor(public action='',public pressed=false,strength=1,public event_index=-1){
    super()
    this.strength=strength
  }
  get strength(){return this.#strength}
  set strength(v:number){this.#strength=Math.fround(Math.min(1,Math.max(0,v)))}
  is_action_type(){return true}
  override as_text():string{return this.actionMap?.action_get_events?.(this.action)?.[0]?.as_text()??''}
  is_match(other:InputEvent,exact=true){return other.is_action(this.action,exact)}
  get_action(){return this.action}
  set_action(v:string){this.action=v}
  set_pressed(v:boolean){this.pressed=v}
  set_strength(v:number){this.strength=v}
  get_strength(){return this.strength}
  set_event_index(v:number){this.event_index=v}
  get_event_index(){return this.event_index}
}
interface ShortcutResource {get_as_text():string}
export class InputEventShortcut extends InputEvent {
  readonly pressed=true
  readonly canceled=false
  shortcut:ShortcutResource|null=null
  set_shortcut(value:ShortcutResource|null){this.shortcut=value}
  get_shortcut(){return this.shortcut}
  override as_text(){return this.shortcut?'Input Event with Shortcut='+this.shortcut.get_as_text():'None'}
}

export abstract class InputEventGesture extends InputEventWithModifiers {
  readonly canceled=false
  readonly pressed=false
  constructor(public position=new Vector2(),modifiers:KeyModifiers={}){super(modifiers)}
  get_position(){return this.position}
  set_position(value:Vector2){this.position=value}
  protected copyGesture<T extends InputEventGesture>(event:T){
    this.copyWindow(event)
    if(typeof GDMINI_SCRIPT_CLASSES==='undefined'||GDMINI_SCRIPT_CLASSES)
      for(const key of this.get_meta_list())event.set_meta(key,this.get_meta(key))
    return event
  }
  abstract withPosition(position:Vector2):InputEventGesture
  xformed_by(transform:Transform2D,offset=new Vector2()){
    return this.withPosition(transform.times(this.position.plus(offset)))
  }
}
export class InputEventPanGesture extends InputEventGesture {
  constructor(position=new Vector2(),public delta=new Vector2(),modifiers:KeyModifiers={}){super(position,modifiers)}
  get_delta(){return this.delta}
  set_delta(value:Vector2){this.delta=value}
  withPosition(position:Vector2){
    return this.copyGesture(new InputEventPanGesture(position,this.delta,{...this.modifiers}))
  }
  override as_text(){
    return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?
      'Pan Gesture at ('+pointText(this.position)+') with delta ('+pointText(this.delta)+')':''
  }
}
export class InputEventMagnifyGesture extends InputEventGesture {
  private magnification:number
  constructor(position=new Vector2(),factor=1,modifiers:KeyModifiers={}){super(position,modifiers);this.magnification=Math.fround(factor)}
  get factor(){return this.magnification}
  set factor(value:number){this.magnification=Math.fround(value)}
  get_factor(){return this.factor}
  set_factor(value:number){this.factor=value}
  withPosition(position:Vector2){
    return this.copyGesture(new InputEventMagnifyGesture(position,this.factor,{...this.modifiers}))
  }
  override as_text(){
    return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?
      'Magnify Gesture at ('+pointText(this.position)+') with factor '+numberText(this.factor):''
  }
}
export type GameInputEvent=PointerEvent2D|InputEventMIDI|InputEventGesture|InputEventKey|InputEventJoypadMotion|InputEventJoypadButton|InputEventAction|InputEventShortcut
export class InputEventScreenTouch extends InputEventFromWindow {
  #pressed:boolean
  get pressed(){return this.#pressed&&!this.canceled}
  set pressed(value:boolean){this.#pressed=value}
  constructor(public position=new Vector2(),public index=0,pressed=false,public canceled=false,
              readonly emulatesMouse=false,public double_tap=false,public long_press=false){
    super()
    this.#pressed=pressed
    if(emulatesMouse)this.device=-1
  }
  withPosition(p:Vector2){
    return this.copyWindow(new InputEventScreenTouch(p,this.index,this.#pressed,this.canceled,this.emulatesMouse,
      this.double_tap,this.long_press))
  }
  override as_text(){
    if(typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT)
      return 'Screen '+(this.canceled?'canceled':this.pressed?'touched':'released')+' at ('+pointText(this.position)+') with '+this.index+' touch points'
    return ''
  }
  xformed_by(transform:Transform2D,offset=new Vector2()){return this.withPosition(transform.times(this.position.plus(offset)))}
  set_position(p:Vector2){this.position=p}
  set_index(v:number){this.index=v}
  set_pressed(v:boolean){this.pressed=v}
  set_canceled(v:boolean){this.canceled=v}
  set_double_tap(v:boolean){this.double_tap=v}
  is_double_tap(){return this.double_tap}
  set_long_press(v:boolean){this.long_press=v}
  is_long_press(){return this.long_press}
  get_position(){return this.position}
  get_index(){return this.index}
}
type PointerSpace={relative?:Vector2;velocity?:Vector2;globalPosition?:Vector2}
type Motion=InputEventScreenDrag|InputEventMouseMotion
export function copyMotion<T extends Motion>(src:Motion,dest:T,velocity=src.velocity):T{
  dest.window_id=src.window_id
  dest.screen_relative=src.screen_relative
  dest.velocity=velocity
  dest.screen_velocity=src.screen_velocity
  dest.pressure=src.pressure
  dest.tilt=src.tilt
  dest.pen_inverted=src.pen_inverted
  return dest
}
function addMotion(dest:Motion,src:Motion){
  dest.position=src.position
  dest.velocity=src.velocity
  dest.screen_velocity=src.screen_velocity
  dest.relative=dest.relative.plus(src.relative)
  dest.screen_relative=dest.screen_relative.plus(src.screen_relative)
  return true
}
export class InputEventScreenDrag extends InputEventFromWindow {
  readonly canceled=false
  readonly pressed=false
  screen_relative=new Vector2()
  velocity=new Vector2()
  screen_velocity=new Vector2()
  tilt=new Vector2()
  pressure=0
  pen_inverted=false
  constructor(public position=new Vector2(),public index=0,public relative=new Vector2(),
              readonly emulatesMouse=false){super();if(emulatesMouse)this.device=-1}
  set_position(p:Vector2){this.position=p}
  set_index(v:number){this.index=v}
  get_position(){return this.position}
  get_index(){return this.index}
  get_relative(){return this.relative}
  set_relative(p:Vector2){this.relative=p}
  get_screen_relative(){return this.screen_relative}
  set_screen_relative(p:Vector2){this.screen_relative=p}
  get_velocity(){return this.velocity}
  set_velocity(p:Vector2){this.velocity=p}
  get_screen_velocity(){return this.screen_velocity}
  set_screen_velocity(p:Vector2){this.screen_velocity=p}
  get_tilt(){return this.tilt}
  set_tilt(p:Vector2){this.tilt=p}
  get_pressure(){return this.pressure}
  set_pressure(v:number){this.pressure=v}
  get_pen_inverted(){return this.pen_inverted}
  set_pen_inverted(v:boolean){this.pen_inverted=v}
  withPosition(p:Vector2,space?:PointerSpace){
    const copy=new InputEventScreenDrag(p,this.index,space?.relative??this.relative,this.emulatesMouse)
    return copyMotion(this,this.copyWindow(copy),space?.velocity)
  }
  xformed_by(transform:Transform2D,offset=new Vector2()){
    return this.withPosition(transform.times(this.position.plus(offset)),{
      relative:transform.basis_xform(this.relative),velocity:transform.basis_xform(this.velocity)})
  }
  accumulate(other:InputEvent){
    return other instanceof InputEventScreenDrag&&other.index===this.index&&addMotion(this,other)
  }
  override as_text(){
    if(typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT)
      return 'Screen dragged with '+this.index+' touch points at position ('+pointText(this.position)+') with velocity of ('+pointText(this.velocity)+')'
    return ''
  }
}
export abstract class InputEventMouse extends InputEventWithModifiers {
  readonly index=-1
  constructor(public position=new Vector2(),public button_mask=0,readonly emulated=false,
              public global_position=position,modifiers:KeyModifiers={}){super(modifiers);this.device=emulated?-1:32}
  set_position(v:Vector2){this.position=v}
  set_global_position(v:Vector2){this.global_position=v}
  set_button_mask(v:number){this.button_mask=v}
  get_position(){return this.position}
  get_global_position(){return this.global_position}
  get_button_mask(){return this.button_mask}
}
export class InputEventMouseButton extends InputEventMouse {
  #pressed:boolean
  get pressed(){return this.#pressed&&!this.canceled}
  set pressed(value:boolean){this.#pressed=value}
  constructor(position=new Vector2(),public button_index=0,pressed=false,public canceled=false,
              emulated=false,globalPosition=position,mask=pressed&&button_index>0?1<<(button_index-1):0,
              modifiers:KeyModifiers={},public factor=1,public double_click=false){
    super(position,mask,emulated,globalPosition,modifiers)
    this.#pressed=pressed
  }
  is_action_type(){return true}
  override as_text(){
    return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?
      this.withModifiers(mouseName(this.button_index)+(this.double_click?' (Double Click)':'')):''
  }
  is_match(other:InputEvent,exact=true){
    return other instanceof InputEventMouseButton&&this.button_index===other.button_index&&
      (!exact||this.get_modifiers_mask()===other.get_modifiers_mask())
  }
  set_pressed(v:boolean){this.pressed=v}
  set_canceled(v:boolean){this.canceled=v}
  set_button_index(v:number){this.button_index=v}
  set_factor(v:number){this.factor=v}
  get_factor(){return this.factor}
  set_double_click(v:boolean){this.double_click=v}
  is_double_click(){return this.double_click}
  get_button_index(){return this.button_index}
  withPosition(p:Vector2,space?:PointerSpace){
    const copy=new InputEventMouseButton(p,this.button_index,this.#pressed,this.canceled,this.emulated,
      space?.globalPosition??this.global_position,this.button_mask,{...this.modifiers},this.factor,this.double_click)
    return this.copyWindow(copy)
  }
  xformed_by(transform:Transform2D,offset=new Vector2()){return this.withPosition(transform.times(this.position.plus(offset)))}
}
export class InputEventMouseMotion extends InputEventMouse {
  readonly canceled=false
  readonly pressed=false
  screen_relative=new Vector2()
  velocity=new Vector2()
  screen_velocity=new Vector2()
  tilt=new Vector2()
  pressure=0
  pen_inverted=false
  constructor(position=new Vector2(),public relative=new Vector2(),mask=0,emulated=false,globalPosition=position,
              modifiers:KeyModifiers={}){
    super(position,mask,emulated,globalPosition,modifiers)
  }
  get_relative(){return this.relative}
  set_relative(p:Vector2){this.relative=p}
  get_screen_relative(){return this.screen_relative}
  set_screen_relative(p:Vector2){this.screen_relative=p}
  get_velocity(){return this.velocity}
  set_velocity(p:Vector2){this.velocity=p}
  get_screen_velocity(){return this.screen_velocity}
  set_screen_velocity(p:Vector2){this.screen_velocity=p}
  get_tilt(){return this.tilt}
  set_tilt(p:Vector2){this.tilt=p}
  get_pressure(){return this.pressure}
  set_pressure(v:number){this.pressure=v}
  get_pen_inverted(){return this.pen_inverted}
  set_pen_inverted(v:boolean){this.pen_inverted=v}
  withPosition(p:Vector2,space?:PointerSpace){
    const copy=new InputEventMouseMotion(p,space?.relative??this.relative,this.button_mask,this.emulated,
      space?.globalPosition??this.global_position,{...this.modifiers})
    return copyMotion(this,this.copyWindow(copy),space?.velocity)
  }
  xformed_by(transform:Transform2D,offset=new Vector2()){
    return this.withPosition(transform.times(this.position.plus(offset)),{
      relative:transform.basis_xform(this.relative),velocity:transform.basis_xform(this.velocity)})
  }
  accumulate(other:InputEvent){
    if(!(other instanceof InputEventMouseMotion)||this.window_id!==other.window_id||
        this.button_mask!==other.button_mask||this.get_modifiers_mask()!==other.get_modifiers_mask())return false
    this.global_position=other.global_position
    return addMotion(this,other)
  }
  override as_text(){
    if(typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT)
      return 'Mouse motion at position ('+pointText(this.position)+') with velocity ('+pointText(this.velocity)+')'
    return ''
  }
}
export type PointerEvent2D=InputEventScreenTouch|InputEventScreenDrag|InputEventMouseButton|InputEventMouseMotion
