import {GDObject} from './object.js'
import type {Node2D} from './canvas.js'
import {Vector2} from './value.js'

export interface Contact2D {
  normal:Vector2
  point:Vector2
  depth:number
  collider:Node2D
  velocity:Vector2
  localShape:Node2D
  colliderShape:Node2D|null
  colliderShapeIndex:number
  safe:number
  unsafe:number
}
export interface Motion2D {
  collided:boolean
  travel:Vector2
  contact?:Contact2D
  remainder?:Vector2
}
// Motion services that know a collision world receive the owning body in
// addition to the position and displacement accepted by the empty space.
export interface BodyQuery2D {
  testMotion(origin:Vector2,motion:Vector2,owner:Node2D,margin:number,recover:boolean):Motion2D
  watchCharacter?(owner:Node2D):void
}
export function dot(a:Vector2,b:Vector2){
  return Math.fround(Math.fround(a.x*b.x)+Math.fround(a.y*b.y))
}
export function normalAngle(a:Vector2,b:Vector2){
  return Math.fround(Math.acos(Math.max(-1,Math.min(1,dot(a,b)))))
}
export class KinematicCollision2D extends GDObject {
  constructor(private readonly hit:Contact2D,private readonly travel:Vector2,private readonly remainder:Vector2){super()}
  get_angle(up=new Vector2(0,-1)){return normalAngle(this.hit.normal,up)}
  get_position(){return this.hit.point}
  get_normal(){return this.hit.normal}
  get_depth(){return this.hit.depth}
  get_travel(){return this.travel}
  get_remainder(){return this.remainder}
  get_local_shape(){return this.hit.localShape}
  get_collider(){return this.hit.collider}
  get_collider_shape(){return this.hit.colliderShape}
  get_collider_shape_index(){
    if(!this.hit.colliderShape)throw Error('TileMapLayer physics quadrant shape indices are unsupported')
    return this.hit.colliderShapeIndex
  }
  get_collider_velocity(){return this.hit.velocity}
}
