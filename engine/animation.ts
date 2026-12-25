import {Resource} from './resource.js'
import {blendValue,type MotionValue} from './property.js'

export interface ValueTrack {
  readonly kind?:'value'|'bezier'|'method'|'audio'|'animation'
  readonly path:string
  readonly interpolation:0|1
  readonly update:0|1
  readonly times:readonly number[]
  readonly transitions:readonly number[]
  readonly values:readonly MotionValue[]
  readonly handles?:readonly (readonly [number,number,number,number])[]
  readonly args?:readonly (readonly MotionValue[])[]
  readonly offsets?:readonly (readonly [number,number])[]
  readonly period?:number
  readonly round?:boolean
}

export function isPoseTrack(t:ValueTrack){
  return !t.kind||t.kind==='value'||t.kind==='bezier'
}

export class Animation extends Resource {
  constructor(path='',readonly length=1,readonly loop_mode=0,readonly tracks:readonly ValueTrack[]=[]){
    super(path)
    if(!Number.isFinite(length)||length<=0||![0,1,2].includes(loop_mode))throw RangeError('Animation duration or loop')
    for(const t of tracks){
      if(!t.times.length||t.times.length!==t.values.length||t.times.length!==t.transitions.length||
         ![0,1].includes(t.interpolation)||![0,1].includes(t.update)||
         (t.kind==='bezier'&&t.handles?.length!==t.times.length)||
         (t.kind==='method'&&t.args?.length!==t.times.length)||
         (t.kind==='audio'&&t.offsets?.length!==t.times.length)||
         !t.times.every((s,i)=>s>=0&&Number.isFinite(s)&&(t.kind==='bezier'||s<=length+1e-6)&&(!i||s>t.times[i-1])))
        throw Error('Invalid animation keys '+t.path)
    }
  }
  get_length(){return this.length}
  get_loop_mode(){return this.loop_mode}
}

export class AnimationLibrary extends Resource {
  readonly #animations:Map<string,Animation>
  constructor(path='',clips:readonly (readonly [string,Animation])[]=[]){
    super(path)
    this.#animations=new Map(clips)
    if(this.#animations.size!==clips.length)throw Error('Duplicate clip')
  }
  get_animation_list(){return [...this.#animations.keys()].sort()}
  get_animation_list_size(){return this.#animations.size}
  has_animation(name:string){return this.#animations.has(name)}
  get_animation(name:string){return this.#animations.get(name)??null}
}

function ease(t:number,curve:number){
  if(curve>0)return curve<1?1-Math.pow(1-t,1/curve):Math.pow(t,curve)
  if(curve<0)return t<.5?Math.pow(2*t,-curve)*.5:1-Math.pow(2-2*t,-curve)*.5
  return 0
}
export function keyAt(t:ValueTrack,at:number){
  let lo=0,hi=t.times.length
  while(lo<hi){
    const m=(lo+hi)>>>1
    if(t.times[m]<=at+1e-7)lo=m+1
    else hi=m
  }
  return lo-1
}
function bezier(t:ValueTrack,i:number,time:number){
  const [,,ox,oy]=t.handles![i],[ix,iy]=t.handles![i+1]
  const a=t.values[i] as number,b=t.values[i+1] as number
  const duration=t.times[i+1]-t.times[i],offset=time-t.times[i]
  const cubic=(u:number,p:number,q:number,r:number,s:number)=>{
    const v=1-u
    return Math.fround(v*v*v*p+3*v*v*u*q+3*v*u*u*r+u*u*u*s)
  }
  const x=(u:number)=>cubic(u,0,ox,duration+ix,duration)
  const y=(u:number)=>cubic(u,a,a+oy,b+iy,b)
  // The time coordinate is itself a curve. Match Godot's ten subdivisions
  // followed by linear interpolation between the two bracketing samples.
  let lo=0,hi=1
  for(let step=0;step<10;step++){
    const mid=(lo+hi)/2
    if(x(mid)<offset)lo=mid
    else hi=mid
  }
  const x0=x(lo),dx=x(hi)-x0,y0=y(lo)
  return dx?Math.fround(y0+(y(hi)-y0)*(offset-x0)/dx):y0
}
function between(t:ValueTrack,a:number,b:number,k:number){
  const left=t.values[a],right=t.values[b]
  if(typeof left==='boolean'&&typeof right==='boolean')return +left+(+right-+left)*k>=.5
  const value=blendValue(left,right,k)
  if(t.round&&typeof value==='number')return value<0?-Math.round(-value):Math.round(value)
  return value
}
export function sample(t:ValueTrack,at:number):MotionValue {
  if(!isPoseTrack(t))throw TypeError('Event tracks have no pose')
  const i=keyAt(t,at),last=t.times.length-1
  if(t.period&&last>0&&(i===last||i<0)){
    if(!t.interpolation)return t.values[last]
    const d=t.times[0]+t.period-t.times[last]
    if(d>0){
      const u=(at+(i<0?t.period:0)-t.times[last])/d
      return between(t,last,0,ease(Math.max(0,u),t.transitions[last]))
    }
  }
  if(i<0)return t.values[0]
  if(i===last||t.update===1)return t.values[i]
  if(t.kind==='bezier')return bezier(t,i,at)
  if(!t.interpolation)return t.values[i]
  const fraction=Math.max(0,(at-t.times[i])/(t.times[i+1]-t.times[i]))
  return between(t,i,i+1,ease(fraction,t.transitions[i]))
}

/** Sample without resolving nodes, mutating resources or dispatching events. */
export function samplePose(clip:Animation,at:number):Map<string,MotionValue>{
  const pose=new Map<string,MotionValue>()
  for(const t of clip.tracks)if(isPoseTrack(t))pose.set(t.path,sample(t,at))
  return pose
}
