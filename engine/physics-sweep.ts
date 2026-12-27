// A box, polygon, segment, circle or capsule is a convex core with a uniform
// radius. Translating it sweeps the hull of the start and end cores. Keep this
// geometry independent of the selected broad phase, including for Shape2D's
// stand-alone queries which have no tree or motion provider.
import {Vector2} from './value.js'
import type {Boundary2D,HalfSpace2D} from './overlap.js'
declare const GDMINI_WORLD_BOUNDARY:boolean
declare const GDMINI_SEPARATION_RAY:boolean

export type Core={points:Vector2[],radius:number,plane?:HalfSpace2D,separation?:boolean,initial?:Boundary2D}
export type Pair={a:Vector2,b:Vector2,normal:Vector2,depth:number}
const zero=/* @__PURE__ */ new Vector2()
const dot=(a:Vector2,b:Vector2)=>a.x*b.x+a.y*b.y
const eps=1e-6

export function hull(input:Vector2[]){
  const points=input.slice().sort((a,b)=>a.x-b.x||a.y-b.y)
    .filter((p,i,sorted)=>!i||!p.equals(sorted[i-1]))
  if(points.length<3)return points
  function chain(order:Vector2[]){
    const out:Vector2[]=[]
    for(const p of order){
      while(out.length>=2){
        const b=out[out.length-1],a=out[out.length-2]
        if((b.x-a.x)*(p.y-a.y)>(b.y-a.y)*(p.x-a.x))break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return chain(points).concat(chain(points.reverse()))
}

export function core(box:Boundary2D,motion=zero,margin=0):Core{
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&'separation' in box&&box.separation){
    const [start,tip]=box.points
    const end=tip.plus(box.separation.axis.times(margin))
    const dir=end.minus(start).normalized(),extension=Math.max(0,dot(motion,dir))
    return {points:[start,end.plus(dir.times(extension))],radius:0,separation:box.separation.slide}
  }
  if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&'plane' in box&&box.plane){
    const {normal,distance}=box.plane
    return {points:[],radius:0,plane:{normal,distance:distance+Math.max(0,dot(normal,motion))+margin}}
  }
  let points:Vector2[],radius=margin
  if('radius' in box){
    points=[new Vector2(box.x,box.y)]
    radius+=box.radius
  }else if('points' in box){
    points=box.points
    radius+=box.round??0
  }else{
    const {x,y,ux,uy,vx,vy}=box
    points=[new Vector2(x-ux-vx,y-uy-vy),new Vector2(x+ux-vx,y+uy-vy),
      new Vector2(x+ux+vx,y+uy+vy),new Vector2(x-ux+vx,y-uy+vy)]
  }
  if(motion.x||motion.y)points=points.concat(points.map(v=>v.plus(motion)))
  const result:Core={points:hull(points),radius}
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&(margin||motion.x||motion.y))
    result.initial=box
  return result
}

function project(points:Vector2[],axis:Vector2){
  let min=Infinity,max=-Infinity
  for(const p of points){
    const x=dot(axis,p)
    min=Math.min(x,min);max=Math.max(x,max)
  }
  return {min,max}
}

