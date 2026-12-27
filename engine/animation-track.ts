import {Color,Vector2} from './value.js'
import {angle_difference,cubic_interpolate_in_time,ease} from './game-math.js'
import {blendValue,type MotionValue} from './property.js'

declare const GDMINI_TIMELINE_EVENTS:boolean
export type TrackKind='value'|'bezier'|'method'|'audio'|'animation'
export interface ValueTrack {
  readonly kind?:TrackKind
  readonly path:string
  readonly interpolation:number
  readonly update:number
  readonly times:readonly number[]
  readonly transitions:readonly number[]
  readonly values:readonly MotionValue[]
  readonly handles?:readonly (readonly [number,number,number,number])[]
  readonly args?:readonly (readonly MotionValue[])[]
  readonly offsets?:readonly (readonly [number,number])[]
  readonly period?:number
  readonly round?:boolean
  readonly integers?:readonly boolean[]
  readonly wrap?:boolean
  readonly enabled?:boolean
  readonly imported?:boolean
  readonly length?:number
  readonly loop?:number
}

export function isPoseTrack(t:ValueTrack){
  return !t.kind||t.kind==='value'||t.kind==='bezier'
}
export function isLiveTrack(t:ValueTrack){
  // A key can cross the length boundary without invalidating the track cache.
  return t.enabled!==false&&!!t.path&&!!t.times.length
}
export function near(a:number,b:number){
  return a===b||Math.abs(a-b)<1e-5*Math.max(1,Math.abs(a))
}

/** Upper (forward) or lower (backward) bound, with Godot's approximate
 * equality for doubles. A result outside the array is useful for loop wrap. */
export function keyAt(t:Pick<ValueTrack,'times'>,at:number,backward=false){
  let lo=0,hi=t.times.length-1
  while(lo<=hi){
    const m=(lo+hi)>>>1,v=t.times[m]
    if(near(at,v))return m
    if(v<at)lo=m+1
    else hi=m-1
  }
  return backward?lo:hi
}

function bezier(t:ValueTrack,i:number,time:number){
  const [,,ox,oy]=t.handles![i],[ix,iy]=t.handles![i+1]
  const a=t.values[i] as number,b=t.values[i+1] as number
  const duration=Math.fround(t.times[i+1]-t.times[i]),offset=time-t.times[i]
  const cubic=(u:number,p:number,q:number,r:number,s:number)=>{
    const v=1-u
    return Math.fround(v*v*v*p+3*v*v*u*q+3*v*u*u*r+u*u*u*s)
  }
  const x=(u:number)=>cubic(u,0,ox,Math.fround(duration+ix),duration)
  const y=(u:number)=>cubic(u,a,Math.fround(a+oy),Math.fround(b+iy),b)
  // Time is itself a Bezier coordinate. Match the ten subdivisions and
  // linear correction used by Godot's Animation::bezier_track_interpolate.
  let lo=0,hi=1
  for(let step=0;step<10;step++){
    const mid=(lo+hi)/2
    if(x(mid)<offset)lo=mid
    else hi=mid
  }
  const x0=x(lo),dx=x(hi)-x0,y0=y(lo)
  return dx?Math.fround(y0+Math.fround((y(hi)-y0)*Math.fround((offset-x0)/dx))):y0
}

// Modified Akima interpolation, including the extrapolated boundary slopes
// from Godot 4.8 scene/resources/animation.cpp (Godot-MIT.txt).
function tangent(a:number,b:number,c:number,d:number){
  const left=Math.abs(d-c)+Math.abs(d+c)/2,right=Math.abs(b-a)+Math.abs(b+a)/2
  return left+right?(left*b+right*c)/(left+right):(b+c)/2
}
function makima(v:number[],times:number[],u:number){
  const [aa,a,b,c,d,dd]=v,[ta2,ta,,tc,td,td2]=times
  const mid=tc?(c-b)/tc:0
  let pre=ta?(a-b)/ta:0,post=td===tc?0:(d-c)/(td-tc)
  if(!ta)pre=td===tc?mid:2*mid-post
  if(td===tc)post=ta?2*mid-pre:mid
  const start=tangent(ta2===ta?2*pre-mid:(a-aa)/(ta-ta2),pre,mid,post)
  const end=tangent(pre,mid,post,td===td2?2*post-mid:(dd-d)/(td2-td))
  const k=u*u
  return b+(c-b)*k*(3-2*u)+tc*u*(1-u)*((1-u)*start-u*end)
}

