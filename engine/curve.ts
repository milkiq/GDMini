import {Resource} from './resource.js'
import {Color,Vector2,markPacked} from './value.js'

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
  #points:readonly Knot[]
  #range:number[]
  #resolution:number
  constructor(path='',points:readonly Knot[]=[],min_domain=0,max_domain=1,min_value=0,max_value=1,bake_resolution=100){
    super(path)
    if(!(max_domain>min_domain)||!(max_value>=min_value)||!Number.isSafeInteger(bake_resolution)
        ||bake_resolution<1||bake_resolution>1000)throw RangeError('Curve domain or bake resolution')
    this.#points=points;this.#range=[min_domain,max_domain,min_value,max_value];this.#resolution=bake_resolution
  }
  override duplicate(){return new Curve('',this.points,this.min_domain,this.max_domain,this.min_value,this.max_value,this.bake_resolution)}
  get points(){return this.#points}
  get point_count(){return this.points.length}
  set point_count(n:number){
    if(!Number.isInteger(n)||n<0)throw RangeError('Invalid curve point count')
    const points=this.points.slice(0,n)
    while(points.length<n)points.push([0,0,0,0,0,0])
    this.#change(points)
  }
  #change(points:readonly Knot[]){
    // Knots may be shared with another runtime instance or a lazy data table.
    // Recalculate only linear tangents, retaining authored free handles.
    this.#points=points.map((p,i):Knot=>{
      if(!p[4]&&!p[5])return p
      const slope=(other:Knot,prev:number)=>other&&other[0]!==p[0]?f((other[1]-p[1])/(other[0]-p[0])):prev
      return [p[0],p[1],p[4]?slope(points[i-1],p[2]):p[2],p[5]?slope(points[i+1],p[3]):p[3],p[4],p[5]]
    })
    this.#cache=undefined
    this.emit_changed?.()
  }
  #edit(i:number,k:number,v:number,mode?:number){
    const row=point(this.points,i).slice(),points=this.points.slice()
    row[k]=finite(v)
    if(mode!==undefined)row[k+2]=mode
    points[i]=[row[0],row[1],row[2],row[3],row[4],row[5]]
    this.#change(points)
  }
  #bound(i:number,value:number){
    const coord=i>>1,lower=!(i&1)
    let x=finite(value)
    for(const p of this.points)x=lower?Math.min(x,p[coord]):Math.max(x,p[coord])
    this.#range[i]=lower?Math.min(x,this.#range[i+1]-.01):Math.max(x,this.#range[i-1]+.01)
    this.#change(this.points)
  }
  get min_domain(){return this.#range[0]}
  set min_domain(n:number){this.#bound(0,n)}
  get max_domain(){return this.#range[1]}
  set max_domain(n:number){this.#bound(1,n)}
  get min_value(){return this.#range[2]}
  set min_value(n:number){this.#bound(2,n)}
  get max_value(){return this.#range[3]}
  set max_value(n:number){this.#bound(3,n)}
  get bake_resolution(){return this.#resolution}
  set bake_resolution(n:number){
    if(!Number.isInteger(n)||n<1||n>1000)throw RangeError('Invalid curve bake resolution')
    this.#resolution=n;this.#change(this.points)
  }
  get_bake_resolution(){return this.bake_resolution}
  set_bake_resolution(n:number){this.bake_resolution=n}
  get_min_value(){return this.min_value}
  set_min_value(n:number){this.min_value=n}
  get_max_value(){return this.max_value}
  set_max_value(n:number){this.max_value=n}
  get_min_domain(){return this.min_domain}
  set_min_domain(n:number){this.min_domain=n}
  get_max_domain(){return this.max_domain}
  set_max_domain(n:number){this.max_domain=n}
  get_point_count(){return this.point_count}
  set_point_count(n:number){this.point_count=n}
  get_point_position(i:number){const [x,y]=point(this.points,i);return new Vector2(x,y)}
  get_point_left_tangent(i:number){return point(this.points,i)[2]}
  get_point_right_tangent(i:number){return point(this.points,i)[3]}
  get_point_left_mode(i:number){return point(this.points,i)[4]}
  get_point_right_mode(i:number){return point(this.points,i)[5]}
  get_domain_range(){return f(this.max_domain-this.min_domain)}
  get_value_range(){return f(this.max_value-this.min_value)}
  set_point_left_tangent(i:number,v:number){this.#edit(i,2,v,0)}
  set_point_right_tangent(i:number,v:number){this.#edit(i,3,v,0)}
  set_point_left_mode(i:number,v:number){this.#edit(i,4,v)}
  set_point_right_mode(i:number,v:number){this.#edit(i,5,v)}
  set_point_value(i:number,v:number){this.#edit(i,1,v)}
  #insert(points:Knot[],raw:number,knot:Knot){
    const x=Math.max(this.min_domain,Math.min(this.max_domain,finite(raw)))
    let i=0
    while(i<points.length&&points[i][0]<=x)i++
    points.splice(i,0,[x,knot[1],knot[2],knot[3],knot[4],knot[5]])
    this.#change(points)
    return i
  }
  add_point(p:Vector2,left=0,right=0,leftMode=0,rightMode=0){
    const y=Math.max(this.min_value,Math.min(this.max_value,p.y))
    return this.#insert(this.points.slice(),p.x,[p.x,y,finite(left),finite(right),leftMode,rightMode])
  }
  remove_point(i:number){
    point(this.points,i)
    const next=this.points.slice()
    next.splice(i,1);this.#change(next)
  }
  clear_points(){this.#change([])}
  set_point_offset(i:number,x:number){
    const knot=point(this.points,i),next=this.points.slice()
    next.splice(i,1)
    return this.#insert(next,x,knot)
  }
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
// Oklab coordinates for interpolation. Alpha remains a linear channel.
function lab(c:Stop):Stop{
  const r=toLinear(c[1]),g=toLinear(c[2]),b=toLinear(c[3])
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  return [c[0],.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,
    .0259040371*l+.7827717662*m-.808675766*s,c[4]]
}
function rgb(light:number,a:number,b:number,alpha:number){
  const l=(light+.3963377774*a+.2158037573*b)**3,m=(light-.1055613458*a-.0638541728*b)**3
  const s=(light-.0894841775*a-1.291485548*b)**3
  return new Color(toSrgb(4.0767416621*l-3.3077115913*m+.2309699292*s),toSrgb(-1.2684380046*l+2.6097574011*m-.3413193965*s),
    toSrgb(-.0041960863*l-.7034186147*m+1.707614701*s),alpha)
}
export class Gradient extends Resource {
  #version=0
  #stops:readonly Stop[]
  #lab?:Stop[]
  #sorted=false
  #mode:number
  #space:number
  constructor(path='',stops:readonly Stop[]=[[0,0,0,0,1],[1,1,1,1,1]],mode=0,space=0){
    super(path)
    this.#stops=stops;this.#mode=mode;this.#space=space
  }
  override duplicate(){return new Gradient('',this.#stops,this.#mode,this.#space)}
  #change(stops:readonly Stop[]){
    this.#stops=stops;this.#version++;this.#sorted=false;this.#lab=undefined
    this.emit_changed?.()
  }
  #sort(){
    if(!this.#sorted)this.#stops=this.#stops.slice().sort((a,b)=>a[0]-b[0])
    this.#sorted=true
  }
  get interpolation_mode(){return this.#mode}
  set interpolation_mode(v:number){
    if(v!==0&&v!==1&&v!==2)throw RangeError('Invalid gradient interpolation mode')
    this.#mode=v;this.#change(this.stops)
  }
  get interpolation_color_space(){return this.#space}
  set interpolation_color_space(v:number){
    if(v!==0&&v!==1&&v!==2)throw RangeError('Invalid gradient color space')
    this.#space=v;this.#change(this.stops)
  }
  get_interpolation_mode(){return this.interpolation_mode}
  set_interpolation_mode(v:number){this.interpolation_mode=v}
  get_interpolation_color_space(){return this.interpolation_color_space}
  set_interpolation_color_space(v:number){this.interpolation_color_space=v}
  get stops(){return this.#stops}
  get colorRevision(){return this.#version}
  get offsets(){return this.get_offsets()}
  set offsets(values:readonly number[]){this.set_offsets(values)}
  get_offsets(){return markPacked(this.stops.map(p=>p[0]),32)}
  set_offsets(values:readonly number[]){
    this.#change(values.map((x,i):Stop=>{
      const p=this.stops[i]
      return p?[finite(x),p[1],p[2],p[3],p[4]]:[finite(x),0,0,0,1]
    }))
  }
  set_offset(i:number,offset:number){
    this.#sort()
    const next=this.stops.slice(),p=point(next,i)
    next[i]=[finite(offset),p[1],p[2],p[3],p[4]]
    this.#change(next)
  }
  add_point(offset:number,c:Color){this.#change([...this.stops,[finite(offset),c.r,c.g,c.b,c.a]])}
  remove_point(i:number){
    const next=this.stops.slice()
    point(next,i)
    if(next.length===1)return
    next.splice(i,1);this.#change(next)
  }
  reverse(){
    this.#sort()
    this.#change(this.stops.slice().reverse().map(p=>[f(1-p[0]),p[1],p[2],p[3],p[4]]))
  }
  get colors(){return this.get_colors()}
  set colors(values:readonly Color[]){this.set_colors(values)}
  get_colors(){return markPacked(this.stops.map(([,r,g,b,a])=>new Color(r,g,b,a)),37)}
  set_colors(values:readonly Color[]){
    if(!Array.isArray(values)||!values.every(c=>c instanceof Color))
      throw TypeError('Gradient colors must be Color values')
    const next=values.map((c,i):Stop=>[this.stops[i]?.[0]??0,c.r,c.g,c.b,c.a])
    this.#change(next)
  }
  set_color(i:number,color:Color){
    const offset=this.get_offset(i)
    if(!(color instanceof Color))throw TypeError('Gradient color must be Color')
    const next=this.stops.slice()
    next[i]=[offset,color.r,color.g,color.b,color.a]
    this.#change(next)
  }
  get_point_count(){return this.stops.length}
  get_offset(i:number){this.#sort();return point(this.stops,i)[0]}
  get_color(i:number){
    this.#sort()
    const [,r,g,b,a]=point(this.stops,i)
    return new Color(r,g,b,a)
  }
  sample(offset:number){
    this.#sort()
    const labSpace=this.#space===2
    const pts=labSpace?(this.#lab??=this.stops.map(lab)):this.stops,x=finite(offset),last=pts.length-1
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
    return labSpace?rgb(channel(1),channel(2),channel(3),channel(4)):new Color(channel(1),channel(2),channel(3),channel(4))
  }
}

export type GradientLayout=readonly [fill:number,repeat:number,x0:number,y0:number,x1:number,y1:number]
function byte(x:number){return Math.max(0,Math.min(255,Math.round(f(x*255))))}
function offset(shape:GradientLayout,x:number,y:number){
  const [fill,repeat,x0,y0,x1,y1]=shape
  const u=f(x-f(x0)),v=f(y-f(y0)),dx=f(f(x1)-f(x0)),dy=f(f(y1)-f(y0))
  if(!dx&&!dy)return 0
  let t:number
  if(fill===3){
    const a=f(Math.atan2(f(f(dx*v)-f(dy*u)),f(f(dx*u)+f(dy*v))))
    t=f((a<0?2*Math.PI+a:a)/(2*Math.PI))
  }else if(fill===2){
    t=f(Math.max(Math.abs(u),Math.abs(v))/Math.max(Math.abs(dx),Math.abs(dy)))
  }else{
    const d=f(f(dx*dx)+f(dy*dy))
    if(fill===1)t=f(f(Math.sqrt(f(f(u*u)+f(v*v))))/f(Math.sqrt(d)))
    else{
      const projection=f(f(f(dx*u)+f(dy*v))/d)
      const a=f(f(f(x0)+f(dx*projection))-f(x0)),b=f(f(f(y0)+f(dy*projection))-f(y0))
      t=f(f(Math.sqrt(f(f(a*a)+f(b*b))))/f(Math.sqrt(d)))
      if(a*dx+b*dy<0)t=-t
    }
  }
  if(repeat===1)return t<0?f(1+t%1)%1:t%1
  if(repeat===2){
    const v=Math.abs(t)%2
    return v>1?2-v:v
  }
  return Math.max(0,Math.min(1,t))
}

export function gradientPixels(ramp:Gradient|null,width:number,height:number,layout:GradientLayout|null){
  const data=new Uint8Array(width*height*4)
  if(ramp){
    const single=ramp.get_point_count()<=1?ramp.sample(0):undefined
    let i=0
    for(let y=0;y<height;y++){
      const v=height===1?0:f(y/(height-1))
      for(let x=0;x<width;x++){
        const u=width===1?0:f(x/(width-1))
        const c=single??ramp.sample(layout?offset(layout,u,v):u)
        data[i++]=byte(c.r);data[i++]=byte(c.g);data[i++]=byte(c.b);data[i++]=byte(c.a)
      }
    }
  }
  return data
}

export {Curve2D} from './bezier.js'
