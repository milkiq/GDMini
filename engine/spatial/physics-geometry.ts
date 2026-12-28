import {Vector3} from '../value.js'
import {Basis,Transform3D,back,cross,dot,length,minus,normalized,one,plus,right,times,up} from './math.js'
import {convexDistance} from './physics-convex.js'
declare const GDMINI_SPATIAL_CONCAVE:boolean

export const zero=new Vector3()
export const epsilon=1e-6
export const clamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n))
export const project=(p:Vector3,n:Vector3)=>times(n,dot(p,n))
export const slide=(p:Vector3,n:Vector3)=>minus(p,project(p,n))
export const at=(p:Vector3,d:Vector3,t:number)=>plus(p,times(d,t))
const axes=[right,up,back]
const coords=['x','y','z'] as const
const components=(p:Vector3)=>[p.x,p.y,p.z]
const absolute=(p:Vector3)=>new Vector3(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))
const neg=(v:Vector3)=>times(v,-1)
const sign=(v:number)=>Math.abs(v)<epsilon?0:Math.sign(v)

// A sphere is a capsule with a zero-length spine. All lengths below are in
// world units, so rotations and scaled parent transforms work identically for
// queries, sensors and moving bodies. AABB extents are only a broad phase.
export interface Solid {
  kind:'box'|'capsule'|'cylinder'|'plane'|'hull'|'mesh'
  center:Vector3
  basis:Basis
  half:Vector3
  radius:number
  extent:Vector3
  points?:Vector3[]
  mesh?:{
    contact:(s:Solid)=>Contact
    sweep:(s:Solid,motion:Vector3,margin:number,initial:boolean)=>Hit|null
    ray:(from:Vector3,to:Vector3,backfaces:boolean)=>Hit|null
  }
}
export interface Description {
  $kind:string
  size:Vector3
  radius:number
  height:number
  plane:{normal:Vector3,d:number}
  points:Vector3[]
  $solid?:(pose:Transform3D)=>Solid|null
}
export interface Contact {
  // Minimum signed separation. The normal always points from B towards A.
  gap:number
  normal:Vector3
  point:Vector3 // witness on B
}
export interface Hit extends Contact {fraction:number,face?:number}
export function point(p:Vector3):Solid{
  return {kind:'capsule',center:p,basis:new Basis(),half:zero,radius:0,extent:zero}
}
export function solid(shape:Description,t:Transform3D):Solid|null{
  if((typeof GDMINI_SPATIAL_CONCAVE==='undefined'||GDMINI_SPATIAL_CONCAVE)&&shape.$solid)return shape.$solid(t)
  const scale=absolute(t.basis.get_scale())
  if(Math.min(scale.x,scale.y,scale.z)<epsilon)return null
  const basis=t.basis.orthonormalized(),center=t.origin
  const {x,y,z}=scale
  switch(shape.$kind){
    case 'BoxShape3D':{
      const s=shape.size,half=new Vector3(s.x*x/2,s.y*y/2,s.z*z/2)
      if(Math.min(half.x,half.y,half.z)<=0)return null
      const extent=plus(plus(times(absolute(basis.x),half.x),times(absolute(basis.y),half.y)),times(absolute(basis.z),half.z))
      return {kind:'box',center,basis,half,radius:0,extent}
    }
    case 'CapsuleShape3D':
    case 'SphereShape3D':{
      const sphere=shape.$kind==='SphereShape3D'
      const radius=shape.radius*(sphere?Math.max(x,y,z):Math.max(x,z))
      if(radius<=0)return null
      const half=new Vector3(0,sphere?0:Math.max(0,shape.height/2-shape.radius)*y,0)
      const extent=plus(times(one,radius),times(absolute(basis.y),half.y))
      return {kind:'capsule',center,basis,half,radius,extent}
    }
    case 'CylinderShape3D':{
      const radius=shape.radius*Math.max(x,z),half=new Vector3(0,shape.height*y/2,0)
      if(radius<=0||half.y<=0)return null
      const extent=plus(times(one,radius),times(absolute(basis.y),half.y))
      return {kind:'cylinder',center,basis,half,radius,extent}
    }
    case 'WorldBoundaryShape3D':{
      const p=shape.plane,n=normalized(t.basis.inverse().transposed().transform(p.normal))
      if(!length(n))return null
      return {kind:'plane',center:t.transform(times(p.normal,p.d)),basis:new Basis(right,n,back),
        half:zero,radius:0,extent:times(one,Infinity)}
    }
    case 'ConvexPolygonShape3D':{
      if(shape.points.length<4)return null
      const points=shape.points.map(p=>t.basis.transform(p))
      let x=0,y=0,z=0
      for(const p of points){x=Math.max(x,Math.abs(p.x));y=Math.max(y,Math.abs(p.y));z=Math.max(z,Math.abs(p.z))}
      return {kind:'hull',center,basis,half:zero,radius:0,extent:new Vector3(x,y,z),points}
    }
    default:return null
  }
}
export function nearby(a:Solid,b:Solid,motion=zero,margin=0){
  for(const k of coords){
    const range=a.extent[k]+b.extent[k]+margin,delta=a.center[k]-b.center[k]
    if(delta>range&&delta+motion[k]>range||delta< -range&&delta+motion[k]< -range)return false
  }
  return true
}
// Supporting point of a finite convex shape along a unit-length direction.
export function support(s:Solid,n:Vector3){
  if(s.kind==='hull'){
    let best=-Infinity,p=zero
    for(const v of s.points!){
      const d=dot(v,n)
      if(d>best){best=d;p=v}
    }
    return plus(s.center,p)
  }
  if(s.kind==='box'){
    const q=s.basis.inverseTransform(n),h=s.half
    return plus(s.center,s.basis.transform(new Vector3(h.x*sign(q.x),h.y*sign(q.y),h.z*sign(q.z))))
  }
  const end=at(s.center,s.basis.y,s.half.y*sign(dot(n,s.basis.y)))
  return at(end,s.kind==='cylinder'?normalized(slide(n,s.basis.y)):n,s.radius)
}
function radiusOn(s:Solid,n:Vector3){
  if(s.kind==='capsule')return Math.abs(dot(s.basis.y,n))*s.half.y+s.radius
  const {x,y,z}=s.basis,h=s.half
  return Math.abs(dot(x,n))*h.x+Math.abs(dot(y,n))*h.y+Math.abs(dot(z,n))*h.z
}
const clampBox=(v:Vector3,h:Vector3)=>new Vector3(clamp(v.x,-h.x,h.x),clamp(v.y,-h.y,h.y),clamp(v.z,-h.z,h.z))
function closestOnBox(box:Solid,worldPoint:Vector3){
  return plus(box.center,box.basis.transform(clampBox(box.basis.inverseTransform(minus(worldPoint,box.center)),box.half)))
}
// Separating axes for a pair of oriented boxes. Also supplies a stable
// recovery normal if a capsule's spine is already inside a box.
function boxSeparation(a:Solid,b:Solid):Contact{
  const d=minus(a.center,b.center),aa=a.kind==='box'?[a.basis.x,a.basis.y,a.basis.z]:[a.basis.y]
  const bb=[b.basis.x,b.basis.y,b.basis.z]
  let gap=-Infinity,normal=up
  function inspect(n:Vector3){
    const dist=dot(d,n),g=Math.abs(dist)-radiusOn(a,n)-radiusOn(b,n)
    if(g>gap+epsilon){gap=g;normal=dist>=0?n:neg(n)}
  }
  for(const n of bb)inspect(n)
  if(a.kind==='box')for(const n of aa)inspect(n)
  for(const x of aa)for(const y of bb){
    const n=cross(x,y),l=length(n)
    if(l>1e-5)inspect(times(n,1/l))
  }
  const p=closestOnBox(b,at(support(a,neg(normal)),normal,-gap))
  return {gap,normal,point:p}
}
function spine(s:Solid):[Vector3,Vector3]{
  const d=times(s.basis.y,s.half.y)
  return [minus(s.center,d),times(d,2)]
}
// Closest points on two finite line segments, including point/segment and
// parallel cases. Returned parameters are clamped together at each endpoint.
export function segmentPair(a:Vector3,u:Vector3,b:Vector3,v:Vector3){
  const r=minus(a,b),aa=dot(u,u),bb=dot(v,v),ab=dot(u,v),au=dot(u,r),bv=dot(v,r)
  const det=aa*bb-ab*ab
  let s=det>1e-12?clamp((ab*bv-bb*au)/det):0
  const t=bb?clamp((ab*s+bv)/bb):0
  s=aa?clamp((ab*t-au)/aa):0
  return [at(a,u,s),at(b,v,t)]
}
function capsules(a:Solid,b:Solid):Contact{
  const [p,q]=segmentPair(...spine(a),...spine(b))
  const d=minus(p,q),l=length(d)
  let n=l>epsilon?times(d,1/l):normalized(cross(a.basis.y,b.basis.y))
  if(!length(n))n=a.basis.x
  return {gap:l-a.radius-b.radius,normal:n,point:at(q,n,b.radius)}
}
function capsuleBox(a:Solid,b:Solid):Contact{
  const [start,delta]=spine(a)
  const p=b.basis.inverseTransform(minus(start,b.center)),v=b.basis.inverseTransform(delta),h=b.half
  let pt=p,closest=clampBox(p,h),dist=length(minus(pt,closest))
  if(a.half.y){
    // Squared distance to a box is a piecewise quadratic along the spine.
    // Each plane crossing changes the active set of terms in that quadratic.
    const cuts=[0,1]
    for(const k of coords)if(v[k])for(const edge of [-h[k],h[k]]){
      const t=(edge-p[k])/v[k]
      if(t>0&&t<1)cuts.push(t)
    }
    cuts.sort((x,y)=>x-y)
    for(let i=1;i<cuts.length;i++){
      const lo=cuts[i-1],hi=cuts[i],mid=(lo+hi)/2
      let num=0,den=0
      for(const k of coords){
        const c=p[k]+v[k]*mid
        if(Math.abs(c)>h[k]){
          num+=(Math.sign(c)*h[k]-p[k])*v[k]
          den+=v[k]*v[k]
        }
      }
      const q=at(p,v,den?clamp(num/den,lo,hi):mid),r=clampBox(q,h),l=length(minus(q,r))
      if(l<dist){pt=q;closest=r;dist=l}
    }
  }
  if(dist<epsilon)return boxSeparation(a,b)
  return {gap:dist-a.radius,normal:b.basis.transform(times(minus(pt,closest),1/dist)),
    point:plus(b.center,b.basis.transform(closest))}
}
function reverse(c:Contact){
  return {gap:c.gap,normal:neg(c.normal),point:at(c.point,c.normal,c.gap)}
}
function planeDistance(a:Solid,b:Solid){
  const normal=b.basis.y,p=support(a,neg(normal)),gap=dot(minus(p,b.center),normal)
  return {normal,gap,point:at(p,normal,-gap)}
}
function sphereCylinder(a:Solid,b:Solid):Contact{
  const p=minus(a.center,b.center),y=dot(p,b.basis.y),flat=at(p,b.basis.y,-y)
  const l=length(flat),side=l-b.radius,cap=Math.abs(y)-b.half.y
  const radial=l>epsilon?times(flat,1/l):b.basis.x,vertical=y<0?neg(b.basis.y):b.basis.y
  const corner=side>0&&cap>0
  const n=corner?normalized(plus(times(radial,side),times(vertical,cap))):side>cap?radial:vertical
  const distance=corner?Math.hypot(side,cap):Math.max(side,cap)
  return {gap:distance-a.radius,normal:n,point:at(a.center,n,-distance)}
}
export function separation(a:Solid,b:Solid):Contact{
  if(typeof GDMINI_SPATIAL_CONCAVE==='undefined'||GDMINI_SPATIAL_CONCAVE){
    if(b.mesh)return b.mesh.contact(a)
    if(a.mesh)return reverse(a.mesh.contact(b))
  }
  if(b.kind==='plane')return planeDistance(a,b)
  if(a.kind==='plane')return reverse(planeDistance(b,a))
  if(a.kind==='capsule'){
    if(b.kind==='capsule')return capsules(a,b)
    if(b.kind==='box')return capsuleBox(a,b)
    if(b.kind==='cylinder'&&!a.half.y)return sphereCylinder(a,b)
  }
  if(a.kind==='box'){
    if(b.kind==='box')return boxSeparation(a,b)
    if(b.kind==='capsule')return reverse(capsuleBox(b,a))
  }
  if(a.kind==='cylinder'&&b.kind==='capsule'&&!b.half.y)return reverse(sphereCylinder(b,a))
  return convexDistance(a,b,support)
}

