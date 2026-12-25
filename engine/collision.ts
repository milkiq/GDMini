import {Node2D} from './canvas.js'
import {Signal} from './object.js'
import {colliderMarker,type Node} from './tree.js'
import type {PointerEvent2D} from './ports.js'
function bit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Collision bit must be in 1..32')
  return 1<<(index-1)
}
function flags(n:number){
  if(!Number.isInteger(n)||n<-2147483648||n>0xffffffff)throw RangeError('Invalid collision flags')
  return n>>>0
}
declare const GDMINI_PICKING:boolean
class Pickable extends Node2D {
  readonly input_event=new Signal<[Node,PointerEvent2D,number]>(this)
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this)
  readonly mouse_shape_entered=new Signal<[number]>(this)
  readonly mouse_shape_exited=new Signal<[number]>(this)
  _input_event(_viewport:Node,_event:PointerEvent2D,_shape:number):void{}
  _mouse_enter():void{}
  _mouse_exit():void{}
  _mouse_shape_enter(_index:number):void{}
  _mouse_shape_exit(_index:number):void{}
}
const CollisionBase=(typeof GDMINI_PICKING==='undefined'||GDMINI_PICKING?Pickable:Node2D) as typeof Pickable
export abstract class CollisionObject2D extends CollisionBase {
  get [colliderMarker]():true{return true}
  input_pickable=true
  set_pickable(value:boolean){this.input_pickable=value}
  is_pickable(){return this.input_pickable}
  #layer=1
  #mask=1
  get collision_layer(){return this.#layer}
  set collision_layer(value:number){this.#layer=flags(value)}
  get collision_mask(){return this.#mask}
  set collision_mask(value:number){this.#mask=flags(value)}
  set_collision_mask(value:number){this.collision_mask=value}
  get_collision_mask(){return this.collision_mask}
  set_collision_layer(value:number){this.collision_layer=value}
  get_collision_layer(){return this.collision_layer}
  get_collision_layer_value(index:number){return !!(this.#layer&bit(index))}
  set_collision_layer_value(index:number,value:boolean){
    this.collision_layer=value?this.#layer|bit(index):this.#layer&~bit(index)
  }
  get_collision_mask_value(index:number){return !!(this.#mask&bit(index))}
  set_collision_mask_value(index:number,value:boolean){
    this.collision_mask=value?this.#mask|bit(index):this.#mask&~bit(index)
  }
}
