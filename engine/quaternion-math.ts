// The Variant methods use single-precision real_t, including the dot product
// passed into acos. Rounding after acos is too late for nearly equal rotations.
import {Quaternion,Vector3} from './value.js'
import {nearReal} from './vector-math.js'
import {Basis,basisEuler,cross,dot,length,normalized,perpendicular,plus,times,
  qdot,qinverse,qmul,qnormalized,qscale,qslerp} from './space-math.js'

const f=Math.fround
const acos=(v:number)=>f(Math.acos(Math.max(-1,Math.min(1,v))))
export function quaternionAxisAngle(axis:Vector3,angle:number){
  const d=length(axis),a=f(angle)*.5
  if(!d)return new Quaternion()
  const v=times(axis,f(f(Math.sin(a))/d))
  return new Quaternion(v.x,v.y,v.z,Math.cos(a))
}
export function quaternionArc(from:Vector3,to:Vector3){
  const a=normalized(from),b=normalized(to),d=dot(a,b)
  if(Math.abs(d)>f(.99999975)){
    if(d>0)return new Quaternion()
    const v=perpendicular(a)
    return qnormalized(new Quaternion(v.x,v.y,v.z,0))
  }
  const s=f(Math.sqrt(f(1+d)*2)),v=times(cross(a,b),f(1/s))
  return qnormalized(new Quaternion(v.x,v.y,v.z,s*.5))
}
export function quaternionLengthSquared(a:Quaternion){return qdot(a,a)}
export function quaternionLength(a:Quaternion){return f(Math.sqrt(qdot(a,a)))}
export function quaternionNormalized(a:Quaternion){return qscale(a,f(1/quaternionLength(a)))}
export function quaternionIsNormalized(a:Quaternion){return Math.abs(f(qdot(a,a)-1))<f(.001)}
export function quaternionIsEqual(a:Quaternion,b:Quaternion){
  return nearReal(a.x,b.x)&&nearReal(a.y,b.y)&&nearReal(a.z,b.z)&&nearReal(a.w,b.w)
}
export function quaternionIsFinite(a:Quaternion){return [a.x,a.y,a.z,a.w].every(Number.isFinite)}
export function quaternionAngleTo(a:Quaternion,b:Quaternion){const d=qdot(a,b);return acos(f(f(d*d)*2-1))}
export function quaternionAngle(a:Quaternion){return 2*acos(a.w)}
export function quaternionAxis({x,y,z,w}:Quaternion){
  const v=new Vector3(x,y,z)
  return Math.abs(w)>1-1e-5?v:times(v,f(1/f(Math.sqrt(f(1-f(w*w))))))
}
export function quaternionEuler(a:Quaternion,order=2){return basisEuler(Basis.fromQuaternion(a),order)}
export function quaternionLog(a:Quaternion){
  if(Math.abs(a.w)>1-1e-5)return new Quaternion(2*a.x,2*a.y,2*a.z,0)
  const v=times(quaternionAxis(a),quaternionAngle(a))
  return new Quaternion(v.x,v.y,v.z,0)
}
export function quaternionExp(a:Quaternion){
  const v=new Vector3(a.x,a.y,a.z),angle=length(v)
  return angle<1e-5||!Number.isFinite(angle)?new Quaternion():quaternionAxisAngle(normalized(v),angle)
}
export function quaternionSlerpNI(a:Quaternion,b:Quaternion,t:number){return qslerp(a,b,t,false)}
export function quaternionNegative(a:Quaternion){return qscale(a,-1)}
export function quaternionAdd(a:Quaternion,b:Quaternion){
  return new Quaternion(a.x+b.x,a.y+b.y,a.z+b.z,a.w+b.w)
}
export function quaternionSubtract(a:Quaternion,b:Quaternion){
  return new Quaternion(a.x-b.x,a.y-b.y,a.z-b.z,a.w-b.w)
}
export function quaternionDivide(a:Quaternion,k:number){return qscale(a,f(1/f(k)))}
export function quaternionVector(a:Quaternion,v:Vector3){
  const u=new Vector3(a.x,a.y,a.z),uv=cross(u,v)
  return plus(v,times(plus(times(uv,a.w),cross(u,uv)),2))
}
export function vectorQuaternion(v:Vector3,a:Quaternion){return quaternionVector(qinverse(a),v)}
export function quaternionWithComponent(a:Quaternion,key:number|string,value:number){
  const i=typeof key==='number'?key:key.length===1?'xyzw'.indexOf(key):-1
  if(!Number.isInteger(i)||i<0||i>3)throw RangeError('Invalid Quaternion component')
  if(typeof value!=='number')throw TypeError('Expected a numeric Quaternion component')
  return new Quaternion(i===0?value:a.x,i===1?value:a.y,i===2?value:a.z,i===3?value:a.w)
}
