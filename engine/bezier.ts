import {Transform2D} from './affine.js'
import {bezier_interpolate,bezier_derivative,cubic_interpolate} from './game-math.js'
import {Resource} from './resource.js'
import {Vector2,markPacked,vectorDistanceSquared,vectorDot,vectorLerp,vectorRotated} from './value.js'

type Knot={position:Vector2;incoming:Vector2;outgoing:Vector2}
type Segment=[Vector2,Vector2,Vector2,Vector2]
type Data=[number,number,number,number,number,number]
type Cache={points:Vector2[];distances:Float32Array;length:number;forward?:Vector2[]}
const f=Math.fround
const zero=/* @__PURE__ */ new Vector2()
function segment(a:Knot,b:Knot):Segment{
  return [a.position,a.position.plus(a.outgoing),b.position.plus(b.incoming),b.position]
}
function evaluate([p,a,b,q]:Segment,t:number){
  return new Vector2(bezier_interpolate(p.x,a.x,b.x,q.x,t),bezier_interpolate(p.y,a.y,b.y,q.y,t))
}
function close(a:Vector2,b:Vector2){
  return Math.abs(a.x-b.x)<1e-5*Math.max(1,Math.abs(a.x))&&Math.abs(a.y-b.y)<1e-5*Math.max(1,Math.abs(a.y))
}
function tangent([p,a,b,q]:Segment,t:number){
  // Endpoint derivatives vanish for zero handles. Pick the first distinct
  // control point on that side, including the other endpoint if necessary.
  if(!t&&close(p,a))return (close(a,b)?q:b).minus(p).normalized()
  if(t===1&&close(q,b))return q.minus(close(b,a)?p:a).normalized()
  if(close(q,a)&&close(p,b))return q.minus(p).normalized()
  return new Vector2(bezier_derivative(p.x,a.x,b.x,q.x,t),bezier_derivative(p.y,a.y,b.y,q.y,t)).normalized()
}
function cache(points:Vector2[],length?:number,forward?:Vector2[]):Cache{
  const distances=new Float32Array(points.length)
  for(let i=1;i<points.length;i++)distances[i]=distances[i-1]+points[i].minus(points[i-1]).length()
  return {points,distances,length:length??(distances[points.length-1]||0),forward}
}
function pathPoints(knots:Knot[],stages:number,tolerance:number,byLength:boolean,forward?:Vector2[]){
  if(knots.length<2)return knots.map(k=>k.position)
  if(!Number.isInteger(stages)||stages<0||stages>20||!Number.isFinite(tolerance))
    throw RangeError('Expected finite tolerance and 0 to 20 subdivision stages')
  const result=[knots[0].position],limit=f(Math.cos(f(tolerance*Math.PI/180)))
  for(let i=1;i<knots.length;i++){
    const controls=segment(knots[i-1],knots[i])
    const append=(t:number,p:Vector2)=>{
      result.push(p)
      forward?.push(tangent(controls,t))
    }
    // Visit points in parameter order. Angle tessellation tests every stage,
    // even for an S curve whose midpoint lies on its chord.
    function visit(a:Vector2,b:Vector2,from:number,to:number,left:number){
      if(byLength&&(!left||a.minus(b).length()<=tolerance))return
      const t=(from+to)*.5,mid=evaluate(controls,t)
      if(left)visit(a,mid,from,t,left-1)
      if(byLength||vectorDot(mid.minus(a).normalized(),b.minus(mid).normalized())<limit)append(t,mid)
      if(left)visit(mid,b,t,to,left-1)
    }
    if(i===1)forward?.push(tangent(controls,0))
    visit(controls[0],controls[3],0,1,stages)
    append(1,controls[3])
  }
  return result
}
function interval(bake:Cache,offset:number){
  const target=Math.max(0,Math.min(f(offset),bake.length)),d=bake.distances
  let lo=0,hi=d.length-1
  while(lo+1<hi){
    const mid=(lo+hi)>>>1
    if(d[mid]<target)lo=mid
    else hi=mid
  }
  const length=f(d[hi]-d[lo])
  return {index:lo,t:length<1.1920929e-7?.5:f(f(target-d[lo])/length)}
}
function position(path:Vector2[],i:number,t:number,cubic:boolean){
  const a=path[i],b=path[i+1]
  if(!cubic)return vectorLerp(a,b,t)
  const p=path[i-1]??a,q=path[i+2]??b
  return new Vector2(cubic_interpolate(a.x,b.x,p.x,q.x,t),cubic_interpolate(a.y,b.y,p.y,q.y,t))
}