// Clip the two support features to the common interval along their tangent.
function support(points:Vector2[],n:Vector2,t:Vector2,d:number){
  let min=Infinity,max=-Infinity
  const tolerance=Math.max(eps,Math.abs(d)*2e-7)
  for(const p of points){
    if(Math.abs(dot(n,p)-d)>tolerance)continue
    const u=dot(t,p)
    min=Math.min(u,min);max=Math.max(u,max)
  }
  return {min,max}
}
function planePairs(shape:Core,{normal:n,distance}:HalfSpace2D,swap:boolean):Pair[]{
  const lo=project(shape.points,n).min,depth=distance+shape.radius-lo
  if(depth<=0)return []
  const tangent=new Vector2(n.y,-n.x)
  const {min,max}=support(shape.points,n,tangent,lo)
  function hit(along:number){
    const side=tangent.times(along)
    const p=side.plus(n.times(lo-shape.radius)),q=side.plus(n.times(distance))
    return swap?{a:q,b:p,normal:n.times(-1),depth}:{a:p,b:q,normal:n,depth}
  }
  return max-min<=eps?[hit(min)]:[hit(min),hit(max)]
}
// The separating probe extends along its local Y axis. Tangential motion and
// motion of the other shape do not lengthen the probe. Slope sliding rotates
// the displacement into the surface normal without changing its magnitude.
function probePair(probe:Core,other:Core,swap:boolean):Pair[]{
  const [start,tip]=probe.points,delta=tip.minus(start)
  const shape=other.initial?core(other.initial):other
  const hit=rayIn(shape,start,delta)
  if(!hit||dot(hit.normal,delta)>-1e-5||(!hit.fraction&&!shape.radius))return []
  const depth=tip.minus(hit.point).length(),normal=probe.separation?hit.normal:delta.normalized().times(-1)
  const surface=probe.separation?tip.plus(normal.times(depth)):hit.point
  return [swap?{a:surface,b:tip,normal:normal.times(-1),depth}:{a:tip,b:surface,normal,depth}]
}
export function pairs(a:Core,b:Core):Pair[]{
  if(typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY){
    if(a.plane)return b.plane?[]:planePairs(b,a.plane,true)
    if(b.plane)return planePairs(a,b.plane,false)
  }
  if(typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY){
    if(a.separation!==undefined)return b.separation===undefined?probePair(a,b,false):[]
    if(b.separation!==undefined)return probePair(b,a,true)
  }
  let depth=Infinity,n=zero
  function test(axis:Vector2){
    if(!axis.x&&!axis.y)return true
    const u=project(a.points,axis),v=project(b.points,axis)
    const left=u.max-v.min+a.radius+b.radius,right=v.max-u.min+a.radius+b.radius
    if(left< -eps||right< -eps)return false
    if(Math.min(left,right)<depth-eps){
      depth=Math.max(0,Math.min(left,right))
      n=left<right?axis.times(-1):axis
    }
    return true
  }
  for(const shape of [a,b]){
    const pts=shape.points
    if(pts.length<2)continue
    for(let i=0;i<pts.length;i++){
      const p=pts[i],q=pts[(i+1)%pts.length]
      if(!test(new Vector2(p.y-q.y,q.x-p.x).normalized()))return []
    }
  }
  // For rounded corners the separating axis can also pass through two
  // vertices. Only the nearest vertex for each rounded endpoint can win.
  for(const [shape,other] of [[a,b],[b,a]]){
    if(!shape.radius)continue
    for(const p of shape.points){
      let nearest=Infinity,closest=p
      for(const q of other.points){
        const d=(p.x-q.x)**2+(p.y-q.y)**2
        if(d<nearest){nearest=d;closest=q}
      }
      if(!test(p.minus(closest).normalized()))return []
    }
  }
  if(depth===Infinity&&!test(new Vector2(1,0)))return []
  const t=new Vector2(n.y,-n.x)
  const lo=project(a.points,n).min,hi=project(b.points,n).max
  const u=support(a.points,n,t,lo),v=support(b.points,n,t,hi)
  const start=Math.max(u.min,v.min),end=Math.min(u.max,v.max)
  function contact(s:number):Pair{
    const tangent=t.times(s)
    return {a:tangent.plus(n.times(lo-a.radius)),b:tangent.plus(n.times(hi+b.radius)),normal:n,depth}
  }
  if(end-start<=eps)return [contact((start+end)*.5)]
  return [contact(start),contact(end)]
}

