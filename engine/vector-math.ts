// Operations shared by the six Vector types. Construct the correct concrete
// value at every boundary, including the int-vector * float promotion.
import {Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,safeInteger,vectorRotated} from './value.js'
import {bezier_interpolate,bezier_derivative,cubic_interpolate,cubic_interpolate_in_time} from './game-math.js'

type Vec=Vector2|Vector2i|Vector3|Vector3i|Vector4|Vector4i
const f=Math.fround
function integer(v:Vec){return v instanceof Vector2i||v instanceof Vector3i||v instanceof Vector4i}
function components(v:Vec){
  if(v instanceof Vector2||v instanceof Vector2i)return [v.x,v.y]
  if(v instanceof Vector3||v instanceof Vector3i)return [v.x,v.y,v.z]
  if(v instanceof Vector4||v instanceof Vector4i)return [v.x,v.y,v.z,v.w]
  throw TypeError('Expected a vector')
}
function make(v:Vec,[x,y,z,w]:number[],promote=false):Vec{
  if(v instanceof Vector2i&&!promote)return new Vector2i(x,y)
  if(v instanceof Vector3i&&!promote)return new Vector3i(x,y,z)
  if(v instanceof Vector4i&&!promote)return new Vector4i(x,y,z,w)
  if(v instanceof Vector2||v instanceof Vector2i)return new Vector2(x,y)
  if(v instanceof Vector3||v instanceof Vector3i)return new Vector3(x,y,z)
  return new Vector4(x,y,z,w)
}
function map<T extends Vec>(v:T,op:(x:number,i:number)=>number){
  return make(v,components(v).map(op)) as T
}
function pair<T extends Vec>(v:T,b:T,op:(x:number,y:number,i:number)=>number){
  const args=components(b)
  return map(v,(x,i)=>op(x,args[i],i))
}
export function vecGet(v:Vec,index:number){
  const values=components(v)
  if(!Number.isInteger(index)||index<0||index>=values.length)throw RangeError('Vector index out of bounds')
  return values[index]
}
export function vecSet(v:Vec,index:number,value:number){
  const values=components(v)
  if(!Number.isInteger(index)||index<0||index>=values.length)throw RangeError('Vector index out of bounds')
  if(typeof value!=='number')throw TypeError('Expected a numeric vector component')
  values[index]=value
  return make(v,values)
}
export function vecNegate(v:Vec){return map(v,x=>-x)}
export function vecBinary(a:Vec,b:Vec|number,op:string,promote=false){
  const int=integer(a)&&!promote,other=typeof b==='number'?null:components(b)
  const values=components(a).map((x,i)=>{
    const y=other?other[i]:int?b as number:f(b as number)
    switch(op){
      case '+':return x+y
      case '-':return x-y
      case '*':return int?Math.imul(x,y):x*y
      case '/':case '%':
        if(int&&!y)throw RangeError('Integer vector division by zero')
        return op==='/'?x/y:x%y
    }
    throw TypeError('Invalid vector operator')
  })
  return make(a,values,promote)
}
export function vecCompare(a:Vec,b:Vec,op:string){
  const p=components(a),q=components(b)
  for(let i=0;i<p.length;i++){
    if(p[i]!==q[i])return op[0]==='<'?p[i]<q[i]:p[i]>q[i]
  }
  return op.length===2
}
export function vecLengthSquared(v:Vec){
  const c=components(v)
  if(integer(v))return safeInteger(c.reduce((n,x)=>n+x*x,0))
  return c.reduce((n,x)=>f(n+f(x*x)),0)
}
export function vecLength(v:Vec){
  const size=Math.sqrt(vecLengthSquared(v))
  return integer(v)?size:f(size)
}
export function vecNormalized<T extends Vec>(v:T):T{
  const len=vecLength(v)
  return len&&Number.isFinite(len)?map(v,x=>x/len):map(v,()=>0)
}
export function vecLimitLength<T extends Vec>(v:T,max=1){
  const len=vecLength(v),limit=f(max)
  return len>0&&len>limit?map(v,x=>f(x/len)*limit):v
}
export function vecDot(a:Vec,b:Vec){
  const q=components(b)
  return components(a).reduce((s,x,i)=>f(s+f(x*q[i])),0)
}
export function vecDistance(a:Vec,b:Vec){return vecLength(pair(a,b,(x,y)=>x-y))}
export function vecDistanceSquared(a:Vec,b:Vec){return vecLengthSquared(pair(a,b,(x,y)=>x-y))}
export function vecDirection(a:Vec,b:Vec){return vecNormalized(pair(a,b,(x,y)=>y-x))}
export function vecAbs(v:Vec){return map(v,Math.abs)}
export function vecCeil(v:Vec){return map(v,Math.ceil)}
export function vecFloor(v:Vec){return map(v,Math.floor)}
export function vecSign(v:Vec){return map(v,Math.sign)}
export function vecRound(v:Vec){return map(v,x=>Math.sign(x)*Math.round(Math.abs(x)))}
export function vecInverse(v:Vec){return map(v,x=>1/x)}
export function vecMin(v:Vec,b:Vec){return pair(v,b,(x,y)=>Math.min(x,y))}
export function vecMax(v:Vec,b:Vec){return pair(v,b,(x,y)=>Math.max(x,y))}
export function vecMinScalar(v:Vec,b:number){return map(v,x=>Math.min(x,b))}
export function vecMaxScalar(v:Vec,b:number){return map(v,x=>Math.max(x,b))}
export function vecMinAxis(v:Vec){return components(v).reduce((best,x,i,c)=>x<=c[best]?i:best,0)}
export function vecMaxAxis(v:Vec){return components(v).reduce((best,x,i,c)=>x>c[best]?i:best,0)}
const clamp=(x:number,lo:number,hi:number)=>x<lo?lo:x>hi?hi:x
export function vecClamp(v:Vec,lo:Vec,hi:Vec){
  const upper=components(hi)
  return pair(v,lo,(x,y,i)=>clamp(x,y,upper[i]))
}
export function vecClampScalar(v:Vec,lo:number,hi:number){return map(v,x=>clamp(x,lo,hi))}
const snap=(x:number,k:number)=>k?Math.floor(x/k+.5)*k:x
export function vecSnap(v:Vec,b:Vec){return pair(v,b,snap)}
export function vecSnapScalar(v:Vec,k:number){return map(v,x=>snap(x,k))}
function mod(x:number,y:number){
  const r=x%y
  return (r&&Math.sign(r)!==Math.sign(y)?r+y:r)+0
}
export function vecPosmod(v:Vec,k:number){return map(v,x=>mod(x,f(k)))}
export function vecPosmodv(v:Vec,b:Vec){return pair(v,b,mod)}
export function vecIsFinite(v:Vec){return components(v).every(Number.isFinite)}
export function vecIsNormalized(v:Vec){return Math.abs(vecLengthSquared(v)-1)<.001}
export function vecIsZero(v:Vec){return components(v).every(x=>Math.abs(x)<.00001)}
export function nearReal(a:number,b:number){return a===b||Math.abs(a-b)<Math.max(.00001,Math.abs(a)*.00001)}
export function vecIsEqual(a:Vec,b:Vec){
  const q=components(b)
  return components(a).every((x,i)=>nearReal(x,q[i]))
}
export function vecCross2(a:Vector2,b:Vector2){return f(f(a.x*b.y)-f(a.y*b.x))}
export function vecCross3(a:Vector3,b:Vector3){
  return new Vector3(f(a.y*b.z)-f(a.z*b.y),f(a.z*b.x)-f(a.x*b.z),f(a.x*b.y)-f(a.y*b.x))
}
export function vecAngleToPoint(a:Vector2,b:Vector2){return f(Math.atan2(f(b.y-a.y),f(b.x-a.x)))}
export function vecAngleTo3(a:Vector3,b:Vector3){return f(Math.atan2(vecLength(vecCross3(a,b)),vecDot(a,b)))}
export function vecSignedAngle(a:Vector3,b:Vector3,axis:Vector3){
  const c=vecCross3(a,b)
  return f(Math.atan2(vecLength(c),vecDot(a,b)))*(vecDot(c,axis)<0?-1:1)
}
export function vecOrtho(v:Vector2){return new Vector2(v.y,-v.x)}
export function vecMoveToward(a:Vec,b:Vec,delta:number){
  const distance=vecDistance(a,b),step=f(delta)
  if(distance<=step||distance<1e-5)return b
  return pair(a,b,(x,y)=>x+f(f(f(y-x)/distance)*step))
}
export function vecProject(v:Vec,b:Vec){
  const scale=f(vecDot(v,b)/vecLengthSquared(b))
  return map(b,x=>x*scale)
}
export function vecSlide(v:Vec,normal:Vec){
  const d=vecDot(v,normal)
  return pair(v,normal,(x,y)=>x-f(d*y))
}
export function vecReflect(v:Vec,line:Vec){
  const d=2*vecDot(v,line)
  return pair(v,line,(x,y)=>f(d*y)-x)
}
export function vecBounce(v:Vec,normal:Vec){return vecNegate(vecReflect(v,normal))}
export function vecLerp<T extends Vec>(a:T,b:T,t:number){return pair(a,b,(x,y)=>x+f(f(y-x)*f(t)))}
export function vecRotate3(v:Vector3,axis:Vector3,angle:number){
  const s=f(Math.sin(f(angle))),c=f(Math.cos(f(angle))),d=vecDot(axis,v)*(1-c),p=vecCross3(axis,v)
  return new Vector3(v.x*c+p.x*s+axis.x*d,v.y*c+p.y*s+axis.y*d,v.z*c+p.z*s+axis.z*d)
}
export function vecSlerp(a:Vector2|Vector3,b:Vector2|Vector3,weight:number){
  const start=vecLength(a),end=vecLength(b),t=f(weight)
  if(!start||!end)return vecLerp(a,b,t)
  const factor=f(f(start+f(f(end-start)*t))/start)
  if(a instanceof Vector2&&b instanceof Vector2){
    const angle=f(Math.atan2(vecCross2(a,b),vecDot(a,b)))
    return vectorRotated(a,angle*t).times(factor)
  }
  if(a instanceof Vector3&&b instanceof Vector3){
    const axis=vecCross3(a,b)
    if(!vecLengthSquared(axis))return vecLerp(a,b,t)
    return map(vecRotate3(a,vecNormalized(axis),vecAngleTo3(a,b)*t),x=>x*factor)
  }
  throw TypeError('Mismatched slerp dimensions')
}
type Interpolation=(a:number,b:number,c:number,d:number,t:number)=>number
function curve(v:Vec,a:Vec,b:Vec,c:Vec,t:number,op:Interpolation){
  const p=components(a),q=components(b),r=components(c)
  return map(v,(x,i)=>op(x,p[i],q[i],r[i],f(t)))
}
export function vecCubic(v:Vec,to:Vec,prev:Vec,next:Vec,t:number){
  return curve(v,to,prev,next,t,cubic_interpolate)
}
export function vecCubicTime(v:Vec,to:Vec,prev:Vec,next:Vec,t:number,end:number,before:number,after:number){
  return curve(v,to,prev,next,t,(a,b,c,d,w)=>cubic_interpolate_in_time(a,b,c,d,w,f(end),f(before),f(after)))
}
export function vecBezier(v:Vec,a:Vec,b:Vec,c:Vec,t:number){return curve(v,a,b,c,t,bezier_interpolate)}
export function vecDerivative(v:Vec,a:Vec,b:Vec,c:Vec,t:number){return curve(v,a,b,c,t,bezier_derivative)}
export function vecOctEncode(v:Vector3){
  const sum=f(f(Math.abs(v.x)+Math.abs(v.y))+Math.abs(v.z))
  const x=f(v.x/sum),y=f(v.y/sum)
  const u=v.z<0?(1-Math.abs(y))*(x<0?-1:1):x
  const w=v.z<0?(1-Math.abs(x))*(y<0?-1:1):y
  return new Vector2(u*.5+.5,w*.5+.5)
}
export function vecOctDecode(v:Vector2){
  const x=f(2*v.x-1),y=f(2*v.y-1),z=f(f(1-Math.abs(x))-Math.abs(y))
  const edge=clamp(-z,0,1)
  return vecNormalized(new Vector3(x+(x<0?edge:-edge),y+(y<0?edge:-edge),z))
}
