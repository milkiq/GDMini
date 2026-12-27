import type {Affine} from './ports.js'
import {Vector2} from './value.js'
import {determinant,transformPoint} from './affine.js'
import {core,pairs} from './physics-sweep.js'
import * as P from 'planck'
import * as RAPIER from '@dimforge/rapier2d'

declare const GDMINI_COLLISION_POLYGON:boolean
export const polygonContacts=typeof GDMINI_COLLISION_POLYGON==='undefined'||GDMINI_COLLISION_POLYGON
declare const GDMINI_SEGMENT_SHAPES:boolean
export const segmentShapes=typeof GDMINI_SEGMENT_SHAPES==='undefined'||GDMINI_SEGMENT_SHAPES
declare const GDMINI_RAPIER:boolean
declare const GDMINI_WORLD_BOUNDARY:boolean
declare const GDMINI_SEPARATION_RAY:boolean

let runtimeRapier=false
export function setPhysicsBackend(backend:'planck'|'rapier'){
  runtimeRapier=backend==='rapier'
}
export function isRapierRuntime(){
  return runtimeRapier
}

export type PlanckGeom={
  kind:'circle'|'edge'|'poly'
  shape:P.CircleShape|P.EdgeShape|P.PolygonShape
  verts:P.Vec2[]
  coreRadius:number
}
export type RapierGeom={
  shape:RAPIER.Shape
  pos:{x:number;y:number}
  rot:number
}

export const planckSlot=Symbol('planckGeom')
export const rapierSlot=Symbol('rapierGeom')

export type Box2D={
  x:number;y:number;ux:number;uy:number;vx:number;vy:number
  minX:number;minY:number;maxX:number;maxY:number
  [planckSlot]?:PlanckGeom
  [rapierSlot]?:RapierGeom
}
export function rectangle(m:Affine,size:Vector2):Box2D{
  const [a,b,c,d,x,y]=m
  const ux=a*size.x/2,uy=b*size.x/2,vx=c*size.y/2,vy=d*size.y/2
  const w=Math.abs(ux)+Math.abs(vx),h=Math.abs(uy)+Math.abs(vy)
  return {x,y,ux,uy,vx,vy,minX:x-w,maxX:x+w,minY:y-h,maxY:y+h}
}
function axis(a:Box2D,b:Box2D,x:number,y:number){
  const distance=Math.abs((a.x-b.x)*y-(a.y-b.y)*x)
  const span=Math.abs(a.ux*y-a.uy*x)+Math.abs(a.vx*y-a.vy*x)+
    Math.abs(b.ux*y-b.uy*x)+Math.abs(b.vx*y-b.vy*x)
  return distance<=span
}
export function rectanglesOverlap(a:Box2D,b:Box2D){
  if(a.maxX<b.minX||a.minX>b.maxX||a.maxY<b.minY||a.minY>b.maxY)return false
  if(a.uy===0&&a.vx===0&&b.uy===0&&b.vx===0)return true
  return axis(a,b,a.ux,a.uy)&&axis(a,b,a.vx,a.vy)&&axis(a,b,b.ux,b.uy)&&axis(a,b,b.vx,b.vy)
}

export type Circle2D={
  x:number;y:number;radius:number;minX:number;minY:number;maxX:number;maxY:number
  basis:Affine;sourceRadius:number
  [planckSlot]?:PlanckGeom
  [rapierSlot]?:RapierGeom
}
export type Convex2D={
  x:number;y:number;minX:number;minY:number;maxX:number;maxY:number
  points:Vector2[];normals:Vector2[]
  plane?:HalfSpace2D
  separation?:{axis:Vector2;slide:boolean}
  round?:number
  capsule?:{m:Affine;h:number;r:number}
  [planckSlot]?:PlanckGeom
  [rapierSlot]?:RapierGeom
}
export type Boundary2D=Box2D|Circle2D|Convex2D
export type HalfSpace2D={normal:Vector2;distance:number}
export function halfSpace(m:Affine,local:Vector2,distance:number):Convex2D{
  const [a,b,c,d,x,y]=m,det=determinant(m)
  if(!det||!Number.isFinite(det))throw RangeError('Invalid world boundary transform')
  const nx=(d*local.x-b*local.y)/det,ny=(a*local.y-c*local.x)/det,len=Math.hypot(nx,ny)
  const normal=new Vector2(nx/len,ny/len)
  const plane={normal,distance:(distance+x*nx+y*ny)/len}
  return {x,y,plane,points:[],normals:[normal],minX:-Infinity,minY:-Infinity,maxX:Infinity,maxY:Infinity}
}
function belowPlane({normal:n,distance}:HalfSpace2D,b:Boundary2D){
  if('points' in b)return !b.plane&&projectConvex(b,n)[0]<distance
  const span='radius' in b?b.radius:Math.abs(b.ux*n.x+b.uy*n.y)+Math.abs(b.vx*n.x+b.vy*n.y)
  return b.x*n.x+b.y*n.y-span<distance
}

