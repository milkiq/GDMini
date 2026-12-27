import {Quaternion} from './value.js'
import {cubic_interpolate,cubic_interpolate_in_time} from './game-math.js'
import {Basis,qdot,qinverse,qmul,qnormalized,qslerp} from './space-math.js'
import {quaternionExp,quaternionLog,quaternionNegative} from './quaternion-math.js'

// Godot 4.8 interpolates the three log coordinates relative to a shared
// moving frame. Align all four signs before picking that frame.
function cubic(a:Quaternion,b:Quaternion,prev:Quaternion,next:Quaternion,t:number,
               times?:[number,number,number]){
  const canonical=(q:Quaternion)=>Basis.fromQuaternion(q).get_rotation_quaternion()
  const negative=(x:number)=>x<0||Object.is(x,-0)
  a=canonical(a);b=canonical(b);prev=canonical(prev);next=canonical(next)
  if(negative(qdot(a,prev)))prev=quaternionNegative(prev)
  const flip=negative(qdot(a,b))
  if(flip)b=quaternionNegative(b)
  if(flip?qdot(b,next)<=0:negative(qdot(b,next)))next=quaternionNegative(next)
  t=Math.fround(t)
  const frame=qnormalized(qslerp(a,b,t)),inv=qinverse(frame)
  const [start,end,left,right]=[a,b,prev,next].map(q=>quaternionLog(qmul(inv,q)))
  function channel(key:'x'|'y'|'z'){
    return times?cubic_interpolate_in_time(start[key],end[key],left[key],right[key],t,...times):
      cubic_interpolate(start[key],end[key],left[key],right[key],t)
  }
  return qmul(frame,quaternionExp(new Quaternion(channel('x'),channel('y'),channel('z'),0)))
}
export function quaternionCubic(a:Quaternion,b:Quaternion,prev:Quaternion,next:Quaternion,t:number){
  return cubic(a,b,prev,next,t)
}
export function quaternionCubicTime(a:Quaternion,b:Quaternion,prev:Quaternion,next:Quaternion,t:number,
                                    end:number,before:number,after:number){
  return cubic(a,b,prev,next,t,[Math.fround(end),Math.fround(before),Math.fround(after)])
}
