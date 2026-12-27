// The tree requires only this contract. A closed package without tweens
// never imports an interpolation function, sequence or property channel.
import type {GDObject,Signal} from './object.js'
import type {Color,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Rect2,Rect2i} from './value.js'
import type {Transform2D} from './affine.js'
import type {AABB,Basis,Plane,Transform3D} from './space-math.js'

export type TweenArray=Array<number|Vector2|Vector3|Vector4|Color>
export type TweenValue=number|boolean|string|TweenArray|Color|Vector2|Vector2i|Vector3|Vector3i|Vector4|Vector4i|
  Rect2|Rect2i|Transform2D|Quaternion|AABB|Basis|Plane|Transform3D
export type TweenTarget=GDObject & {is_inside_tree():boolean;can_process?():boolean}
export interface TweenPiece extends GDObject {
  readonly finished:Signal
}
export interface TweenProperty extends TweenPiece {
  from(value:TweenValue):this
  from_current():this
  set_trans(trans:number):this
  set_ease(ease:number):this
  set_custom_interpolator(method:(progress:number)=>number):this
  set_delay(seconds:number):this
  as_relative():this
}
export interface TweenCall extends TweenPiece {
  set_delay(seconds:number):this
}
export interface TweenAwait extends TweenPiece {
  set_timeout(seconds:number):this
}
export interface TweenMethod extends TweenCall {
  set_trans(trans:number):this
  set_ease(ease:number):this
}
export interface TweenHandle extends GDObject {
  readonly finished:Signal
  readonly step_finished:Signal<[number]>
  readonly loop_finished:Signal<[number]>
  tween_property(target:GDObject,key:string,to:TweenValue,duration:number):TweenProperty
  tween_interval(duration:number):TweenPiece
  tween_callback(callback:()=>void):TweenCall
  tween_subtween(subtween:TweenHandle):TweenCall
  tween_await(signal:Signal<any[]>):TweenAwait
  tween_method<T extends TweenValue>(callback:(value:T)=>void,from:T,to:T,duration:number):TweenMethod
  parallel():this
  chain():this
  set_parallel(parallel?:boolean):this
  set_trans(trans:number):this
  set_ease(ease:number):this
  set_process_mode(mode:number):this
  set_pause_mode(mode:number):this
  set_ignore_time_scale(ignore?:boolean):this
  set_loops(loops?:number):this
  set_speed_scale(speed:number):this
  bind_node(node:TweenTarget):this
  is_running():boolean
  is_valid():boolean
  has_tweeners():boolean
  get_loops_left():number
  get_total_elapsed_time():number
  play():void
  pause():void
  stop():void
  kill():void
  custom_step(delta:number):boolean
}
export interface TweenScheduler {
  getProcessed?():TweenHandle[]
  create(dispatch:(action:()=>void)=>void):TweenHandle
  step(physics:boolean,delta:number,paused?:boolean,unscaled?:number):void
}
