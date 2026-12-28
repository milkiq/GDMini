import {ContactShape} from './one-way.js'
import {observeTransform} from './canvas.js'
import {convexPieces,editable} from './area.js'
import {convex,ConvexPolygonShape2D,ConcavePolygonShape2D,concaveSegments,type Shape2D} from './rectangle.js'
import {activateShape,ownerShapes} from './collision.js'
import type {Affine} from './ports.js'
import {worldPolygon,segment,type Convex2D} from './overlap.js'
import {Vector2,markPacked} from './value.js'
import {convexParts} from './polygon-partition.js'

type Partition={points:[number,number][];pieces:number[][]}
declare const GDMINI_SHAPE_OWNERS:boolean

function sameMatrix(a:Affine,b:Affine){
  return a===b||(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3]&&a[4]===b[4]&&a[5]===b[5])
}
export class CollisionPolygon2D extends ContactShape {
  constructor(){super();observeTransform(this,true)}
  #disabled=false
  #mode=0
  #points:Vector2[]=[]
  #parts:Vector2[][]=[]
  #resources?:Shape2D[]
  #cache1?:{matrix:Affine;pieces:Convex2D[]}
  #cache2?:{matrix:Affine;pieces:Convex2D[]}
  get polygon(){return markPacked(this.#points.slice(),35)}
  set polygon(input:Vector2[]|Partition){
    editable(this)
    const points=Array.isArray(input)?input.slice():input.points.map(([x,y])=>new Vector2(x,y))
    const parts=concaveSegments&&this.#mode===1?
      points.map((p,i)=>[p,points[(i+1)%points.length]]).filter(([a,b])=>!a.equals(b)):
      Array.isArray(input)?convexParts(points).map(face=>convex(face)):
      input.pieces.map(face=>convex(face.map(index=>points[index])))
    activateShape(this)
    this.#points=points
    this.#parts=parts
    this.#resources=undefined
    this.#cache1=this.#cache2=undefined
  }
  get_polygon(){return this.polygon}
  set_polygon(points:Vector2[]){this.polygon=points}
  get build_mode(){return this.#mode}
  set build_mode(mode:number){
    if(mode!==0&&!(concaveSegments&&mode===1))throw RangeError('Invalid CollisionPolygon2D build mode')
    if(this.#mode===mode)return
    editable(this)
    this.#mode=mode
    this.polygon=this.#points
  }
  get_build_mode(){return this.build_mode}
  set_build_mode(value:number){this.build_mode=value}
  get disabled(){return this.#disabled}
  set disabled(value:boolean){editable(this);if(this.#disabled&&!value)activateShape(this);this.#disabled=value}
  set_disabled(value:boolean){this.disabled=value}
  is_disabled(){return this.disabled}
  [ownerShapes](){
    if(typeof GDMINI_SHAPE_OWNERS==='undefined'||GDMINI_SHAPE_OWNERS){
      if(this.#resources)return this.#resources
      this.#resources=concaveSegments&&this.#mode===1?
        (this.#parts.length?[new ConcavePolygonShape2D(this.#parts.flat())]:[]):
        this.#parts.map(points=>new ConvexPolygonShape2D(points))
      return this.#resources
    }
    return []
  }
  [convexPieces](matrix=this.globalMatrix()){
    const c1=this.#cache1
    if(c1&&sameMatrix(matrix,c1.matrix))return c1.pieces
    const c2=this.#cache2
    if(c2&&sameMatrix(matrix,c2.matrix))return c2.pieces
    const pieces=this.#parts.map(part=>concaveSegments&&this.#mode===1?
      segment(matrix,part[0],part[1]):worldPolygon(part,matrix))
    this.#cache2=c1
    this.#cache1={matrix,pieces}
    return pieces
  }
}
