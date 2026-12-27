// Narrow-phase contacts and swept motion powered by Planck.js (Box2D GJK/Manifold)
// or optional @dimforge/rapier2d Wasm backend.
import {Vector2} from './value.js'
import {bracket,core,pairs,sweep} from './physics-sweep.js'
import {
  ensurePlanck,getPlanckGeom,getRapierGeom,isConvex,isRapierRuntime,segmentShapes,
  type Boundary2D,type PlanckGeom
} from './overlap.js'
import * as P from 'planck'
import type * as RAPIER from '@dimforge/rapier2d'

declare const GDMINI_RAPIER:boolean
declare const GDMINI_WORLD_BOUNDARY:boolean
declare const GDMINI_SEPARATION_RAY:boolean

const f=Math.fround
const zero=new Vector2()
const emptyPairs:Pair[]=[]
export type Pair=[Vector2,Vector2]
export type Range2D={minX:number;minY:number;maxX:number;maxY:number}

export function intersects(a:Range2D,b:Range2D){
  return a.minX<=b.maxX&&a.maxX>=b.minX&&a.minY<=b.maxY&&a.maxY>=b.minY
}

export function translateShape(a:Boundary2D,v:Vector2):Boundary2D{
  if(!v.x&&!v.y)return a
  if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&'plane' in a&&a.plane){
    const {normal:n,distance}=a.plane
    return {...a,x:a.x+v.x,y:a.y+v.y,plane:{normal:n,distance:distance+n.x*v.x+n.y*v.y}}
  }
  if(segmentShapes&&isConvex(a)&&a.capsule){
    const {m}=a.capsule
    a={...a,capsule:{...a.capsule,m:[m[0],m[1],m[2],m[3],f(m[4]+v.x),f(m[5]+v.y)]}}
  }
  if('points' in a)
    return {...a,points:a.points.map(p=>p.plus(v)),x:f(a.x+v.x),y:f(a.y+v.y),
    minX:a.minX+v.x,minY:a.minY+v.y,maxX:a.maxX+v.x,maxY:a.maxY+v.y}
  return {...a,x:f(a.x+v.x),y:f(a.y+v.y),minX:a.minX+v.x,minY:a.minY+v.y,maxX:a.maxX+v.x,maxY:a.maxY+v.y}
}

// Reusable Planck scratch objects (lazy so Rapier builds eliminate Planck completely)
let pManifold:P.Manifold|undefined
let pWorldManifold:P.WorldManifold|undefined
let pXfA:P.Transform|undefined
let pCastIn:P.ShapeCastInput|undefined
let pCastOut:P.ShapeCastOutput|undefined

function planckScratch(){
  const base=ensurePlanck()
  if(!pManifold){
    pManifold=new P.Manifold()
    pWorldManifold=new P.WorldManifold()
    pXfA=new P.Transform(new P.Vec2(0,0),0)
    pCastIn=new P.ShapeCastInput()
    pCastOut=new P.ShapeCastOutput()
  }
  return {...base,manifold:pManifold!,wm:pWorldManifold!,xfA:pXfA!,castIn:pCastIn!,castOut:pCastOut!}
}

function edgeEdgeOverlapPair(ga:PlanckGeom,offsetA:Vector2,gb:PlanckGeom,rA:number,rB:number):Pair[]{
  const a0x=ga.verts[0].x+offsetA.x,a0y=ga.verts[0].y+offsetA.y
  const a1x=ga.verts[1].x+offsetA.x,a1y=ga.verts[1].y+offsetA.y
  const b0x=gb.verts[0].x,b0y=gb.verts[0].y,b1x=gb.verts[1].x,b1y=gb.verts[1].y
  const total=rA+rB
  let bestDepth=Infinity,bestNx=1,bestNy=0,bestPx=a0x,bestPy=a0y
  const axes:[number,number][]=[[a1y-a0y,a0x-a1x],[b1y-b0y,b0x-b1x]]
  for(const [ax,ay] of axes){
    const len=Math.hypot(ax,ay)
    if(len<=1e-8)continue
    const nx=ax/len,ny=ay/len
    const la0=nx*a0x+ny*a0y,la1=nx*a1x+ny*a1y
    const lb0=nx*b0x+ny*b0y,lb1=nx*b1x+ny*b1y
    const minA=Math.min(la0,la1)-rA,maxA=Math.max(la0,la1)+rA
    const minB=Math.min(lb0,lb1)-rB,maxB=Math.max(lb0,lb1)+rB
    const d1=maxA-minB,d2=maxB-minA
    if(d1<0||d2<0)return emptyPairs
    if(d1<=d2&&d1<bestDepth){bestDepth=d1;bestNx=nx;bestNy=ny}
    else if(d2<d1&&d2<bestDepth){bestDepth=d2;bestNx=-nx;bestNy=-ny}
  }
  if(!Number.isFinite(bestDepth))bestDepth=total
  bestPx=(a0x+a1x)*.5+bestNx*rA;bestPy=(a0y+a1y)*.5+bestNy*rA
  return [[new Vector2(bestPx,bestPy),new Vector2(bestPx-bestNx*bestDepth,bestPy-bestNy*bestDepth)]]
}

function planckContactsAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,margin:number):Pair[]{
  const ga=getPlanckGeom(a,true),gb=getPlanckGeom(b,true)
  const {distIn,distOut,cache,identity,manifold,wm,xfA}=planckScratch()
  xfA.p.x=offsetA.x;xfA.p.y=offsetA.y
  distIn.proxyA.setVertices(ga.verts,ga.verts.length,0)
  distIn.proxyB.setVertices(gb.verts,gb.verts.length,0)
  distIn.transformA.set(xfA)
  distIn.transformB.set(identity)
  distIn.useRadii=false
  distOut.recycle()
  cache.recycle()
  P.Distance(distOut,cache,distIn)
  const rA=ga.coreRadius+margin,rB=gb.coreRadius,totalR=rA+rB
  const d=distOut.distance
  if(d>totalR)return emptyPairs
  // Fast analytical path whenever cores do not overlap (covers 99% of circle/capsule/margin contacts!)
  if(d>1e-6){
    // For parallel box/polygon faces separated within margin, CollidePolygons gives both edge corners
    if(ga.kind==='poly'&&gb.kind==='poly'){
      const pa=ga.shape as P.PolygonShape,pb=gb.shape as P.PolygonShape
      const prevA=pa.m_radius,prevB=pb.m_radius
      pa.m_radius=rA;pb.m_radius=rB
      manifold.recycle()
      P.CollidePolygons(manifold,pa,xfA,pb,identity)
      pa.m_radius=prevA;pb.m_radius=prevB
      if(manifold.pointCount>0){
        manifold.getWorldManifold(wm,xfA,rA,identity,rB)
        const nx=wm.normal.x,ny=wm.normal.y,pairs:Pair[]=[]
        for(let i=0;i<manifold.pointCount;i++){
          const depth=-wm.separations[i]
          if(depth<=1e-6)continue
          const mx=wm.points[i].x,my=wm.points[i].y,half=.5*depth
          pairs.push([new Vector2(mx+nx*half,my+ny*half),new Vector2(mx-nx*half,my-ny*half)])
        }
        if(pairs.length)return pairs
      }
    }
    const inv=1/d,nx=(distOut.pointB.x-distOut.pointA.x)*inv,ny=(distOut.pointB.y-distOut.pointA.y)*inv
    return [[
      new Vector2(distOut.pointA.x+nx*rA,distOut.pointA.y+ny*rA),
      new Vector2(distOut.pointB.x-nx*rB,distOut.pointB.y-ny*rB)
    ]]
  }
  // Core overlap (d <= 1e-6): compute penetration manifold via Planck Collide*
  if(ga.kind==='edge'&&gb.kind==='edge')return edgeEdgeOverlapPair(ga,offsetA,gb,rA,rB)
  const prevA=ga.shape.m_radius,prevB=gb.shape.m_radius
  ga.shape.m_radius=rA;gb.shape.m_radius=rB
  manifold.recycle()
  let swapped=false
  if(ga.kind==='poly'&&gb.kind==='poly'){
    P.CollidePolygons(manifold,ga.shape as P.PolygonShape,xfA,gb.shape as P.PolygonShape,identity)
  }else if(ga.kind==='poly'&&gb.kind==='circle'){
    P.CollidePolygonCircle(manifold,ga.shape as P.PolygonShape,xfA,gb.shape as P.CircleShape,identity)
  }else if(ga.kind==='circle'&&gb.kind==='poly'){
    swapped=true
    P.CollidePolygonCircle(manifold,gb.shape as P.PolygonShape,identity,ga.shape as P.CircleShape,xfA)
  }else if(ga.kind==='circle'&&gb.kind==='circle'){
    P.CollideCircles(manifold,ga.shape as P.CircleShape,xfA,gb.shape as P.CircleShape,identity)
  }else if(ga.kind==='edge'&&gb.kind==='poly'){
    P.CollideEdgePolygon(manifold,ga.shape as P.EdgeShape,xfA,gb.shape as P.PolygonShape,identity)
  }else if(ga.kind==='poly'&&gb.kind==='edge'){
    swapped=true
    P.CollideEdgePolygon(manifold,gb.shape as P.EdgeShape,identity,ga.shape as P.PolygonShape,xfA)
  }else if(ga.kind==='edge'&&gb.kind==='circle'){
    P.CollideEdgeCircle(manifold,ga.shape as P.EdgeShape,xfA,gb.shape as P.CircleShape,identity)
  }else if(ga.kind==='circle'&&gb.kind==='edge'){
    swapped=true
    P.CollideEdgeCircle(manifold,gb.shape as P.EdgeShape,identity,ga.shape as P.CircleShape,xfA)
  }
  ga.shape.m_radius=prevA;gb.shape.m_radius=prevB
  if(!manifold.pointCount)return emptyPairs
  if(swapped){
    manifold.getWorldManifold(wm,identity,rB,xfA,rA)
  }else{
    manifold.getWorldManifold(wm,xfA,rA,identity,rB)
  }
  // Normal from A to B
  const nx=swapped?-wm.normal.x:wm.normal.x,ny=swapped?-wm.normal.y:wm.normal.y
  const pairs:Pair[]=[]
  for(let i=0;i<manifold.pointCount;i++){
    const depth=-wm.separations[i]
    if(depth<=1e-6)continue
    const mx=wm.points[i].x,my=wm.points[i].y,half=.5*depth
    pairs.push([new Vector2(mx+nx*half,my+ny*half),new Vector2(mx-nx*half,my-ny*half)])
  }
  return pairs
}

function planckCastMotionAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,motion:Vector2){
  const ga=getPlanckGeom(a,true),gb=getPlanckGeom(b,true)
  const {distIn,distOut,cache,identity,xfA,castIn,castOut}=planckScratch()
  xfA.p.x=offsetA.x;xfA.p.y=offsetA.y
  distIn.proxyA.setVertices(ga.verts,ga.verts.length,0)
  distIn.proxyB.setVertices(gb.verts,gb.verts.length,0)
  distIn.transformA.set(xfA)
  distIn.transformB.set(identity)
  distIn.useRadii=false
  distOut.recycle()
  cache.recycle()
  P.Distance(distOut,cache,distIn)
  const rTotal=ga.coreRadius+gb.coreRadius
  const d0=distOut.distance
  if(!motion.x&&!motion.y)return d0<=rTotal?{safe:0,unsafe:0}:null
  if(d0<=rTotal-1e-5)return {safe:0,unsafe:0}
  if(d0<=rTotal+1e-5){
    const toward=(distOut.pointB.x-distOut.pointA.x)*motion.x+(distOut.pointB.y-distOut.pointA.y)*motion.y
    if(d0===0||toward>1e-6)return {safe:0,unsafe:0}
  }
  const len=Math.hypot(motion.x,motion.y)
  const polySkin=P.Settings.polygonRadius
  // When shapes start within 2*polySkin of touching, back the raycast origin up slightly
  // along -motion so Planck ShapeCast never exits on iter===0 initial-skin overlap.
  const back=d0<=rTotal+polySkin*4?Math.min(.25,Math.max(.01,polySkin*8)):0
  const invLen=1/len
  const bx=back?motion.x*invLen*back:0,by=back?motion.y*invLen*back:0
  // In Planck ShapeCast, proxyA is fixed (obstacle b) and proxyB moves (actor a).
  const r1=gb.coreRadius
  const r2=gb.coreRadius>0&&ga.coreRadius>0?ga.coreRadius+polySkin:ga.coreRadius
  castIn.proxyA.setVertices(gb.verts,gb.verts.length,r1)
  castIn.proxyB.setVertices(ga.verts,ga.verts.length,r2)
  castIn.transformA.set(identity)
  castIn.transformB.p.setNum(offsetA.x-bx,offsetA.y-by)
  castIn.transformB.q.set(0)
  castIn.translationB.setNum(motion.x+bx,motion.y+by)
  if(!P.ShapeCast(castOut,castIn))return null
  let lambda=castOut.lambda
  // For two sharp 0-radius polygons, ShapeCast stops at sigma = polySkin before 0 touch.
  if(rTotal===0){
    const vr=-(castOut.normal.x*(motion.x+bx)+castOut.normal.y*(motion.y+by))
    if(vr>1e-6){
      lambda+=polySkin/vr
      if(lambda>1+1e-6)return null
      if(lambda>1)lambda=1
    }
  }
  const totalLen=len+back
  const toi=back?Math.max(0,(lambda*totalLen-back)*invLen):lambda
  if(toi>1)return null
  const eps=Math.min(2e-3,.02*invLen)
  const safe=f(Math.max(0,toi-eps))
  const unsafe=f(Math.min(1,Math.max(toi,toi+eps)))
  return {safe,unsafe}
}

