// Scalar helpers are separate exports so static 2D calls link only the functions in use.
import {safeInteger} from './value.js'

export const tan=Math.tan,sinh=Math.sinh,cosh=Math.cosh,tanh=Math.tanh
export const asinh=Math.asinh,acosh=Math.acosh,atanh=Math.atanh
export const is_nan=Number.isNaN,is_finite=Number.isFinite
export function is_inf(x:number){return x===Infinity||x===-Infinity}
export function snappedi(x:number,step:number){
  return safeInteger(step?Math.floor(x/step+.5)*step:Math.trunc(x))||0
}
export function nearest_po2(value:number){
  safeInteger(value)
  if(value<=0)return 0
  // Avoid log2 rounding values immediately above a large power down.
  let result=1
  while(result<value)result*=2
  return safeInteger(result)
}
export function step_decimals(step:number){
  const part=Math.abs(step)%1
  for(let digits=0;digits<=9;digits++)if(part>=.9999/10**digits)return digits
  return 0
}
export function wrapi(x:number,min:number,max:number){
  const span=safeInteger(max-min)
  if(!span)return min
  const r=safeInteger(x-min)%span
  return safeInteger(min+(r!==0&&Math.sign(r)!==Math.sign(span)?r+span:r))
}
export function pingpong(x:number,length:number){
  if(!length)return 0
  const phase=(x-length)/(2*length)
  return Math.abs((phase-Math.floor(phase))*2*length-length)
}
export function angle_difference(from:number,to:number){
  const tau=2*Math.PI,d=(to-from)%tau
  return (d*2)%tau-d
}
export function rotate_toward(from:number,to:number,delta:number){
  const diff=angle_difference(from,to),distance=Math.abs(diff)
  return from+Math.min(distance,Math.max(delta,distance-Math.PI))*(diff<0?-1:1)
}
export function inverse_lerp(from:number,to:number,value:number){return (value-from)/(to-from)}
const mix=(x:number,y:number,t:number)=>x+(y-x)*t
export function remap(value:number,a:number,b:number,c:number,d:number){return mix(c,d,inverse_lerp(a,b,value))}
export function ease(x:number,curve:number){
  x=Math.max(0,Math.min(1,x))
  if(curve>0)return curve<1?1-(1-x)**(1/curve):x**curve
  if(curve<0)return x<.5?.5*(2*x)**(-curve):1-.5*(2-2*x)**(-curve)
  return 0
}
export function bezier_interpolate(start:number,a:number,b:number,end:number,t:number){
  const u=1-t
  return start*u*u*u+3*a*u*u*t+3*b*u*t*t+end*t*t*t
}
export function bezier_derivative(start:number,a:number,b:number,end:number,t:number){
  const u=1-t
  return 3*((a-start)*u*u+2*(b-a)*u*t+(end-b)*t*t)
}
export function cubic_interpolate(a:number,b:number,prev:number,next:number,t:number){
  const linear=b-prev,quadratic=2*prev-5*a+4*b-next,cubic=3*(a-b)+next-prev
  return a+.5*t*(linear+t*(quadratic+t*cubic))
}
// The control points are next to each other in time, including the case
// where an animation contains two keys at the same timestamp.
export function cubic_interpolate_in_time(a:number,b:number,prev:number,next:number,
  weight:number,end:number,before:number,after:number){
  const t=weight*end,u=end?t/end:.5
  const left=mix(prev,a,before?1-t/before:0),center=mix(a,b,u)
  const right=mix(b,next,after===end?1:(t-end)/(after-end))
  return mix(mix(left,center,end===before?0:(t-before)/(end-before)),
    mix(center,right,after?t/after:1),u)
}
function unwrap(a:number,b:number,prev:number,next:number):[number,number,number,number]{
  a%=Math.PI*2
  b=a+angle_difference(a,b)
  return [a,b,a+angle_difference(a,prev),b+angle_difference(b,next)]
}
export function cubic_interpolate_angle(a:number,b:number,prev:number,next:number,t:number){
  return cubic_interpolate(...unwrap(a,b,prev,next),t)
}
export function cubic_interpolate_angle_in_time(a:number,b:number,prev:number,next:number,
  t:number,end:number,before:number,after:number){
  return cubic_interpolate_in_time(...unwrap(a,b,prev,next),t,end,before,after)
}

export function wrapf(x:number,min:number,max:number){
  const span=max-min
  if(Math.abs(span)<.00001)return min
  const wrapped=x-span*Math.floor((x-min)/span)
  return Math.abs(wrapped-max)<1e-5*Math.max(1,Math.abs(wrapped))?min:wrapped
}
export function wrap(x:number,min:number,max:number){
  return Number.isInteger(x)&&Number.isInteger(min)&&Number.isInteger(max)?
    wrapi(x,min,max):wrapf(x,min,max)
}
export function error_string(code:number){
  const names=[
    "OK","Failed","Unavailable","Unconfigured","Unauthorized",
    "Parameter out of range","Out of memory","File not found","File: Bad drive","File: Bad path",
    "File: Permission denied","File already in use","Can't open file","Can't write file","Can't read file",
    "File unrecognized","File corrupt","Missing dependencies for file","End of file","Can't open",
    "Can't create","Query failed","Already in use","Locked","Timeout",
    "Can't connect","Can't resolve","Connection error","Can't acquire resource","Can't fork",
    "Invalid data","Invalid parameter","Already exists","Does not exist","Can't read database",
    "Can't write database","Compilation failed","Method not found","Link failed","Script failed",
    "Cyclic link detected","Invalid declaration","Duplicate symbol","Parse error","Busy",
    "Skip","Help","Bug","Printer on fire",
  ]
  return names[code]??"(invalid error code)"
}
export function type_string(code:number){
  const names=[
    "Nil","bool","int","float","String",
    "Vector2","Vector2i","Rect2","Rect2i","Vector3",
    "Vector3i","Transform2D","Vector4","Vector4i","Plane",
    "Quaternion","AABB","Basis","Transform3D","Projection",
    "Color","StringName","NodePath","RID","Object",
    "Callable","Signal","Dictionary","Array","PackedByteArray",
    "PackedInt32Array","PackedInt64Array","PackedFloat32Array","PackedFloat64Array","PackedStringArray",
    "PackedVector2Array","PackedVector3Array","PackedColorArray","PackedVector4Array",
  ]
  return names[code]??"<invalid type>"
}
