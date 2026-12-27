import type {Vector2,Color} from './value.js'
import {GDObject} from './object.js'
import type {AudioBackend} from './audio-port.js'
import type {TweenScheduler} from './tween-port.js'
import type {Bounds} from './affine.js'
import type {Sampling,Viewport2D} from './viewport.js'
export interface MotionQuery2D {
  testMotion(origin:Vector2, motion:Vector2): {travel:Vector2; collided:boolean}
  invalidateTopology?():void
}
export interface Services {
  jitter?:number;maxSteps?:number
  timing?:{readonly physics_jitter_fix:number;readonly time_scale?:number;recordDelta?(delta:number):void}
  physicsInterpolation?:boolean
  emulateMouseFromTouch?:boolean
  emulateTouchFromMouse?:boolean
  picking?:{push(viewport:Viewport2D,event:PointerEvent2D,handled:boolean):void;step(root:unknown):void}
  motion?:MotionQuery2D;input?:InputState;viewport?:Viewport2D
  audio?:AudioBackend;tweens?:TweenScheduler
}
export class InputState {
  #down=new Set<string>()
  vibration?:(ms:number)=>void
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
export type RuntimePixels={id:string;width:number;height:number;data:Uint8Array}
export type Texture={asset:string;width:number;height:number;source?:readonly [number,number,number,number];filterClip?:boolean;repeat?:number;runtimePixels?():RuntimePixels|undefined}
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
  filter?:'nearest'|'linear'|'linear_mipmap'|'nearest_mipmap';repeat?:boolean;screen?:boolean}
export type CanvasVarying={interp?:string;type:string;name:string}
export type CanvasProgram={vertex:string;fragment:string;common:string;additive:boolean;multiply?:boolean;uniforms:readonly UniformSpec[];varyings?:readonly CanvasVarying[]}
export type UniformValue=number|boolean|Vector2|Color|{x:number;y:number;z:number;w:number}|Texture|null
export type CanvasEffect={groupScreen?:boolean;groupMipmaps?:boolean;path:string;program:CanvasProgram;values:ReadonlyMap<string,UniformValue>;time:number}
export type DrawCommand={transform:Affine;clip?:Bounds;snap?:boolean;z?:number;additive?:true;effect?:CanvasEffect;effectCanvas?:number;
  mask?:{mode:1|2;items:readonly DrawCommand[]}} & (
  | {kind:'polygon';points:Vector2[];color:Color;uv?:Vector2[];mesh?:TriangleMesh;sampling?:Sampling}
  | {kind:'rect';size:Vector2;color:Color}
  | {kind:'image';texture:Texture;tint?:Color;offset:Vector2;size?:Vector2;sampling?:Sampling;flipH?:boolean;flipV?:boolean}
)
export type ScriptDiagnostic={code:'NULL_RECEIVER'|'NODE_NOT_FOUND'|'NODE_MOVE_CHILD';script:string;method:string;
  line:number;member:string;detail:string}
export type SaveStorage={getItem(key:string):string|null;setItem(key:string,value:string):void}
export type DisplaySize={width:number;height:number;renderWidth?:number;renderHeight?:number;locale?:string;
  touchscreen?:boolean;platformFeatures?:readonly string[];storage?:SaveStorage;
  safeArea?:{left:number;top:number;width:number;height:number};dpi?:number;vibrate?:(ms:number)=>void;
  onScriptError?:(issue:ScriptDiagnostic)=>void}
export interface PreviewHost {
  audio?: AudioBackend
  mapping?():DisplaySize
  loadImage(key:string,source?:string):Promise<void>
  releaseImage?(key:string):void
  onMemoryWarning?(listener:()=>void):void
  present(commands:readonly DrawCommand[]):void
  start(frame:(elapsedSeconds:number)=>void, input:InputState,
        dispatch:(event:PointerEvent2D|InputEventKey,virtual?:boolean)=>void,scene?:()=>unknown):void
}