export function rayIn(shape:Core,origin:Vector2,delta:Vector2){
  if((typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY)&&shape.separation!==undefined)return null
  const {points,radius}=shape,len=dot(delta,delta)
  if(!len)return null
  if((typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY)&&shape.plane){
    const {normal,distance}=shape.plane,den=dot(normal,delta)
    if(Math.abs(den)<=1e-5)return null
    const t=(distance-dot(normal,origin))/den
    if(t<0||t>1)return null
    return {fraction:t,point:origin.plus(delta.times(t)),normal}
  }
  let fraction=Infinity,normal=zero
  // A rounded polygon is the union of its core, the extruded edge strips
  // and a disk around each vertex. The first front-facing crossing wins.
  for(let i=0;i<points.length;i++){
    const p=points[i],v=origin.minus(p)
    if(radius>0){
      const b=dot(delta,v),c=dot(v,v)-radius*radius
      const discr=b*b-len*c
      if(discr>=0){
        const t=(-b-Math.sqrt(discr))/len
        if(t>=-eps&&t<=1+eps&&t<fraction){
          fraction=Math.max(0,Math.min(1,t))
          normal=v.plus(delta.times(fraction)).normalized()
        }
      }
    }
    if(points.length===1)continue
    const d=points[(i+1)%points.length].minus(p)
    const n=new Vector2(d.y,-d.x).normalized(),den=dot(delta,n)
    if(den>=-eps)continue
    const t=(radius-dot(n,v))/den
    if(t< -eps||t>1+eps||t>=fraction)continue
    const along=dot(d,v)+t*dot(d,delta)
    if(along< -eps||along>dot(d,d)+eps)continue
    fraction=Math.max(0,Math.min(1,t))
    normal=n
  }
  return fraction===Infinity?null:{fraction,normal,point:origin.plus(delta.times(fraction))}
}

function difference(a:Vector2[],b:Vector2[]){
  // Typical game shapes have one to four vertices. Merge edge directions
  // for detailed polygons to avoid a quadratic temporary vertex cloud.
  if(a.length*b.length<=128)return hull(b.flatMap(p=>a.map(q=>p.minus(q))))
  const low=(p:Vector2,q:Vector2)=>p.y<q.y||p.y===q.y&&p.x<q.x?p:q
  const negated=a.map(p=>p.times(-1))
  let point=b.reduce(low).plus(negated.reduce(low))
  const sides=[b,negated].flatMap(pts=>pts.map((p,i)=>{
    const edge=pts[(i+1)%pts.length].minus(p)
    const angle=Math.atan2(edge.y,edge.x)
    return {edge,angle:angle<0?angle+2*Math.PI:angle}
  })).sort((u,v)=>u.angle-v.angle)
  return hull(sides.map(({edge})=>{
    const p=point
    point=point.plus(edge)
    return p
  }))
}

export function sweep(a:Core,b:Core,motion:Vector2){
  if(!motion.x&&!motion.y||pairs(a,b).length)return null
  if(typeof GDMINI_WORLD_BOUNDARY==='undefined'||GDMINI_WORLD_BOUNDARY){
    const plane=a.plane??b.plane
    if(plane){
      if(a.plane&&b.plane)return null
      const other=a.plane?b:a,n=plane.normal,normal=a.plane?n.times(-1):n
      const closure=-dot(motion,normal),gap=project(other.points,n).min-other.radius-plane.distance
      if(closure<=0||gap>=closure)return null
      const fraction=Math.max(0,gap/closure)
      return {fraction,point:motion.times(fraction),normal}
    }
  }
  if(typeof GDMINI_SEPARATION_RAY==='undefined'||GDMINI_SEPARATION_RAY){
    if(b.separation!==undefined)return null
    if(a.separation!==undefined){
      const [start,tip]=a.points,delta=tip.minus(start),dir=delta.normalized(),advance=dot(dir,motion)
      if(advance<=0)return null
      const extended=tip.plus(dir.times(advance))
      const hit=probePair({points:[start,extended],radius:0,separation:a.separation},b,false)[0]
      if(!hit)return null
      const fraction=Math.max(0,1-hit.depth/advance)
      return {fraction,point:motion.times(fraction),normal:hit.normal}
    }
  }
  const shape={points:difference(a.points,b.points),radius:a.radius+b.radius}
  return rayIn(shape,zero,motion)
}

// GodotPhysics2D exposes the interval after eight adaptive subdivisions.
// Bias the search toward an endpoint while all samples so far are on
// the same side of the collision.
export function bracket(fraction:number,strict=false){
  let safe=0,unsafe=1,ratio=.5
  for(let i=0;i<8;i++){
    const t=safe+(unsafe-safe)*ratio
    if(strict?t>fraction+1e-7:t+1e-7>=fraction){
      unsafe=t
      ratio=i&&safe===0?.25:.5
    }else{
      safe=t
      ratio=i&&unsafe===1?.75:.5
    }
  }
  return {safe,unsafe}
}
