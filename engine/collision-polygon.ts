import {Node2D} from './canvas.js'
import {convexPieces,editable} from './area.js'
import {determinant,transformPoint} from './affine.js'
import type {Affine} from './ports.js'
import type {Convex2D} from './overlap.js'
import {Vector2} from './value.js'

type Partition={points:[number,number][];pieces:number[][]}

// Only the importer provides concave partitions. A JS or GDScript caller
// replacing the contour can supply a convex ring in either winding.
function convex(points:Vector2[]){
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
function world(piece:Vector2[],matrix:Affine):Convex2D{
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const points=piece.map(v=>{
    const p=transformPoint(matrix,v)
    minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x)
    minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y)
    return p
  })
  const orientation=Math.sign(determinant(matrix))
  if(!orientation||!Number.isFinite(minX+minY+maxX+maxY))throw RangeError('Invalid polygon transform')
  const normals=points.map((p,i)=>{
    const d=points[(i+1)%points.length].minus(p).normalized()
    if(!d.x&&!d.y)throw RangeError('Degenerate polygon edge')
    return new Vector2(d.y*orientation,-d.x*orientation)
  })
  return {x:(minX+maxX)/2,y:(minY+maxY)/2,points,normals,minX,minY,maxX,maxY}
}
function sameMatrix(a:Affine,b:Affine){
  return a===b||(a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3]&&a[4]===b[4]&&a[5]===b[5])
}
export class CollisionPolygon2D extends Node2D {
  #disabled=false
  #points:Vector2[]=[]
  #parts:Vector2[][]=[]
  #cache1?:{matrix:Affine;pieces:Convex2D[]}
  #cache2?:{matrix:Affine;pieces:Convex2D[]}
  get polygon(){return this.#points.slice()}
  set polygon(input:Vector2[]|Partition){
    editable(this)
    const points=Array.isArray(input)?input.slice():input.points.map(([x,y])=>new Vector2(x,y))
    const parts=Array.isArray(input)?(points.length?[convex(points)]:[]):
      input.pieces.map(face=>convex(face.map(index=>points[index])))
    this.#points=points
    this.#parts=parts
    this.#cache1=this.#cache2=undefined
  }
  get_polygon(){return this.polygon}
  get build_mode(){return 0}
  set build_mode(mode:number){if(mode!==0)throw RangeError('CollisionPolygon2D only supports BUILD_SOLIDS')}
  get_build_mode(){return this.build_mode}
  get disabled(){return this.#disabled}
  set disabled(value:boolean){editable(this);this.#disabled=value}
  set_disabled(value:boolean){this.disabled=value}
  is_disabled(){return this.disabled}
  [convexPieces](matrix=this.globalMatrix()){
    const c1=this.#cache1
    if(c1&&sameMatrix(matrix,c1.matrix))return c1.pieces
    const c2=this.#cache2
    if(c2&&sameMatrix(matrix,c2.matrix))return c2.pieces
    const pieces=this.#parts.map(part=>world(part,matrix))
    this.#cache2=c1
    this.#cache1={matrix,pieces}
    return pieces
  }
}