type Bounds={minX:number;maxX:number;minY:number;maxY:number}
interface ShapeIndex<T,Q>{
  insert(value:T):number
  update(id:number,value:T,previous:Boundary2D):void
  remove(id:number):void
  query(box:Q,visit:(value:T)=>void):void
  dispose():void
}
// An unbounded proxy cannot enter an AABB tree or a Rapier cuboid. Keep
// only finite shapes in the selected backend. A shape replacement can
// switch either way without changing the proxy handle held by its owner.
export function boundaryIndex<T extends {box:Boundary2D},Q extends Bounds>(finite:ShapeIndex<T,Q>):ShapeIndex<T,Q>{
  const all=new Map<number,{item:T;handle?:number}>(),planes=new Map<number,T>()
  let next=0
  return {
    insert(item){
      const id=++next
      if('plane' in item.box){planes.set(id,item);all.set(id,{item})}
      else all.set(id,{item,handle:finite.insert(item)})
      return id
    },
    update(id,item,previous){
      const record=all.get(id)!
      record.item=item
      if('plane' in item.box){
        if(record.handle!==undefined)finite.remove(record.handle)
        record.handle=undefined
        planes.set(id,item)
      }else if(record.handle===undefined){
        planes.delete(id)
        record.handle=finite.insert(item)
      }else finite.update(record.handle,item,previous)
    },
    remove(id){
      const record=all.get(id)
      if(record?.handle!==undefined)finite.remove(record.handle)
      planes.delete(id);all.delete(id)
    },
    query(box,visit){
      if(box.minX===-Infinity){
        for(const {item} of all.values())visit(item)
      }else{
        finite.query(box,visit)
        for(const item of planes.values())visit(item)
      }
    },
    dispose(){all.clear();planes.clear();finite.dispose()}
  }
}
export function worldPolygon(piece:Vector2[],matrix:Affine):Convex2D{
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
export function isConvex(a:Boundary2D):a is Convex2D{return (polygonContacts||segmentShapes)&&'points' in a}

function spine(a:Vector2,b:Vector2,n:Vector2,r:number):Convex2D{
  if(!n.length()||!Number.isFinite(n.x+n.y+a.x+a.y+b.x+b.y+r))throw RangeError('Invalid segment transform')
  return {x:(a.x+b.x)*.5,y:(a.y+b.y)*.5,points:[a,b],normals:[n],round:r,
    minX:Math.min(a.x,b.x)-r,maxX:Math.max(a.x,b.x)+r,minY:Math.min(a.y,b.y)-r,maxY:Math.max(a.y,b.y)+r}
}
export function segment(m:Affine,a:Vector2,b:Vector2){
  const p=transformPoint(m,a),q=transformPoint(m,b)
  return spine(p,q,new Vector2(q.y-p.y,p.x-q.x).normalized(),0)
}
export function capsule(m:Affine,radius:number,midHeight:number){
  if(radius<=0)throw RangeError('CapsuleShape2D requires a positive radius')
  const r=circle(m,radius).radius,h=midHeight*.5
  const shape=spine(transformPoint(m,new Vector2(0,h)),transformPoint(m,new Vector2(0,-h)),
    new Vector2(m[0],m[1]).normalized(),r)
  shape.capsule={m,h,r:radius}
  return shape
}

const f=Math.fround
export function projectConvex(a:Convex2D,n:Vector2):[number,number]{
  let lo=Infinity,hi=-Infinity
  const pts=a.points
  for(let i=0;i<pts.length;i++){
    const p=pts[i],v=f(f(n.x*p.x)+f(n.y*p.y))
    if(v<lo)lo=v
    if(v>hi)hi=v
  }
  return segmentShapes&&a.round?[f(lo-a.round),f(hi+a.round)]:[lo,hi]
}

export function circle(m:Affine,radius:number):Circle2D{
  const [a,b,c,d,x,y]=m
  const sx=Math.hypot(a,b),sy=Math.hypot(c,d)
  if(!(sx>0&&Math.abs(sx-sy)<=1e-5*sx&&Math.abs(a*c+b*d)<=1e-5*sx*sy))
    throw RangeError('CircleShape2D requires uniform, orthogonal world scale')
  const r=Math.fround(radius*sx)
  return {x,y,radius:r,basis:m,sourceRadius:radius,minX:x-r,maxX:x+r,minY:y-r,maxY:y+r}
}

export function validateBoxBasis(b:Box2D,forMotion:boolean){
  const u=Math.hypot(b.ux,b.uy),v=Math.hypot(b.vx,b.vy)
  if(!u||!v){
    if(forMotion)throw RangeError('Body motion requires an orthogonal, nonzero rectangle transform')
    return null
  }
  if(Math.abs(b.ux*b.vx+b.uy*b.vy)>1e-5*u*v){
    throw RangeError(forMotion?'Body motion requires an orthogonal, nonzero rectangle transform':'Circle vs sheared rectangle is unsupported')
  }
  return {u,v}
}

// Lazy singletons for Planck GJK queries (tree-shaken out completely when GDMINI_RAPIER=true)
let pInit=false
let pDistIn:P.DistanceInput|undefined
let pDistOut:P.DistanceOutput|undefined
let pCache:P.SimplexCache|undefined
let pIdentity:P.Transform|undefined

export function ensurePlanck(){
  if(!pInit){
    pInit=true
    P.Settings.linearSlop=1e-4
    P.Settings.aabbExtension=8
    P.Settings.maxPolygonVertices=64
    pDistIn=new P.DistanceInput()
    pDistOut=new P.DistanceOutput()
    pCache=new P.SimplexCache()
    pIdentity=new P.Transform(new P.Vec2(0,0),0)
  }
  return {distIn:pDistIn!,distOut:pDistOut!,cache:pCache!,identity:pIdentity!}
}

function buildDirectPolygon(verts:P.Vec2[]):P.PolygonShape{
  const poly=new P.PolygonShape()
  const n=verts.length
  poly.m_count=n
  poly.m_vertices=verts
  poly.m_normals=[]
  poly.m_radius=0
  let cx=0,cy=0
  for(let i=0;i<n;i++){
    const a=verts[i],b=verts[(i+1)%n]
    cx+=a.x;cy+=a.y
    const ex=b.x-a.x,ey=b.y-a.y,len=Math.hypot(ex,ey)||1
    poly.m_normals.push(new P.Vec2(ey/len,-ex/len))
  }
  poly.m_centroid.setNum(cx/n,cy/n)
  return poly
}

export function getPlanckGeom(s:Boundary2D,forMotion=false):PlanckGeom{
  if('ux' in s&&forMotion)validateBoxBasis(s,true)
  const cached=s[planckSlot]
  if(cached)return cached
  ensurePlanck()
  let geom:PlanckGeom
  if('radius' in s){
    const pt=new P.Vec2(s.x,s.y)
    const shape=new P.CircleShape(pt,s.radius)
    geom={kind:'circle',shape,verts:[pt],coreRadius:s.radius}
  }else if(isConvex(s)){
    if(segmentShapes&&s.round!==undefined){
      const [p0,p1]=s.points
      const r=s.round||0
      if(Math.hypot(p1.x-p0.x,p1.y-p0.y)<=1e-6){
        const pt=new P.Vec2(p0.x,p0.y)
        const shape=new P.CircleShape(pt,r)
        geom={kind:'circle',shape,verts:[pt],coreRadius:r}
      }else{
        const v1=new P.Vec2(p0.x,p0.y),v2=new P.Vec2(p1.x,p1.y)
        const shape=new P.EdgeShape(v1,v2)
        shape.m_radius=r
        geom={kind:'edge',shape,verts:[v1,v2],coreRadius:r}
      }
    }else{
      // Ensure CCW winding so outward normals are (edge.y, -edge.x).
      const pts=s.points
      const e0x=pts[1].x-pts[0].x,e0y=pts[1].y-pts[0].y
      const n0=s.normals[0]
      const ccw=(e0y*n0.x-e0x*n0.y)>=0
      const verts:P.Vec2[]=[]
      if(ccw){
        for(let i=0;i<pts.length;i++)verts.push(new P.Vec2(pts[i].x,pts[i].y))
      }else{
        for(let i=pts.length-1;i>=0;i--)verts.push(new P.Vec2(pts[i].x,pts[i].y))
      }
      geom={kind:'poly',shape:buildDirectPolygon(verts),verts,coreRadius:0}
    }
  }else{
    const cross=s.ux*s.vy-s.uy*s.vx
    const c0=new P.Vec2(s.x-s.ux-s.vx,s.y-s.uy-s.vy)
    const c1=new P.Vec2(s.x+s.ux-s.vx,s.y+s.uy-s.vy)
    const c2=new P.Vec2(s.x+s.ux+s.vx,s.y+s.uy+s.vy)
    const c3=new P.Vec2(s.x-s.ux+s.vx,s.y-s.uy+s.vy)
    const verts=cross>=0?[c0,c1,c2,c3]:[c0,c3,c2,c1]
    geom={kind:'poly',shape:buildDirectPolygon(verts),verts,coreRadius:0}
  }
  s[planckSlot]=geom
  return geom
}

export function getRapierGeom(s:Boundary2D,forMotion=false):RapierGeom{
  if('ux' in s&&forMotion)validateBoxBasis(s,true)
  const cached=s[rapierSlot]
  if(cached)return cached
  let geom:RapierGeom
  if('radius' in s){
    geom={shape:new RAPIER.Ball(s.radius),pos:{x:s.x,y:s.y},rot:0}
  }else if(isConvex(s)){
    if(segmentShapes&&s.round!==undefined){
      const [p0,p1]=s.points,r=s.round||0
      const cx=(p0.x+p1.x)*.5,cy=(p0.y+p1.y)*.5
      const dx=p1.x-p0.x,dy=p1.y-p0.y,len=Math.hypot(dx,dy)
      if(r>0){
        if(len<=1e-6){
          geom={shape:new RAPIER.Ball(r),pos:{x:cx,y:cy},rot:0}
        }else{
          // Rapier Capsule axis is local Y: rotated +Y is (-sin(rot), cos(rot)).
          const rot=Math.atan2(-dx,dy)
          geom={shape:new RAPIER.Capsule(len*.5,r),pos:{x:cx,y:cy},rot}
        }
      }else{
        geom={shape:new RAPIER.Segment({x:p0.x-cx,y:p0.y-cy},{x:p1.x-cx,y:p1.y-cy}),pos:{x:cx,y:cy},rot:0}
      }
    }else{
      const pts=s.points,cx=s.x,cy=s.y
      const coords=new Float32Array(pts.length*2)
      for(let i=0;i<pts.length;i++){
        coords[i*2]=pts[i].x-cx
        coords[i*2+1]=pts[i].y-cy
      }
      const shape=new RAPIER.ConvexPolygon(coords,false)
      geom={shape,pos:{x:cx,y:cy},rot:0}
    }
  }else{
    const hx=Math.hypot(s.ux,s.uy),hy=Math.hypot(s.vx,s.vy)
    const cross=s.ux*s.vy-s.uy*s.vx
    if(hx>1e-7&&hy>1e-7&&Math.abs(s.ux*s.vx+s.uy*s.vy)<=1e-4*hx*hy){
      // Orthogonal box -> analytical Cuboid with rotation
      const rot=cross>=0?Math.atan2(s.uy,s.ux):Math.atan2(s.vy,s.vx)
      const shape=cross>=0?new RAPIER.Cuboid(hx,hy):new RAPIER.Cuboid(hy,hx)
      geom={shape,pos:{x:s.x,y:s.y},rot}
    }else{
      // Sheared or degenerate box -> 4-point ConvexPolygon in local space
      const coords=new Float32Array([
        -s.ux-s.vx,-s.uy-s.vy,
         s.ux-s.vx, s.uy-s.vy,
         s.ux+s.vx, s.uy+s.vy,
        -s.ux+s.vx,-s.uy+s.vy
      ])
      geom={shape:new RAPIER.ConvexPolygon(coords,true),pos:{x:s.x,y:s.y},rot:0}
    }
  }
  s[rapierSlot]=geom
  return geom
}

function diskRectCheck(disk:Circle2D,b:Box2D){
  const basis=validateBoxBasis(b,false)
  if(!basis)return false
  const dx=disk.x-b.x,dy=disk.y-b.y,{u,v}=basis
  const x=Math.max(0,Math.abs(dx*b.ux+dy*b.uy)/u-u)
  const y=Math.max(0,Math.abs(dx*b.vx+dy*b.vy)/v-v)
  return x*x+y*y<=disk.radius*disk.radius
}

export function overlap(a:Boundary2D,b:Boundary2D):boolean{
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&('separation' in a||'separation' in b))
    return pairs(core(a),core(b)).length>0
  if(typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY){
    if('plane' in a&&a.plane)return belowPlane(a.plane,b)
    if('plane' in b&&b.plane)return belowPlane(b.plane,a)
  }
  if(a.maxX<b.minX||a.minX>b.maxX||a.maxY<b.minY||a.minY>b.maxY)return false
  if('radius' in a&&'radius' in b){
    const x=a.x-b.x,y=a.y-b.y,r=a.radius+b.radius
    return x*x+y*y<=r*r
  }
  if('ux' in a&&'ux' in b){
    if(a.uy===0&&a.vx===0&&b.uy===0&&b.vx===0)return true
  }
  if('radius' in a&&'ux' in b)return diskRectCheck(a,b)
  if('radius' in b&&'ux' in a)return diskRectCheck(b,a)
  if(typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:runtimeRapier){
    const ra=getRapierGeom(a,false),rb=getRapierGeom(b,false)
    return ra.shape.contactShape(ra.pos,ra.rot,rb.shape,rb.pos,rb.rot,1e-5)!==null
  }else{
    const {distIn,distOut,cache,identity}=ensurePlanck()
    const ga=getPlanckGeom(a,false),gb=getPlanckGeom(b,false)
    distIn.proxyA.setVertices(ga.verts,ga.verts.length,0)
    distIn.proxyB.setVertices(gb.verts,gb.verts.length,0)
    distIn.transformA.set(identity)
    distIn.transformB.set(identity)
    distIn.useRadii=false
    distOut.recycle()
    cache.recycle()
    P.Distance(distOut,cache,distIn)
    return distOut.distance<=ga.coreRadius+gb.coreRadius+1e-5
  }
}

