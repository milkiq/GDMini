import {Resource} from './resource.js'
import {Rect2,Vector2,markPacked} from './value.js'
import {objectRID} from './variants.js'
import type {Transform2D} from './affine.js'
import {core,hull,pairs} from './physics-sweep.js'
import type {Affine} from './ports.js'
import {capsule,circle,halfSpace,rectangle,segment,segmentShapes,worldPolygon,type Boundary2D,type Convex2D} from './overlap.js'
declare const GDMINI_WORLD_BOUNDARY:boolean
declare const GDMINI_SEPARATION_RAY:boolean
declare const GDMINI_CONCAVE_SEGMENTS:boolean
export const concaveSegments=typeof GDMINI_CONCAVE_SEGMENTS==='undefined'||GDMINI_CONCAVE_SEGMENTS
declare const GDMINI_CONVEX_SHAPE:boolean
export const convexShapes=typeof GDMINI_CONVEX_SHAPE==='undefined'||GDMINI_CONVEX_SHAPE
declare const GDMINI_SHAPE_TESTS:boolean
const zero=new Vector2()
export abstract class Shape2D extends Resource {
  geometryRevision=0
  override get_rid(){return objectRID(this)}
  protected abstract localBounds():Rect2
  get_rect(){return this.localBounds()}
  collide(local:Transform2D,other:Shape2D,transform:Transform2D){
    return this.collide_with_motion(local,zero,other,transform,zero)
  }
  collide_with_motion(local:Transform2D,motion:Vector2,other:Shape2D,transform:Transform2D,otherMotion:Vector2){
    return this.collide_with_motion_and_get_contacts(local,motion,other,transform,otherMotion).length>0
  }
  collide_and_get_contacts(local:Transform2D,other:Shape2D,transform:Transform2D){
    return this.collide_with_motion_and_get_contacts(local,zero,other,transform,zero)
  }
  collide_with_motion_and_get_contacts(local:Transform2D,motion:Vector2,other:Shape2D,transform:Transform2D,otherMotion:Vector2){
    if(typeof GDMINI_SHAPE_TESTS==='undefined'||GDMINI_SHAPE_TESTS){
      const contacts:Vector2[]=[]
      const targets=shapeBoundaries(other,transform.affine).map(box=>core(box,otherMotion))
      for(const box of shapeBoundaries(this,local.affine)){
        const a=core(box,motion)
        for(const b of targets)for(const hit of pairs(a,b))contacts.push(hit.a,hit.b)
      }
      return markPacked(contacts,35)
    }
    throw Error('Shape tests not linked')
  }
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

export class SeparationRayShape2D extends Shape2D {
  private distance=20
  private slide=false
  constructor(length=20,slide=false,path=''){
    super(path)
    this.length=length;this.slide_on_slope=slide
  }
  get length(){return this.distance}
  set length(value:number){
    if(!Number.isFinite(Math.fround(value)))throw RangeError('Invalid separation ray length')
    this.distance=Math.fround(value);this.geometryRevision++
  }
  get slide_on_slope(){return this.slide}
  set slide_on_slope(value:boolean){this.slide=value;this.geometryRevision++}
  get_length(){return this.length}
  set_length(value:number){this.length=value}
  get_slide_on_slope(){return this.slide_on_slope}
  set_slide_on_slope(value:boolean){this.slide_on_slope=value}
  protected localBounds(){
    const pad=2*Math.SQRT2
    return new Rect2(new Vector2(-pad,Math.min(0,this.length)-pad),new Vector2(2*pad,Math.abs(this.length)+2*pad))
  }
  override duplicate(_deep=false){return new SeparationRayShape2D(this.length,this.slide_on_slope)}
  $probe(matrix:Affine):Convex2D{
    const [,,c,d,x,y]=matrix,axis=new Vector2(c,d),a=new Vector2(x,y),b=a.plus(axis.times(this.length))
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,points:[a,b],normals:[],separation:{axis,slide:this.slide},
      minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minY:Math.min(a.y,b.y),maxY:Math.max(a.y,b.y)}
  }
}

export class WorldBoundaryShape2D extends Shape2D {
  private axis=new Vector2(0,-1)
  private offset=0
  constructor(normal=new Vector2(0,-1),distance=0,path=''){
    super(path)
    this.normal=normal;this.distance=distance
  }
  get normal(){return this.axis}
  set normal(value:Vector2){
    if(!Number.isFinite(value.x+value.y)||value.length()<1e-5)return
    this.axis=value;this.geometryRevision++
  }
  get distance(){return this.offset}
  set distance(value:number){
    if(!Number.isFinite(Math.fround(value)))throw RangeError('Invalid world boundary distance')
    this.offset=Math.fround(value);this.geometryRevision++
  }
  set_normal(value:Vector2){this.normal=value}
  get_normal(){return this.normal}
  set_distance(value:number){this.distance=value}
  get_distance(){return this.distance}
  protected localBounds(){
    const n=this.normal,p=n.times(this.distance),span=new Vector2(n.y*100,-n.x*100)
    const a=p.minus(span),b=p.plus(span),c=p.plus(n.times(30))
    const corner=new Vector2(Math.min(a.x,b.x,c.x),Math.min(a.y,b.y,c.y))
    return new Rect2(corner,new Vector2(Math.max(a.x,b.x,c.x)-corner.x,Math.max(a.y,b.y,c.y)-corner.y))
  }
  override duplicate(_deep=false){return new WorldBoundaryShape2D(this.normal,this.distance)}
}

