import {Node2D} from './canvas.js'
import {Vector2,vectorDot} from './value.js'

declare const GDMINI_ONE_WAY:boolean

export class OneWayOptions extends Node2D {
  one_way_collision=false
  #margin=1
  #direction=new Vector2(0,1)
  get one_way_collision_margin(){return this.#margin}
  set one_way_collision_margin(v:number){
    if(!(v>=0&&Number.isFinite(v)))throw RangeError('Invalid one-way margin')
    this.#margin=Math.fround(v)
  }
  get one_way_collision_direction(){return this.#direction}
  set one_way_collision_direction(v:Vector2){
    if(!Number.isFinite(v.x+v.y)||!v.length())throw RangeError('Expected a non-zero one-way direction')
    this.#direction=v.normalized()
  }
  set_one_way_collision(enabled:boolean){this.one_way_collision=enabled}
  is_one_way_collision_enabled(){return this.one_way_collision}
  set_one_way_collision_margin(v:number){this.one_way_collision_margin=v}
  get_one_way_collision_margin(){return this.one_way_collision_margin}
  set_one_way_collision_direction(v:Vector2){this.one_way_collision_direction=v}
  get_one_way_collision_direction(){return this.one_way_collision_direction}
  oneWayAt(_index:number){return this.one_way_collision}
}
export const ContactShape=(typeof GDMINI_ONE_WAY==='undefined'||GDMINI_ONE_WAY?
  OneWayOptions:Node2D) as typeof OneWayOptions

// Local +Y is the default blocking direction. A contact normal is reported
// in the opposite direction, from the surface toward the moving body.
export function blockingDirection(owner:OneWayOptions){
  const [a,b,c,d]=owner.globalMatrix(),u=owner.one_way_collision_direction
  return new Vector2(a*u.x+c*u.y,b*u.x+d*u.y).normalized()
}
export type Barrier={direction:Vector2;margin:number}
declare const GDMINI_TILE_SURFACES:boolean
export function barrier(owner:OneWayOptions|null,index:number,surface?:Barrier&{oneWay:boolean}):Barrier|undefined{
  if((typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES)&&surface?.oneWay)return surface
  if(owner?.oneWayAt(index))return {direction:blockingDirection(owner),margin:owner.one_way_collision_margin}
}
export function oneWayContact(face:Barrier,normal:Vector2,motion:Vector2,
                              margin:number,platformMotion:Vector2,swept=false){
  const direction=face.direction
  if(vectorDot(direction,normal.normalized())>=-1e-5||vectorDot(direction,motion)<-1e-5)return false
  const depth=Math.max(margin,face.margin)+Math.max(0,-vectorDot(direction,platformMotion))
  return swept||normal.length()<=depth+1e-5
}