const rZero={x:0,y:0}
const rPosA={x:0,y:0}
const rMotion={x:0,y:0}

function rapierContactsAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,margin:number):Pair[]{
  const ra=getRapierGeom(a,true),rb=getRapierGeom(b,true)
  rPosA.x=ra.pos.x+offsetA.x;rPosA.y=ra.pos.y+offsetA.y
  const c:RAPIER.ShapeContact|null=ra.shape.contactShape(rPosA,ra.rot,rb.shape,rb.pos,rb.rot,margin)
  if(!c||c.distance>margin-1e-6)return emptyPairs
  const p=new Vector2(c.point1.x+c.normal1.x*margin,c.point1.y+c.normal1.y*margin)
  const q=new Vector2(c.point2.x,c.point2.y)
  return [[p,q]]
}

function rapierCastMotionAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,motion:Vector2){
  const ra=getRapierGeom(a,true),rb=getRapierGeom(b,true)
  rPosA.x=ra.pos.x+offsetA.x;rPosA.y=ra.pos.y+offsetA.y
  if(!motion.x&&!motion.y){
    const c=ra.shape.contactShape(rPosA,ra.rot,rb.shape,rb.pos,rb.rot,0)
    return c&&c.distance<=0?{safe:0,unsafe:0}:null
  }
  rMotion.x=motion.x;rMotion.y=motion.y
  let hit=ra.shape.castShape(rPosA,ra.rot,rMotion,rb.shape,rb.pos,rb.rot,rZero,0,1,true)
  if(!hit)return null
  if(hit.time_of_impact===0){
    const c=ra.shape.contactShape(rPosA,ra.rot,rb.shape,rb.pos,rb.rot,1e-4)
    if(c&&c.normal1.x*motion.x+c.normal1.y*motion.y<=1e-6){
      hit=ra.shape.castShape(rPosA,ra.rot,rMotion,rb.shape,rb.pos,rb.rot,rZero,0,1,false)
      if(!hit)return null
    }else return {safe:0,unsafe:0}
  }
  const len=Math.hypot(motion.x,motion.y)
  const toi=hit.time_of_impact
  const eps=Math.min(2e-3,.02/Math.max(len,1e-4))
  return {safe:f(Math.max(0,toi-eps)),unsafe:f(Math.min(1,Math.max(toi,toi+eps)))}
}

export function contactsAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,margin:number):Pair[]{
  if(((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&('plane' in a||'plane' in b))||
     ((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&('separation' in a||'separation' in b)))
    return pairs(core(translateShape(a,offsetA),zero,margin),core(b)).map(hit=>[hit.a,hit.b])
  return (typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime())
    ? rapierContactsAt(a,offsetA,b,margin)
    : planckContactsAt(a,offsetA,b,margin)
}

export function castMotionAt(a:Boundary2D,offsetA:Vector2,b:Boundary2D,motion:Vector2){
  if(((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&('plane' in a||'plane' in b))||
     ((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&('separation' in a||'separation' in b))){
    const start=core(translateShape(a,offsetA)),target=core(b)
    if(pairs(start,target).length)return {safe:0,unsafe:0}
    const hit=sweep(start,target,motion)
    return hit?bracket(hit.fraction,!!(start.plane||target.plane)):null
  }
  return (typeof GDMINI_RAPIER!=='undefined'?GDMINI_RAPIER:isRapierRuntime())
    ? rapierCastMotionAt(a,offsetA,b,motion)
    : planckCastMotionAt(a,offsetA,b,motion)
}

export function contacts(a:Boundary2D,b:Boundary2D,margin:number):Pair[]{
  return contactsAt(a,zero,b,margin)
}

export function castMotion(a:Boundary2D,b:Boundary2D,motion:Vector2){
  return castMotionAt(a,zero,b,motion)
}
