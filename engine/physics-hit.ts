import {RefCounted,alive} from './object.js'
import type {Node2D} from './canvas.js'
import {Vector2} from './value.js'
import type {Affine} from './ports.js'
import {objectRID} from './variants.js'
import {shapeObject} from './collision.js'
import type {WorldSurface} from './tile-surface.js'

export interface Contact2D {
  normal:Vector2
  point:Vector2
  depth:number
  collider:Node2D
  colliderRID?:object
  surface?:WorldSurface
  surfaceLayer?:number
  velocity:Vector2
  localShape:Node2D
  localShapeIndex?:number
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
export type MotionExclusions={node?:Node2D;rids?:ReadonlySet<object|null>;ids?:ReadonlySet<number>;separation?:boolean}
// Motion services that know a collision world receive the owning body in
// addition to the position and displacement accepted by the empty space.
export interface BodyQuery2D {
  testMotion(origin:Vector2,motion:Vector2,owner:Node2D,margin:number,recover:boolean,from?:Affine,exclude?:MotionExclusions):Motion2D
  watchCharacter?(owner:Node2D):void
  gravityFor?(owner:Node2D):Vector2
  velocityFor?(owner:Node2D,point:Vector2):Vector2
  angularFor?(owner:Node2D):number
}
export function dot(a:Vector2,b:Vector2){
  return Math.fround(Math.fround(a.x*b.x)+Math.fround(a.y*b.y))
}
export function normalAngle(a:Vector2,b:Vector2){
  return Math.fround(Math.acos(Math.max(-1,Math.min(1,dot(a,b)))))
}
export const motionOutput=Symbol('motionOutput')
const zero=new Vector2()
export class KinematicCollision2D extends RefCounted {
  constructor(private hit?:Contact2D,private travel=zero,private remainder=zero){super()}
  #testOnly=false;
  [motionOutput](result:Motion2D,motion:Vector2){
    this.hit=result.contact
    this.travel=result.travel
    this.remainder=result.remainder??motion.minus(result.travel)
    this.#testOnly=true
  }
  get_angle(up=new Vector2(0,-1)){return normalAngle(this.get_normal(),up)}
  get_position(){return this.hit?.point??zero}
  get_normal(){return this.hit?.normal??zero}
  get_depth(){return this.hit?.depth??0}
  get_travel(){return this.travel}
  get_remainder(){return this.remainder}
  get_local_shape(){return this.#testOnly?null:shapeObject(this.hit?.localShape??null)}
  get_collider(){return this.hit?.collider[alive]?this.hit.collider:null}
  get_collider_id(){return this.hit?.collider.get_instance_id()??0}
  get_collider_rid(){return this.hit?this.hit.colliderRID??objectRID(this.hit.collider):null}
  get_collider_shape(){return shapeObject(this.hit?.colliderShape??null)}
  $tilePlatform(){
    const hit=this.hit
    if(hit?.surface&&hit.colliderRID)return {node:hit.collider,rid:hit.colliderRID,layer:hit.surfaceLayer??0,surface:hit.surface}
  }
  get_collider_shape_index(){
    if(!this.hit)return 0
    if(!this.hit.colliderShape)throw Error('TileMapLayer physics quadrant shape indices are unsupported')
    return this.hit.colliderShapeIndex
  }
  get_collider_velocity(){return this.hit?.velocity??zero}
}
