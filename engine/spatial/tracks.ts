import {Color,Quaternion,Vector2,Vector3,Vector4} from '../value.js'
import {Basis,Transform3D,lerp,qslerp} from './math.js'
import {clamp} from './values.js'

// These are Animation.TrackType values, shared with the editor's track API.
export const VALUE=0, POSITION=1, ROTATION=2, SCALE=3, SHAPE=4, METHOD=5, BEZIER=6, AUDIO=7, NESTED=8
export type Key={time:number,value:any,transition:number,integer?:boolean}
export type Track={type:number,path:string,enabled:boolean,interpolation:number,wrap:boolean,
  mode:number,imported:boolean,keys:Key[]}
export const epsilon=1e-6
export const mod=(x:number,n:number)=>((x%n)+n)%n

// Return the key at or before time, or -1 before the first key.
export function keyAt(keys:Key[],time:number){
  let lo=0,hi=keys.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(keys[mid].time<=time+epsilon)lo=mid+1
    else hi=mid
  }
  return lo-1
}
function ease(t:number,c:number){
  if(c===1)return t
  if(c>0)return c<1?1-Math.pow(1-t,1/c):Math.pow(t,c)
  return t<.5?Math.pow(2*t,-c)*.5:1-Math.pow(2-2*t,-c)*.5
}
export function interpolate(a:any,b:any,t:number):any{
  if(t===0||a===b)return a
  if(t===1)return b
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t
  if(a!=null&&a.constructor===b?.constructor){
    if(a instanceof Vector3)return lerp(a,b,t)
    if(a instanceof Quaternion)return qslerp(a,b,t)
    if(a instanceof Vector2)return new Vector2(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t)
    if(a instanceof Vector4)return new Vector4(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t,a.w+(b.w-a.w)*t)
    if(a instanceof Color)return new Color(a.r+(b.r-a.r)*t,a.g+(b.g-a.g)*t,a.b+(b.b-a.b)*t,a.a+(b.a-a.a)*t)
    if(a instanceof Basis)return a.slerp(b,t)
    if(a instanceof Transform3D)return new Transform3D(a.basis.slerp(b.basis,t),lerp(a.origin,b.origin,t))
  }
  return t<.5?a:b
}
function bezier(a:Key,b:Key,time:number){
  const f=(p:number,q:number,r:number,s:number,t:number)=>{
    const u=1-t
    return p*u*u*u+3*q*u*u*t+3*r*u*t*t+s*t*t*t
  }
  const from=a.value,to=b.value,dx=b.time-a.time
  let lo=0,hi=1
  for(let i=0;i<23;i++){
    const mid=(lo+hi)*.5
    if(f(0,from[3],dx+to[1],dx,mid)<time-a.time)lo=mid
    else hi=mid
  }
  return f(from[0],from[0]+from[4],to[0]+to[2],to[0],(lo+hi)*.5)
}
// Nonuniform Catmull-Rom. Identical times at a clamped boundary produce
// the constant outer segment, keeping the endpoint tangent finite.
function cubic(a:Key,b:Key,c:Key,d:Key,t:number){
  const time=b.time+t*(c.time-b.time)
  const weight=(p:Key,q:Key)=>p.time===q.time?0:(time-p.time)/(q.time-p.time)
  const ab=interpolate(a.value,b.value,weight(a,b)),bc=interpolate(b.value,c.value,t)
  const cd=interpolate(c.value,d.value,weight(c,d))
  return interpolate(interpolate(ab,bc,weight(a,c)),interpolate(bc,cd,weight(b,d)),t)
}
const tau=2*Math.PI
function unwrap(reference:number,value:number){return reference+mod(value-reference+Math.PI,tau)-Math.PI}

export function sample(track:Track,time:number,length:number,loop:number,backward=false){
  const {keys,interpolation}=track
  const n=keys.length&&keys[keys.length-1].time>length+epsilon?keyAt(keys,length)+1:keys.length
  if(n<1)return null
  const cycling=loop!==0&&track.wrap&&track.type!==BEZIER
  function frame(i:number){
    if(i>=0&&i<n)return keys[i]
    if(!cycling)return keys[clamp(i,0,n-1)]
    const index=mod(i,n),cycle=(i-index)/n
    const reverse=loop===2&&cycle%2!==0,key=keys[reverse?n-1-index:index]
    return {...key,time:reverse?(cycle+1)*length-key.time:cycle*length+key.time}
  }
  let i=Math.min(keyAt(keys,time),n-1)
  if(interpolation===0&&backward&&(i<0||keys[i].time<time-epsilon))i++
  const a=frame(i)
  if(track.type===BEZIER){
    if(i<0||i>=n-1||Math.abs(time-a.time)<epsilon)return a.value[0]
    return bezier(a,keys[i+1],time)
  }
  if(n===1||interpolation===0||a.transition===0)return a.value
  const b=frame(i+1)
  if(b.time===a.time||Math.abs(time-a.time)<epsilon)return a.value
  const t=ease((time-a.time)/(b.time-a.time),a.transition)
  let value:any
  if((interpolation===3||interpolation===4)&&typeof a.value==='number'){
    const to={...b,value:unwrap(a.value,b.value)}
    if(interpolation===3)value=interpolate(a.value,to.value,t)
    else{
      const prev=frame(i-1),post=frame(i+2)
      value=cubic({...prev,value:unwrap(a.value,prev.value)},a,to,{...post,value:unwrap(to.value,post.value)},t)
    }
    value=mod(value,tau)
  }else if(interpolation===2)value=cubic(frame(i-1),a,b,frame(i+2),t)
  else value=interpolate(a.value,b.value,t)
  return a.integer&&b.integer?Math.sign(value)*Math.round(Math.abs(value)):value
}