// Point queries have distinct boundary rules in Godot 2D: rectangles use
// half-open intervals, disks and capsules exclude the rim, and zero-radius
// segments have no pickable interior.
export function containsPoint(shape:Boundary2D,p:Vector2){
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&'separation' in shape)return false
  if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&'plane' in shape&&shape.plane)
    return f(f(shape.plane.normal.x*p.x)+f(shape.plane.normal.y*p.y))<shape.plane.distance
  const x=p.x-shape.x,y=p.y-shape.y
  if(isConvex(shape)){
    if(segmentShapes&&shape.round!==undefined){
      if(!shape.round)return false
      const [a,b]=shape.points,d=b.minus(a),l=d.x*d.x+d.y*d.y
      const t=l?Math.max(0,Math.min(1,((p.x-a.x)*d.x+(p.y-a.y)*d.y)/l)):0
      return (p.x-a.x-t*d.x)**2+(p.y-a.y-t*d.y)**2<shape.round**2
    }
    return shape.normals.every((n,i)=>n.x*(p.x-shape.points[i].x)+n.y*(p.y-shape.points[i].y)<=0)
  }
  if('radius' in shape)return x*x+y*y<shape.radius**2
  const det=shape.ux*shape.vy-shape.uy*shape.vx
  if(!det)return false
  const u=(x*shape.vy-y*shape.vx)/det,v=(y*shape.ux-x*shape.uy)/det
  return u>=-1&&u<1&&v>=-1&&v<1
}