// Conservative advancement uses the current supporting plane as a lower
// bound on the time of impact. No subdivision proportional to motion length
// is needed, even if the collider is thinner than a single physics step.
export function sweep(a:Solid,b:Solid,motion:Vector3,margin=0,initial=false):Hit|null{
  if(!nearby(a,b,motion,margin+epsilon))return null
  if(typeof GDMINI_SPATIAL_CONCAVE==='undefined'||GDMINI_SPATIAL_CONCAVE){
    if(a.mesh)throw Error('ConcavePolygonShape3D is only supported as a static collision target')
    if(b.mesh)return b.mesh.sweep(a,motion,margin,initial)
  }
  let t=0
  const current={...a}
  for(let i=0;i<32;i++){
    const c=separation(current,b),closing=-dot(motion,c.normal),gap=c.gap-margin
    if(gap<=epsilon){
      if(t===0&&!initial&&closing<=epsilon)return null
      return {...c,fraction:t}
    }
    if(closing<=epsilon)return null
    const next=t+gap/closing
    if(next>1+epsilon)return null
    if(next===t||t===1)return null
    t=Math.min(1,next)
    current.center=at(a.center,motion,t)
  }
  return null
}
function rayBox(s:Solid,from:Vector3,d:Vector3):number[]{
  const p=components(from),v=components(d),h=components(s.half)
  let start=-Infinity,end=Infinity,face=-1
  for(let i=0;i<3;i++){
    if(!v[i]){
      if(Math.abs(p[i])>h[i])return []
      continue
    }
    const enter=(-Math.sign(v[i])*h[i]-p[i])/v[i],exit=(Math.sign(v[i])*h[i]-p[i])/v[i]
    if(enter>start){start=enter;face=i}
    end=Math.min(end,exit)
    if(end<start)return []
  }
  return start>=0&&start<=1?[start,face]:[]
}
export function ray(s:Solid,from:Vector3,to:Vector3,inside=false,backfaces=true):Hit|null{
  if((typeof GDMINI_SPATIAL_CONCAVE==='undefined'||GDMINI_SPATIAL_CONCAVE)&&s.mesh)return s.mesh.ray(from,to,backfaces)
  const motion=minus(to,from)
  if(s.kind==='plane'){
    const n=s.basis.y,den=dot(n,motion)
    if(den>=0)return null
    const t=dot(n,minus(s.center,from))/den
    return t>=0&&t<=1?{gap:0,normal:n,fraction:t,point:at(from,motion,t)}:null
  }
  const origin=point(from)
  if(!nearby(origin,s,motion))return null
  if(separation(origin,s).gap< -epsilon)return inside?{fraction:0,normal:zero,gap:0,point:from}:null
  if(s.kind==='hull')return sweep(origin,s,motion)
  const p=s.basis.inverseTransform(minus(from,s.center)),v=s.basis.inverseTransform(motion)
  const hit=(t:number,n:Vector3)=>({fraction:t,normal:s.basis.transform(n),gap:0,point:at(from,motion,t)})
  if(s.kind==='box'){
    const [t,i]=rayBox(s,p,v)
    return i>=0?hit(t,times(axes[i],-Math.sign(v[coords[i]]))):null
  }
  const h=s.half.y,r=s.radius
  let best=Infinity,normal=zero
  function curved(q:Vector3,d:Vector3,side:number){
    const a=dot(d,d),b=dot(q,d),c=dot(q,q)-r*r,disc=b*b-a*c
    if(!a||disc<0)return
    const t=(-b-Math.sqrt(disc))/a
    if(t<0||t>1||t>=best)return
    const y=p.y+v.y*t
    if(side?y*side<h:Math.abs(y)>h)return
    best=t;normal=normalized(at(q,d,t))
  }
  if(h)curved(new Vector3(p.x,0,p.z),new Vector3(v.x,0,v.z),0)
  for(const side of [-1,1]){
    if(s.kind==='capsule')curved(at(p,up,-side*h),v,side)
    else if(v.y*side<0){
      const t=(side*h-p.y)/v.y
      if(t>=0&&t<=1&&t<best&&(p.x+t*v.x)**2+(p.z+t*v.z)**2<=r*r){
        best=t;normal=times(up,side)
      }
    }
  }
  return best===Infinity?null:hit(best,normal)
}