export class ConcavePolygonShape2D extends Shape2D {
  #points:Vector2[]=[]
  #cache?:{matrix:Affine;boxes:Convex2D[]}
  constructor(points:Vector2[]=[],path=''){super(path);this.segments=points}
  get segments(){return markPacked(this.#points.slice(),35)}
  set segments(points:Vector2[]){
    if(points.length%2)throw RangeError('ConcavePolygonShape2D requires endpoint pairs')
    for(let i=0;i<points.length;i+=2){
      const a=points[i],b=points[i+1]
      if(a.equals(b)||!Number.isFinite(a.x+a.y+b.x+b.y))throw RangeError('Invalid segment endpoints')
    }
    this.#points=points.slice()
    this.#cache=undefined
    this.geometryRevision++
  }
  get_segments(){return this.segments}
  set_segments(value:Vector2[]){this.segments=value}
  $chainBoxes(matrix:Affine){
    const previous=this.#cache
    if(previous&&matrix.every((v,i)=>v===previous.matrix[i]))return previous.boxes
    const boxes:Convex2D[]=[]
    for(let i=0;i<this.#points.length;i+=2)boxes.push(segment(matrix,this.#points[i],this.#points[i+1]))
    this.#cache={matrix,boxes}
    return boxes
  }
  protected localBounds(){
    if(!this.#points.length)return new Rect2()
    let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
    for(const p of this.#points){
      x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
    }
    return new Rect2(new Vector2(x,y),new Vector2(right-x,bottom-y))
  }
  override duplicate(_deep=false){return new ConcavePolygonShape2D(this.#points)}
}
export function shapeBoundaries(shape:Shape2D,matrix:Affine):Boundary2D[]{
  if((typeof GDMINI_CONCAVE_SEGMENTS==='undefined'||GDMINI_CONCAVE_SEGMENTS)&&shape instanceof ConcavePolygonShape2D)return shape.$chainBoxes(matrix)
  return [shapeBoundary(shape,matrix)]
}
// A single convex primitive can use either winding. CollisionPolygon2D is
// responsible for decomposing solid contours into individual primitives.
export function convex(points:Vector2[]){
  if(points.length<3)throw RangeError('CollisionPolygon2D needs three distinct vertices')
  let sign=0
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length]
    if(!a||!b||!Number.isFinite(a.x+a.y)||a.equals(b))throw RangeError('Invalid polygon edge')
    for(const p of points){
      const side=Math.sign((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x))
      if(!side)continue
      if(sign&&sign!==side)throw RangeError('Concave CollisionPolygon2D requires an exported partition')
      sign=side
    }
  }
  if(!sign)throw RangeError('Degenerate CollisionPolygon2D')
  return sign>0?points:points.slice().reverse()
}
export class ConvexPolygonShape2D extends Shape2D {
  #points:Vector2[]=[]
  constructor(points?:Vector2[],path=''){super(path);if(points)this.points=points}
  get points(){return markPacked(this.#points.slice(),35)}
  set points(value:Vector2[]){
    if(value.length)convex(value)
    this.#points=value.slice()
    this.geometryRevision++
  }
  get_points(){return this.points}
  set_points(value:Vector2[]){this.points=value}
  set_point_cloud(value:Vector2[]){
    if(typeof GDMINI_CONVEX_SHAPE==='undefined'||GDMINI_CONVEX_SHAPE)this.points=hull(value)
  }
  protected localBounds(){
    if(!this.#points.length)return new Rect2()
    const x=this.#points.map(p=>p.x),y=this.#points.map(p=>p.y)
    const lo=new Vector2(Math.min(...x),Math.min(...y))
    return new Rect2(lo,new Vector2(Math.max(...x),Math.max(...y)).minus(lo))
  }
}
export function shapeBoundary(shape:Shape2D,matrix:Affine):Boundary2D{
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&shape instanceof SeparationRayShape2D)
    return shape.$probe(matrix)
  if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&shape instanceof WorldBoundaryShape2D)
    return halfSpace(matrix,shape.normal,shape.distance)
  if(segmentShapes&&shape instanceof CapsuleShape2D)return capsule(matrix,shape.radius,shape.mid_height)
  if(segmentShapes&&shape instanceof SegmentShape2D)return segment(matrix,shape.a,shape.b)
  if(convexShapes&&shape instanceof ConvexPolygonShape2D)return worldPolygon(convex(shape.points),matrix)
  if(shape instanceof CircleShape2D)return circle(matrix,shape.radius)
  if(shape instanceof RectangleShape2D)return rectangle(matrix,shape.size)
  throw TypeError('Unsupported Shape2D')
}