export type KeyModifiers=Partial<Record<'ctrl'|'shift'|'alt'|'meta',boolean>>
export interface DigitalMap {
  matches(physical:number,logical:number,button:number,mods:KeyModifiers,exact?:boolean,pressed?:boolean,emulated?:boolean):Set<string>
}
declare const GDMINI_EVENT_ACTIONS:boolean
abstract class BasicEvent extends GDObject {
  abstract readonly pressed:boolean
  abstract readonly canceled:boolean
  is_pressed(){return this.pressed&&!this.canceled}
  is_canceled(){return this.canceled}
}
// Resolve the specific event against its own project's InputMap. A held
// action in InputState cannot make an unrelated event match.
abstract class ActionEvent extends BasicEvent {
  actionMap?:DigitalMap
  is_echo(){return false}
  is_action(name:string,exact_match=false):boolean{
    if(!this.actionMap)return false
    if(this instanceof InputEventKey)
      return this.actionMap.matches(this.physical_keycode,this.keycode,0,this.modifiers,exact_match,this.is_pressed()).has(name)
    if(this instanceof InputEventMouseButton)
      return this.actionMap.matches(0,0,this.button_index,this.modifiers,exact_match,this.is_pressed(),this.emulated).has(name)
    return false
  }
  is_action_pressed(name:string,allow_echo=false,exact_match=false){
    return this.is_pressed()&&(allow_echo||!this.is_echo())&&this.is_action(name,exact_match)
  }
  is_action_released(name:string,exact_match=false){return !this.is_pressed()&&this.is_action(name,exact_match)}
}
const EventBase=(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS?ActionEvent:BasicEvent) as typeof ActionEvent
export abstract class InputEvent extends EventBase {
  get device():number{return 0}
}
export class InputEventKey extends InputEvent {
  readonly canceled=false
  constructor(readonly physical_keycode:number,readonly keycode:number,readonly pressed:boolean,
              readonly modifiers:KeyModifiers={},readonly echo=false){super()}
  get_keycode(){return this.keycode}
  get_physical_keycode(){return this.physical_keycode}
  is_echo(){return this.echo}
}
export class InputEventScreenTouch extends InputEvent {
  constructor(readonly position:Vector2,readonly index:number,readonly pressed:boolean,readonly canceled=false,
              readonly emulatesMouse=false){super()}
  withPosition(p:Vector2){return new InputEventScreenTouch(p,this.index,this.pressed,this.canceled,this.emulatesMouse)}
  get_position(){return this.position}
  get_index(){return this.index}
}
type PointerSpace={relative?:Vector2;globalPosition?:Vector2}
export class InputEventScreenDrag extends InputEvent {
  readonly canceled=false
  readonly pressed=false
  constructor(readonly position:Vector2,readonly index:number,readonly relative:Vector2,
              readonly emulatesMouse=false){super()}
  get_position(){return this.position}
  get_index(){return this.index}
  get_relative(){return this.relative}
  withPosition(p:Vector2,space?:PointerSpace){
    return new InputEventScreenDrag(p,this.index,space?.relative??this.relative,this.emulatesMouse)
  }
}
export abstract class InputEventMouse extends InputEvent {
  readonly index=-1
  constructor(readonly position:Vector2,readonly button_mask:number,readonly emulated=false,
              readonly global_position=position){super()}
  override get device():number{return this.emulated?-1:0}
  get_position(){return this.position}
  get_global_position(){return this.global_position}
  get_button_mask(){return this.button_mask}
}
export class InputEventMouseButton extends InputEventMouse {
  constructor(position:Vector2,readonly button_index:number,readonly pressed:boolean,readonly canceled=false,
              emulated=false,globalPosition=position,mask=pressed?1<<(button_index-1):0,
              readonly modifiers:KeyModifiers={}){
    super(position,mask,emulated,globalPosition)
  }
  get_button_index(){return this.button_index}
  withPosition(p:Vector2,space?:PointerSpace){
    const copy=new InputEventMouseButton(p,this.button_index,this.pressed,this.canceled,this.emulated,
      space?.globalPosition??this.global_position,this.button_mask,this.modifiers)
    if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)copy.actionMap=this.actionMap
    return copy
  }
}
export class InputEventMouseMotion extends InputEventMouse {
  readonly canceled=false
  get pressed(){return !!(this.button_mask&1)}
  constructor(position:Vector2,readonly relative:Vector2,mask=0,emulated=false,globalPosition=position){
    super(position,mask,emulated,globalPosition)
  }
  get_relative(){return this.relative}
  withPosition(p:Vector2,space?:PointerSpace){
    return new InputEventMouseMotion(p,space?.relative??this.relative,this.button_mask,this.emulated,
      space?.globalPosition??this.global_position)
  }
}
export type PointerEvent2D=InputEventScreenTouch|InputEventScreenDrag|InputEventMouseButton|InputEventMouseMotion