export class Curve2D extends Resource {
  #knots:Knot[]
  #interval:number
  #cache?:Cache
  constructor(path='',baked:readonly [number,number][]=[],length=0,interval=5,count=0,data?:Data[]){
    super(path)
    this.#interval=f(interval)
    this.#knots=data?data.map(([x,y,ix,iy,ox,oy])=>({
      position:new Vector2(x,y),incoming:new Vector2(ix,iy),outgoing:new Vector2(ox,oy)
    })):Array.from({length:count},(_,i)=>({
      position:new Vector2(...(baked[i]??[0,0])),incoming:zero,outgoing:zero
    }))
    // Keep the editor's native point coordinates and arc length until the
    // first edit. Generate tangent samples lazily for rotated followers.
    if(baked.length)this.#cache=cache(baked.map(p=>new Vector2(...p)),f(length))
  }
  #changed(){
    this.#cache=undefined
    this.changed?.emit()
  }
  #at(i:number){
    const point=this.#knots[i]
    if(!point)throw RangeError('Invalid Curve2D point index')
    return point
  }
  #bake(rotated=false){
    let current=this.#cache
    if(!current||rotated&&!current.forward){
      const forward=rotated?[] as Vector2[]:undefined
      const points=pathPoints(this.#knots,10,this.#interval,true,forward)
      if(current&&current.points.length===points.length)current.forward=forward
      else this.#cache=current=cache(points,undefined,forward)
    }
    return current
  }
  get point_count(){return this.#knots.length}
  set point_count(n:number){
    if(!Number.isSafeInteger(n)||n<0)throw RangeError('Invalid point count')
    if(n<this.point_count){
      this.#knots.length=n
      this.#changed()
    }else{
      // Growing the point list publishes each appended knot separately.
      for(let i=this.point_count;i<n;i++)this.add_point(zero)
    }
  }
  get_point_count(){return this.point_count}
  set_point_count(n:number){this.point_count=n}
  get bake_interval(){return this.#interval}
  set bake_interval(value:number){
    if(!Number.isFinite(value)||value<=0)throw RangeError('Expected a positive baking interval')
    this.#interval=f(value)
    this.#changed()
  }
  get_bake_interval(){return this.bake_interval}
  set_bake_interval(value:number){this.bake_interval=value}
  add_point(position:Vector2,incoming=zero,outgoing=zero,index=-1){
    const point={position,incoming,outgoing}
    if(index>=0&&index<this.point_count)this.#knots.splice(index,0,point)
    else this.#knots.push(point)
    this.#changed()
  }
  set_point_position(i:number,v:Vector2){this.#at(i).position=v;this.#changed()}
  get_point_position(i:number){return this.#at(i).position}
  set_point_in(i:number,v:Vector2){this.#at(i).incoming=v;this.#changed()}
  get_point_in(i:number){return this.#at(i).incoming}
  set_point_out(i:number,v:Vector2){this.#at(i).outgoing=v;this.#changed()}
  get_point_out(i:number){return this.#at(i).outgoing}
  remove_point(i:number){this.#at(i);this.#knots.splice(i,1);this.#changed()}
  clear_points(){this.point_count=0}
  sample(index:number,t:number){
    const points=this.#knots
    if(index<0)return points[0]?.position??zero
    if(index>=points.length-1)return points[points.length-1]?.position??zero
    return evaluate(segment(points[index],points[index+1]),f(t))
  }
  samplef(offset:number){
    const u=Math.max(0,f(offset)),i=Math.floor(u)
    return this.sample(i,u-i)
  }
  tessellate(stages=5,tolerance=4){return markPacked(pathPoints(this.#knots,stages,f(tolerance),false),35)}
  tessellate_even_length(stages=5,length=20){return markPacked(pathPoints(this.#knots,stages,f(length),true),35)}
  get_baked_points(){return markPacked(this.#bake().points.slice(),35)}
  get_baked_length(){return this.#bake().length}
  sample_baked(offset=0,cubic=false){
    const bake=this.#bake()
    if(bake.points.length<2)return bake.points[0]??zero
    const {index,t}=interval(bake,offset)
    return position(bake.points,index,t,cubic)
  }
  sample_baked_with_rotation(offset=0,cubic=false){
    const bake=this.#bake(true)
    if(bake.points.length<2)return new Transform2D(0,bake.points[0]??zero)
    const {index,t}=interval(bake,offset)
    const a=bake.forward![index],b=bake.forward![index+1]
    const angle=f(Math.atan2(f(f(a.x*b.y)-f(a.y*b.x)),vectorDot(a,b)))
    const x=(a.length()&&b.length()?vectorRotated(a,t*angle):vectorLerp(a,b,t)).normalized()
    return new Transform2D(x,new Vector2(-x.y,x.x),position(bake.points,index,t,cubic))
  }
  #project(point:Vector2){
    const {points,distances}=this.#bake()
    let best=points[0]??zero,bestOffset=0,bestDistance=Infinity
    for(let i=1;i<points.length;i++){
      const a=points[i-1],delta=points[i].minus(a),length=f(distances[i]-distances[i-1])
      if(!length)continue
      const axis=new Vector2(delta.x/length,delta.y/length)
      const travel=Math.max(0,Math.min(length,vectorDot(point.minus(a),axis)))
      const candidate=a.plus(axis.times(travel)),error=vectorDistanceSquared(candidate,point)
      if(error<bestDistance){
        bestDistance=error;best=candidate;bestOffset=f(distances[i-1]+travel)
      }
    }
    return {point:best,offset:bestOffset}
  }
  get_closest_point(point:Vector2){return this.#project(point).point}
  get_closest_offset(point:Vector2){return this.#project(point).offset}
  override duplicate(_deep=false):Curve2D{
    const copy=new Curve2D()
    copy.#interval=this.#interval
    copy.#knots=this.#knots.map(k=>({...k}))
    copy.#cache=this.#cache
    return copy
  }
}
