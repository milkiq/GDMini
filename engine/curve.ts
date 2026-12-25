import {Resource} from './resource.js'
import {Color,Vector2,vectorDistanceSquared,vectorDot} from './value.js'

const f=Math.fround
const lerp=(a:number,b:number,t:number)=>f(a+f(f(b-a)*t))
function finite(value:number){
  if(!Number.isFinite(value))throw RangeError('Non-finite sample position')
  return f(value)
}
function point<T>(values:readonly T[],i:number){
  if(!Number.isSafeInteger(i)||i<0||i>=values.length)throw RangeError('Invalid point index')
  return values[i]
}

type Knot=readonly [x:number,y:number,leftSlope:number,rightSlope:number,leftMode:number,rightMode:number]
export class Curve extends Resource {
  #cache?:Float32Array
  constructor(path='',readonly points:readonly Knot[]=[],readonly min_domain=0,readonly max_domain=1,
              readonly min_value=0,readonly max_value=1,readonly bake_resolution=100){
    super(path)
    if(!(max_domain>min_domain)||!(max_value>=min_value)||!Number.isSafeInteger(bake_resolution)
        ||bake_resolution<1||bake_resolution>1000)throw RangeError('Curve domain or bake resolution')
  }
  get point_count(){return this.points.length}
  get_point_count(){return this.point_count}
  get_point_position(i:number){const [x,y]=point(this.points,i);return new Vector2(x,y)}
  get_point_left_tangent(i:number){return point(this.points,i)[2]}
  get_point_right_tangent(i:number){return point(this.points,i)[3]}
  get_point_left_mode(i:number){return point(this.points,i)[4]}
  get_point_right_mode(i:number){return point(this.points,i)[5]}
  get_domain_range(){return f(this.max_domain-this.min_domain)}
  sample(offset:number){
    const pts=this.points,x=finite(offset)
    if(!pts.length)return 0
    if(pts.length===1||x<=pts[0][0])return pts[0][1]
    let lo=0,hi=pts.length-1
    if(x>=pts[hi][0])return pts[hi][1]
    while(hi-lo>1){
      const m=(lo+hi)>>1
      if(pts[m][0]<=x)lo=m;else hi=m
    }
    const a=pts[lo],b=pts[hi],width=f(b[0]-a[0])
    if(Math.abs(width)<1e-5)return b[1]
    const t=f(f(x-a[0])/width),s=f(1-t),d=f(width/3)
    const ca=f(a[1]+f(d*a[3])),cb=f(b[1]-f(d*b[2]))
    const s2=f(s*s),t2=f(t*t)
    return f(f(f(f(f(s2*s)*a[1])+f(f(f(3*s2)*t)*ca))+f(f(f(3*s)*t2)*cb))+f(f(t2*t)*b[1]))
  }
  bake(){
    const size=this.bake_resolution,cache=new Float32Array(size),last=size-1
    for(let i=1;i<last;i++)cache[i]=this.sample(f(f(this.get_domain_range()*i)/last)+this.min_domain)
    if(this.point_count){
      cache[0]=this.points[0][1]
      cache[last]=this.points[this.point_count-1][1]
    }
    this.#cache=cache
  }
  sample_baked(offset:number){
    if(!this.#cache)this.bake()
    const c=this.#cache!,last=c.length-1
    const at=f(f(f(finite(offset)-this.min_domain)/this.get_domain_range())*last)
    if(at<=0)return c[0]
    if(at>=last)return c[last]
    const i=Math.floor(at)
    return lerp(c[i],c[i+1],f(at-i))
  }
}

type Stop=readonly [number,number,number,number,number]
const toLinear=(c:number)=>c<.04045?c/12.92:Math.pow((c+.055)/1.055,2.4)
const toSrgb=(c:number)=>c<.0031308?c*12.92:1.055*Math.pow(c,1/2.4)-.055
export class Gradient extends Resource {
  #version=0
  #stops:readonly Stop[]
  constructor(path='',stops:readonly Stop[]=[[0,0,0,0,1],[1,1,1,1,1]],
              readonly interpolation_mode=0,readonly interpolation_color_space=0){
    super(path)
    this.#stops=stops
  }
  get stops(){return this.#stops}
  get colorRevision(){return this.#version}
  get colors(){return this.get_colors()}
  set colors(values:readonly Color[]){this.set_colors(values)}
  get_colors(){return this.stops.map((_,i)=>this.get_color(i))}
  set_colors(values:readonly Color[]){
    if(!Array.isArray(values)||!values.every(c=>c instanceof Color))
      throw TypeError('Gradient colors must be Color values')
    const next=values.map((c,i):Stop=>[this.stops[i]?.[0]??0,c.r,c.g,c.b,c.a])
    if(next.length>this.stops.length)next.sort((a,b)=>a[0]-b[0])
    this.#stops=next
    this.#version++
  }
  set_color(i:number,color:Color){
    const offset=this.get_offset(i)
    if(!(color instanceof Color))throw TypeError('Gradient color must be Color')
    const next=this.stops.slice()
    next[i]=[offset,color.r,color.g,color.b,color.a]
    this.#stops=next
    this.#version++
  }
  get_point_count(){return this.stops.length}
  get_offset(i:number){return point(this.stops,i)[0]}
  get_color(i:number){
    const [,r,g,b,a]=point(this.stops,i)
    return new Color(r,g,b,a)
  }
  sample(offset:number){
    const pts=this.stops,x=finite(offset),last=pts.length-1
    if(last<0)return new Color()
    let lo=0,hi=last
    while(lo<=hi){
      const i=(lo+hi)>>1
      if(pts[i][0]===x)return this.get_color(i)
      if(pts[i][0]<x)lo=i+1;else hi=i-1
    }
    if(hi<0)return this.get_color(0)
    if(hi===last||this.interpolation_mode===1)return this.get_color(hi)
    const t=f(f(x-pts[hi][0])/f(pts[lo][0]-pts[hi][0]))
    const channel=(k:number)=>{
      const linear=k!==4&&this.interpolation_color_space===1
      const value=(i:number)=>linear?f(toLinear(pts[i][k])):pts[i][k]
      const a=value(hi),b=value(lo)
      let v=lerp(a,b,t)
      if(this.interpolation_mode===2){
        const p=value(Math.max(0,hi-1)),q=value(Math.min(last,lo+1))
        v=.5*(2*a+(b-p)*t+(2*p-5*a+4*b-q)*t*t+(-p+3*a-3*b+q)*t*t*t)
      }
      return linear?toSrgb(v):v
    }
    return new Color(channel(1),channel(2),channel(3),channel(4))
  }
}

// The official importer supplies the baked polygon at the requested interval.
// Preserve its point order and the server's accumulated length.
export class Curve2D extends Resource {
  constructor(path='',private readonly baked:readonly [number,number][]=[],private readonly length=0,
              readonly bake_interval=5,readonly point_count=0){super(path)}
  get_baked_points(){return this.baked.map(p=>new Vector2(p[0],p[1]))}
  get_baked_length(){return this.length}
  get_point_count(){return this.point_count}
  private distances?:Float32Array
  private project(point:Vector2){
    const path=this.baked
    if(!path.length)throw Error('No points in Curve2D')
    let previous=new Vector2(...path[0])
    let best=previous,bestOffset=0,bestDistance=Infinity
    const fresh=!this.distances
    const lengths=this.distances??=new Float32Array(path.length)
    // Godot derives each interval by subtracting cumulative real_t offsets.
    // Retain this rounding and the first candidate when distances are tied.
    for(let i=1;i<path.length;i++){
      const next=new Vector2(...path[i]),delta=next.minus(previous)
      if(fresh)lengths[i]=lengths[i-1]+delta.length()
      const interval=f(lengths[i]-lengths[i-1])
      if(interval>0){
        const axis=new Vector2(delta.x/interval,delta.y/interval)
        const distance=Math.max(0,Math.min(interval,vectorDot(point.minus(previous),axis)))
        const candidate=previous.plus(axis.times(distance)),error=vectorDistanceSquared(candidate,point)
        if(error<bestDistance){
          bestDistance=error;best=candidate;bestOffset=f(lengths[i-1]+distance)
        }
      }
      previous=next
    }
    return {point:best,offset:bestOffset}
  }
  get_closest_point(point:Vector2){return this.project(point).point}
  get_closest_offset(point:Vector2){return this.project(point).offset}
}