function curved(t:ValueTrack,indices:number[],ts:number[],k:number,round:boolean):MotionValue {
  const first=t.values[indices[2]],mode=t.interpolation
  const angle=!round&&typeof first==='number'&&(mode===3||mode===4||mode===6)
  const part=(field?:string)=>{
    const v=indices.map(i=>field?Reflect.get(t.values[i] as object,field):Number(t.values[i]))
    if(angle){
      v[2]%=Math.PI*2
      for(let j=1;j>=0;j--)v[j]=v[j+1]+angle_difference(v[j+1],v[j])
      for(let j=3;j<6;j++)v[j]=v[j-1]+angle_difference(v[j-1],v[j])
    }
    const value=mode>=5?makima(v,ts,k):mode===3?v[2]+(v[3]-v[2])*k:
      cubic_interpolate_in_time(v[2],v[3],v[1],v[4],k,ts[3],ts[1],ts[4])
    if(!angle)return value
    const tau=Math.fround(2*Math.PI),r=Math.fround(value)%tau
    return Math.fround(r<0?r+tau:r)
  }
  if(first instanceof Vector2)return new Vector2(part('x'),part('y'))
  if(first instanceof Color)return new Color(part('r'),part('g'),part('b'),part('a'))
  if(typeof first==='boolean')return part()>=.5
  if(typeof first==='number')return part()
  return first
}

export function sample(t:ValueTrack,at:number,backward=false):MotionValue {
  if(!isPoseTrack(t))throw TypeError('Event tracks have no pose')
  const length=t.length??t.period??Infinity
  const count=t.times.length&&t.times[t.times.length-1]>length?keyAt(t,length)+1:t.times.length
  if(!count)return t.kind==='bezier'?0:null
  if(count===1)return t.values[0]
  const nearest=!t.interpolation||t.update===1
  const i=Math.min(keyAt(t,at,backward&&nearest),count-(backward&&nearest?0:1))
  if(t.kind==='bezier'){
    if(i<0)return t.values[0]
    if(i>=t.times.length-1)return t.values[i]
    return bezier(t,i,at)
  }
  const loop=t.wrap===false?0:t.loop??(t.period?1:0)
  const key=(n:number)=>{
    if(!loop)return Math.min(count-1,Math.max(0,n))
    const cycle=Math.floor(n/count),idx=n-cycle*count
    return loop===2&&cycle%2?count-1-idx:idx
  }
  const stamp=(n:number)=>{
    const time=t.times[key(n)]
    if(!loop)return time
    const cycle=Math.floor(n/count)
    return loop===2&&cycle%2?(cycle+1)*length-time:cycle*length+time
  }
  const a=key(i),left=t.values[a],transition=t.transitions[a]
  if(nearest||!transition)return left
  const b=key(i+1),right=t.values[b],start=stamp(i),span=stamp(i+1)-start
  const ratio=Math.abs(span)<1e-5?0:(at-start)/span
  const k=Math.fround(transition===1?ratio:ease(ratio,transition))
  let round=t.integers?t.integers[a]&&t.integers[b]:!!t.round
  let value:MotionValue
  if((typeof GDMINI_TIMELINE_EVENTS==='undefined'||GDMINI_TIMELINE_EVENTS)&&t.interpolation>=2){
    const windowKeys=[i-2,i-1,i,i+1,i+2,i+3]
    if(t.integers&&t.interpolation!==3){
      const keys=t.interpolation>=5?windowKeys:windowKeys.slice(1,5)
      round=keys.every(n=>t.integers![key(n)])
    }
    value=curved(t,windowKeys.map(key),windowKeys.map(n=>Math.fround(stamp(n)-start)),k,round)
  }else if(typeof left==='boolean'&&typeof right==='boolean')value=+left+(+right-+left)*k>=.5
  else value=blendValue(left,right,k)
  if(round&&typeof value==='number')return value<0?-Math.round(-value):Math.round(value)
  return value
}
