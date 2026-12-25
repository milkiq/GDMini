import {Resource} from './resource.js'
import {Rect2,Vector2} from './value.js'
export abstract class Shape2D extends Resource {
  geometryRevision=0
  protected abstract localBounds():Rect2
  get_rect(){return this.localBounds()}
}
export class CircleShape2D extends Shape2D {
  #radius=10
  constructor(radius=10,path=''){super(path);this.radius=radius}
  get radius(){return this.#radius}
  set radius(radius:number){
    if(!Number.isFinite(Math.fround(radius))||radius<0)throw RangeError('Invalid circle radius')
    this.#radius=Math.fround(radius)
    this.geometryRevision++
  }
  get_radius(){return this.radius}
  set_radius(radius:number){this.radius=radius}
  protected localBounds(){
    const r=this.radius
    return new Rect2(new Vector2(-r,-r),new Vector2(2*r,2*r))
  }
}
export class RectangleShape2D extends Shape2D {
  #size=new Vector2(20,20)
  constructor(size?:Vector2,path=''){super(path);if(size)this.size=size}
  get size(){return this.#size}
  set size(size:Vector2){
    if(!Number.isFinite(size.x)||!Number.isFinite(size.y)||size.x<0||size.y<0)throw RangeError('Invalid rectangle size')
    this.#size=size
    this.geometryRevision++
  }
  get_size(){return this.size}
  set_size(size:Vector2){this.size=size}
  protected localBounds(){return new Rect2(this.size.times(-.5),this.size)}
}
function length(value:number){
  if(!Number.isFinite(Math.fround(value))||value<0)throw RangeError('Invalid capsule length')
  return Math.fround(value)
}
export class CapsuleShape2D extends Shape2D {
  #radius=10
  #height=30
  constructor(radius=10,height=30,path=''){super(path);this.radius=radius;this.height=height}
  get radius(){return this.#radius}
  set radius(value:number){
    const r=length(value)
    this.#height=length(Math.max(this.#height,2*r));this.#radius=r
    this.geometryRevision++
  }
  get height(){return this.#height}
  set height(value:number){
    this.#height=length(value);this.#radius=Math.fround(Math.min(this.#radius,this.#height/2))
    this.geometryRevision++
  }
  get mid_height(){return Math.fround(this.height-2*this.radius)}
  set mid_height(value:number){this.height=length(value)+2*this.radius}
  get_radius(){return this.radius}
  set_radius(value:number){this.radius=value}
  get_height(){return this.height}
  set_height(value:number){this.height=value}
  get_mid_height(){return this.mid_height}
  set_mid_height(value:number){this.mid_height=value}
  protected localBounds(){
    const half=new Vector2(this.radius,this.height*.5)
    return new Rect2(half.times(-1),half.times(2))
  }
}
export class SegmentShape2D extends Shape2D {
  constructor(private start=new Vector2(),private end=new Vector2(0,10),path=''){super(path)}
  get a(){return this.start}
  set a(value:Vector2){this.start=value;this.geometryRevision++}
  get b(){return this.end}
  set b(value:Vector2){this.end=value;this.geometryRevision++}
  get_a(){return this.a}
  get_b(){return this.b}
  set_a(value:Vector2){this.a=value}
  set_b(value:Vector2){this.b=value}
  protected localBounds(){
    const {a,b}=this
    return new Rect2(new Vector2(Math.min(a.x,b.x),Math.min(a.y,b.y)),
      new Vector2(Math.abs(a.x-b.x),Math.abs(a.y-b.y)))
  }
}
