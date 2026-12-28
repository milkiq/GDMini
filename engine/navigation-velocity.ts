// Reciprocal velocity obstacles for discs. Each neighbor contributes a
// half-plane in velocity space. The closest feasible velocity is found by
// clipping each violated boundary against the speed disc and earlier planes.
import {Vector2,vectorDot as dot,vectorLengthSquared as squared,vectorLimitLength} from './value.js'

export interface MovingDisc {
  position:Vector2
  current:Vector2
  preferred:Vector2
  layers:number
  mask:number
  priority:number
  neighbors:number
  distance:number
  horizon:number
  walls:number
  radius:number
  speed:number
  vertices:Vector2[]
}
type Plane={normal:Vector2;limit:number}
const f=Math.fround
function perpendicular(v:Vector2){return new Vector2(-v.y,v.x)}
function neighbor(a:MovingDisc,b:MovingDisc,dt:number):Plane|undefined{
  const offset=b.position.minus(a.position),distance=squared(offset)
  const radius=f(a.radius+b.radius),overlap=distance<=f(radius*radius)
  const interval=overlap?dt:a.horizon
  if(interval<=0)return
  const relative=a.current.minus(b.current),inverse=f(1/interval)
  const diff=relative.minus(offset.times(inverse))
  const projection=dot(diff,offset)
  if(overlap||projection<0&&projection*projection>radius*radius*squared(diff)){
    const length=diff.length()
    const normal=length?diff.normalized():distance?offset.normalized().times(-1):new Vector2(1,0)
    return {normal,limit:f(dot(normal,a.current)+.5*f(f(radius*inverse)-length))}
  }
  const side=dot(perpendicular(offset),diff)>0?1:-1
  const tangent=f(Math.sqrt(Math.max(0,distance-radius*radius)))*side
  const normal=perpendicular(offset).times(tangent).minus(offset.times(radius)).times(1/distance)
  return {normal,limit:f(dot(normal,a.current)-.5*dot(relative,normal))}
}

function walls(a:MovingDisc,b:MovingDisc,planes:Plane[]){
  const points=b.vertices,relative=a.position.minus(b.position)
  const range=f(a.walls*a.speed+a.radius)
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const edge=points[i].minus(points[j]),toAgent=relative.minus(points[j]),length=squared(edge)
    if(!length||dot(perpendicular(edge),toAgent)>=0)continue
    const ratio=Math.max(0,Math.min(1,dot(toAgent,edge)/length))
    const separation=toAgent.minus(edge.times(ratio)),distance=separation.length()
    if(distance>=range||!distance)continue
    // A contacting edge permits sliding. More distant edges constrain only
    // velocities that would reach the obstacle within the chosen horizon.
    const limit=distance<=a.radius?0:f((a.radius-distance)/a.walls)
    planes.push({normal:separation.normalized(),limit})
  }
}

function project(preferred:Vector2,speed:number,planes:Plane[],hard:number,slack:number){
  let best=vectorLimitLength(preferred,speed)
  for(let i=0;i<planes.length;i++){
    const {normal,limit}=planes[i],value=limit-(i<hard?0:slack)
    if(dot(normal,best)>=value)continue
    if(value>speed)return
    const center=normal.times(value),axis=perpendicular(normal)
    let max=Math.sqrt(Math.max(0,speed*speed-value*value)),min=-max
    for(let j=0;j<i;j++){
      const earlier=planes[j],slope=dot(earlier.normal,axis)
      const delta=earlier.limit-(j<hard?0:slack)-dot(earlier.normal,center)
      if(Math.abs(slope)<1e-6){if(delta>1e-5)return}
      else if(slope>0)min=Math.max(min,delta/slope)
      else max=Math.min(max,delta/slope)
      if(min>max)return
    }
    best=center.plus(axis.times(Math.max(min,Math.min(max,dot(axis,preferred)))))
  }
  return best
}

export function safeVelocity(a:MovingDisc,active:MovingDisc[],dt:number){
  if(a.speed<=0)return new Vector2()
  if(!a.mask)return vectorLimitLength(a.preferred,a.speed)
  const planes:Plane[]=[],nearby:{body:MovingDisc;distance:number}[]=[]
  const range=a.distance*a.distance
  for(const b of active){
    if(a===b||!(a.mask&b.layers))continue
    if(b.vertices.length>=2)walls(a,b,planes)
    if(a.neighbors===0||a.priority>b.priority)continue
    const distance=squared(a.position.minus(b.position))
    if(distance>=range)continue
    let index=nearby.length
    while(index&&nearby[index-1].distance>distance)index--
    if(index<a.neighbors){
      nearby.splice(index,0,{body:b,distance})
      if(nearby.length>a.neighbors)nearby.pop()
    }
  }
  const hard=planes.length
  for(const {body} of nearby){
    const constraint=neighbor(a,body,dt)
    if(constraint)planes.push(constraint)
  }
  const feasible=project(a.preferred,a.speed,planes,hard,0)
  if(feasible)return vectorLimitLength(feasible,a.speed)
  // Overlapping agents may have incompatible constraints. Minimize the
  // worst violation without weakening static edges or exceeding max_speed.
  let low=0,high=a.speed,result=new Vector2()
  for(const p of planes)high=Math.max(high,p.limit+a.speed)
  for(let k=0;k<24;k++){
    const mid=(low+high)/2,trial=project(a.preferred,a.speed,planes,hard,mid)
    if(trial){result=trial;high=mid}else low=mid
  }
  return vectorLimitLength(result,a.speed)
}
