// Optional Variant queries. Keep mesh bounds and physics independent of
// script-only ray tests, axis helpers and merging operations.
import {Vector3} from './value.js'
import {AABB,Plane,back,minus,plus,right,times,up} from './space-math.js'

const f=Math.fround
const xyz=['x','y','z'] as const
function min(a:Vector3,b:Vector3){return new Vector3(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.min(a.z,b.z))}
function max(a:Vector3,b:Vector3){return new Vector3(Math.max(a.x,b.x),Math.max(a.y,b.y),Math.max(a.z,b.z))}
export function boxAbs(a:AABB){
  const {x,y,z}=a.size
  return new AABB(plus(a.position,min(a.size,new Vector3())),new Vector3(Math.abs(x),Math.abs(y),Math.abs(z)))
}
export function boxVolume({size:s}:AABB){return f(f(s.x*s.y)*s.z)}
export function boxHasVolume({size:s}:AABB){return s.x>0&&s.y>0&&s.z>0}
export function boxHasSurface({size:s}:AABB){return s.x>0||s.y>0||s.z>0}
export function boxIntersects(a:AABB,b:AABB){
  const end=a.end,other=b.end
  return xyz.every(k=>a.position[k]<other[k]&&end[k]>b.position[k])
}
export function boxEncloses(a:AABB,b:AABB){
  const end=a.end,other=b.end
  return xyz.every(k=>a.position[k]<=b.position[k]&&end[k]>=other[k])
}
export function boxIntersection(a:AABB,b:AABB){
  const start=max(a.position,b.position),end=min(a.end,b.end)
  // Touching faces have a real position and zero extent, even though
  // intersects() requires strict overlap.
  return xyz.some(k=>start[k]>end[k])?new AABB():new AABB(start,minus(end,start))
}
export function boxMerge(a:AABB,b:AABB){
  const start=min(a.position,b.position)
  return new AABB(start,minus(max(a.end,b.end),start))
}
export function boxExpand(a:AABB,p:Vector3){
  const start=min(a.position,p)
  return new AABB(start,minus(max(a.end,p),start))
}
export function boxGrow(a:AABB,by:number){
  const v=new Vector3(by,by,by)
  return new AABB(minus(a.position,v),plus(a.size,times(v,2)))
}
export function boxSupport(a:AABB,d:Vector3){
  const p=a.position,e=a.end
  return new Vector3(d.x>0?e.x:p.x,d.y>0?e.y:p.y,d.z>0?e.z:p.z)
}
export function boxIntersectsPlane(a:AABB,p:Plane){
  // A point exactly on the plane belongs to the non-positive side.
  return p.is_point_over(boxSupport(a,p.normal))&&!p.is_point_over(boxSupport(a,times(p.normal,-1)))
}
export function boxEndpoint(a:AABB,index:number){
  if(!Number.isInteger(index)||index<0||index>7)throw RangeError('AABB endpoint out of range')
  const p=a.position,e=a.end
  return new Vector3(index&4?e.x:p.x,index&2?e.y:p.y,index&1?e.z:p.z)
}
export function boxLongestSize({size:s}:AABB){return Math.max(s.x,s.y,s.z)}
export function boxShortestSize({size:s}:AABB){return Math.min(s.x,s.y,s.z)}
function firstAxis(s:Vector3,value:number){return s.x===value?0:s.y===value?1:2}
export function boxLongestIndex(a:AABB){return firstAxis(a.size,boxLongestSize(a))}
export function boxShortestIndex(a:AABB){return firstAxis(a.size,boxShortestSize(a))}
export function boxLongestAxis(a:AABB){return [right,up,back][boxLongestIndex(a)]}
export function boxShortestAxis(a:AABB){return [right,up,back][boxShortestIndex(a)]}

function clip(a:AABB,from:Vector3,dir:Vector3,segment:boolean){
  const start=a.position,end=a.end
  let enter=0,exit=segment?1:1e20,axis=-1
  for(let i=0;i<3;i++){
    const k=xyz[i],p=from[k],v=dir[k]
    if(v===0){
      if(p<start[k]||p>end[k])return null
      continue
    }
    const lo=f(f((v>0?start[k]:end[k])-p)/v),hi=f(f((v>0?end[k]:start[k])-p)/v)
    if(lo>=enter){axis=i;enter=lo}
    exit=Math.min(exit,hi)
    if(enter>exit)return null
  }
  if(enter===0)return from
  const hit=plus(from,times(dir,enter))
  if(segment)return hit
  // find_intersects_ray pins the entering coordinate to its exact face.
  const k=xyz[axis],edge=dir[k]>0?start[k]:end[k]
  return new Vector3(axis===0?edge:hit.x,axis===1?edge:hit.y,axis===2?edge:hit.z)
}
export function boxRay(a:AABB,from:Vector3,direction:Vector3){return clip(a,from,direction,false)}
export function boxSegment(a:AABB,from:Vector3,to:Vector3){return clip(a,from,minus(to,from),true)}
