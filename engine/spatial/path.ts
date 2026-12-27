import {Signal} from '../object.js'
import {childrenOf,entered,leaving} from '../tree.js'
import {Color,Vector3} from '../value.js'
import {bezier_interpolate,bezier_derivative,cubic_interpolate} from '../game-math.js'
import {closeVector} from '../space-math.js'
import {Basis,Transform3D,right,up,back,plus,minus,times,dot,cross,length,normalized,lerp} from './math.js'
import {array} from './containers.js'
import {DataObject} from './resources.js'
import {Node3D} from './nodes.js'
import {accessors} from './accessors.js'
import type {World} from './contracts.js'

type Knot={p:Vector3,left:Vector3,right:Vector3,tilt:number}
type Segment=[Vector3,Vector3,Vector3,Vector3]
type Samples={points:Vector3[],forward:Vector3[],tilts:number[],ups:Vector3[],dist:Float32Array,total:number}
const f=Math.fround
function segment(a:Knot,b:Knot):Segment{return [a.p,plus(a.p,a.right),plus(b.p,b.left),b.p]}
function evaluate([p,a,b,q]:Segment,t:number,fn=bezier_interpolate){
  return new Vector3(fn(p.x,a.x,b.x,q.x,t),fn(p.y,a.y,b.y,q.y,t),fn(p.z,a.z,b.z,q.z,t))
}
function tangent(s:Segment,t:number){
  const [p,a,b,q]=s
  if(!t&&closeVector(p,a))return normalized(minus(closeVector(a,b)?q:b,p))
  if(t===1&&closeVector(q,b))return normalized(minus(q,closeVector(b,a)?p:a))
  if(closeVector(a,q)&&closeVector(b,p))return normalized(minus(q,p))
  return normalized(evaluate(s,t,bezier_derivative))
}
function subdivide(knots:Knot[],closed:boolean,stages:number,tolerance:number,byLength:boolean,
                   forward?:Vector3[],tilts?:number[]){
  if(knots.length<2)return knots.map(k=>k.p)
  if(!Number.isInteger(stages)||stages<0||stages>20||!Number.isFinite(tolerance))
    throw RangeError('Expected finite tolerance and 0 to 20 subdivision stages')
  const points=[knots[0].p],limit=f(Math.cos(f(tolerance*Math.PI/180)))
  for(let i=0;i<knots.length-(closed?0:1);i++){
    const a=knots[i],b=knots[(i+1)%knots.length],s=segment(a,b)
    if(!i){forward?.push(tangent(s,0));tilts?.push(a.tilt)}
    function visit(p:Vector3,q:Vector3,from:number,to:number,left:number){
      if(byLength&&(!left||length(minus(q,p))<=tolerance))return
      const t=(from+to)*.5,mid=evaluate(s,t)
      // An S bend can cross its chord. Only distance-based subdivision
      // terminates early, angle tests continue through the last level.
      if(left)visit(p,mid,from,t,left-1)
      if(byLength||dot(normalized(minus(mid,p)),normalized(minus(q,mid)))<limit){
        points.push(mid)
        forward?.push(tangent(s,t))
        tilts?.push(f(a.tilt+f(f(b.tilt-a.tilt)*t)))
      }
      if(left)visit(mid,q,t,to,left-1)
    }
    visit(a.p,b.p,0,1,stages)
    points.push(b.p)
    forward?.push(tangent(s,1))
    tilts?.push(b.tilt)
  }
  return points
}

// Parallel transport keeps the up vector continuous through vertical sections.
// If the position and tangent close, spread residual roll over the curve by arc length.
function transport({points,forward,dist,total,ups}:Samples){
  if(!points.length)return
  const initial=forward[0],last=points.length-1
  let frame=Basis.looking_at(initial,Math.abs(dot(initial,up))>.999?right:up)
  ups.push(frame.y)
  for(let i=1;i<=last;i++){
    const prev=times(frame.z,-1),axis=cross(prev,forward[i]),sin=length(axis),cos=dot(prev,forward[i])
    if(sin||cos<0){
      const rot=Basis.fromAxis(sin?normalized(axis):frame.y,f(Math.atan2(sin,cos)))
      frame=rot.compose(frame).orthonormalized()
    }
    ups.push(frame.y)
  }
  if(!total||!closeVector(points[0],points[last])||dot(initial,forward[last])<.999)return
  const angle=Math.atan2(dot(cross(ups[last],ups[0]),initial),dot(ups[last],ups[0]))
  if(Math.abs(angle)<1e-5)return
  for(let i=1;i<=last;i++)ups[i]=Basis.fromAxis(forward[i],angle*dist[i]/total).transform(ups[i])
}

function interval({dist,total}:Samples,offset:number):[number,number]{
  offset=Math.max(0,Math.min(f(offset),total))
  let lo=0,hi=dist.length-1
  while(lo+1<hi){
    const mid=(lo+hi)>>1
    if(offset<=dist[mid])hi=mid
    else lo=mid
  }
  const span=f(dist[hi]-dist[lo])
  return [lo,span<1.1920929e-7 ? .5:f(f(offset-dist[lo])/span)]
}
function position({points:p}:Samples,i:number,t:number,cubic:boolean){
  if(!cubic)return lerp(p[i],p[i+1],t)
  return evaluate([p[i],p[i+1],p[i-1]??p[i],p[i+2]??p[i+1]],t,cubic_interpolate)
}
function tilt({tilts:v}:Samples,i:number,t:number){return f(v[i]+f(f(v[i+1]-v[i])*t))}
function posture(data:Samples,i:number,t:number,applyTilt:boolean){
  const basis=(k:number)=>Basis.looking_at(data.forward[k],data.ups[k]??up)
  const frame=basis(i).slerp(basis(i+1),t).orthonormalized()
  return applyTilt?Basis.fromAxis(times(frame.z,-1),tilt(data,i,t)).compose(frame):frame
}

export class Curve3D extends DataObject {
  readonly changed=new Signal(this)
  private $knots:Knot[]=[]
  private $cache?:Samples
  private $closed=false
  private $interval=f(.2)
  private $up=true
  emit_changed(){this.$cache=undefined;this.changed.emit()}
  get closed(){return this.$closed}
  set closed(v:boolean){if(v!==this.$closed){this.$closed=v;this.emit_changed()}}
  get bake_interval(){return this.$interval}
  set bake_interval(v:number){this.$interval=f(v);this.emit_changed()}
  get up_vector_enabled(){return this.$up}
  set up_vector_enabled(v:boolean){this.$up=v;this.emit_changed()}
  get point_count(){return this.$knots.length}
  set point_count(n:number){
    if(n<0||n===this.point_count)return
    if(n<this.point_count){this.$knots.length=n;this.emit_changed()}
    else for(let i=this.point_count;i<n;i++)this.add_point(new Vector3())
  }
  set gdmini_knots(rows:[Vector3,Vector3,Vector3,number][]){
    this.$knots=rows.map(([p,left,right,tilt])=>({p,left,right,tilt:f(tilt)}))
    this.emit_changed()
  }
  override duplicate(){
    const out=new Curve3D(this.$world,this.$kind)
    out.$closed=this.$closed
    out.$interval=this.$interval
    out.$up=this.$up
    out.$knots=this.$knots.map(k=>({...k}))
    return out
  }
  add_point(p:Vector3,left=new Vector3(),right=new Vector3(),at=-1){
    this.$knots.splice(at<0?this.point_count:at,0,{p,left,right,tilt:0})
    this.emit_changed()
  }
  remove_point(i:number){if(this.$knots[i]){this.$knots.splice(i,1);this.emit_changed()}}
  clear_points(){if(this.point_count){this.$knots=[];this.emit_changed()}}
  get_point_position(i:number){return this.$knots[i]?.p??new Vector3()}
  get_point_in(i:number){return this.$knots[i]?.left??new Vector3()}
  get_point_out(i:number){return this.$knots[i]?.right??new Vector3()}
  get_point_tilt(i:number){return this.$knots[i]?.tilt??0}
  set_point_position(i:number,v:Vector3){if(this.$knots[i]){this.$knots[i].p=v;this.emit_changed()}}
  set_point_in(i:number,v:Vector3){if(this.$knots[i]){this.$knots[i].left=v;this.emit_changed()}}
  set_point_out(i:number,v:Vector3){if(this.$knots[i]){this.$knots[i].right=v;this.emit_changed()}}
  set_point_tilt(i:number,v:number){if(this.$knots[i]){this.$knots[i].tilt=f(v);this.emit_changed()}}
  sample(i:number,t:number){
    if(i<0||!this.point_count)return this.get_point_position(0)
    i=Math.min(i,this.point_count-1)
    if(!this.closed&&i===this.point_count-1)return this.$knots[i].p
    return evaluate(segment(this.$knots[i],this.$knots[(i+1)%this.point_count]),f(t))
  }
  samplef(t:number){
    t=Math.max(0,Math.min(this.point_count,f(t)))
    return this.sample(Math.floor(t),t%1)
  }
  tessellate(stages=5,tolerance=4){
    return array('PackedVector3Array',subdivide(this.$knots,this.closed,stages,f(tolerance),false))
  }
  tessellate_even_length(stages=5,tolerance=.2){
    const points=this.point_count<2?[]:subdivide(this.$knots,this.closed,stages,f(tolerance),true)
    return array('PackedVector3Array',points)
  }
  private $bake(){
    if(this.$cache)return this.$cache
    const forward:Vector3[]=[],tilts:number[]=[]
    const points=subdivide(this.$knots,this.closed,10,this.$interval,true,forward,tilts)
    if(points.length===1){forward.push(back);tilts.push(this.$knots[0].tilt)}
    const dist=new Float32Array(points.length)
    for(let i=1;i<points.length;i++){
      dist[i]=dist[i-1]+length(minus(points[i],points[i-1]))
      if(!length(forward[i]))forward[i]=forward[i-1]
    }
    if(points.length&&!length(forward[0]))forward[0]=forward.find(v=>length(v))??back
    const data:Samples={points,forward,tilts,dist,total:dist[dist.length-1]??0,ups:[]}
    if(this.$up)transport(data)
    return this.$cache=data
  }
  get_baked_points(){return array('PackedVector3Array',this.$bake().points.slice())}
  get_baked_tilts(){return array('PackedFloat32Array',this.$bake().tilts.slice())}
  get_baked_up_vectors(){return array('PackedVector3Array',this.$bake().ups.slice())}
  get_baked_length(){return this.$bake().total}
  sample_baked(offset=0,cubic=false){
    const data=this.$bake()
    if(data.points.length<2)return data.points[0]??new Vector3()
    const [i,t]=interval(data,offset)
    return position(data,i,t,cubic)
  }
  sample_baked_with_rotation(offset=0,cubic=false,applyTilt=false){
    const data=this.$bake()
    if(data.points.length<2)return new Transform3D(new Basis(),data.points[0]??new Vector3())
    const [i,t]=interval(data,offset)
    return new Transform3D(posture(data,i,t,applyTilt),position(data,i,t,cubic))
  }
  sample_baked_up_vector(offset:number,applyTilt=false){
    const data=this.$bake()
    if(data.ups.length<2)return up
    const [i,t]=interval(data,offset)
    return posture(data,i,t,applyTilt).y
  }
  $tiltAt(offset:number){
    const data=this.$bake()
    if(data.points.length<2)return data.tilts[0]??0
    return tilt(data,...interval(data,offset))
  }
  private $closest(target:Vector3){
    const {points,dist}=this.$bake()
    let point=points[0]??new Vector3(),offset=0,best=Infinity
    for(let i=1;i<points.length;i++){
      const span=f(dist[i]-dist[i-1])
      if(!span)continue
      const p=points[i-1],d=minus(points[i],p),dir=new Vector3(d.x/span,d.y/span,d.z/span)
      const t=Math.min(span,Math.max(0,dot(minus(target,p),dir)))
      const q=plus(p,times(dir,t)),delta=minus(q,target),error=dot(delta,delta)
      if(error<best){best=error;point=q;offset=f(dist[i-1]+t)}
    }
    return {point,offset}
  }
  get_closest_point(target:Vector3){return this.$closest(target).point}
  get_closest_offset(target:Vector3){return this.$closest(target).offset}
}

export class Path3D extends Node3D {
  readonly curve_changed=new Signal(this)
  debug_custom_color=new Color(0,0,0)
  private $curve:Curve3D|null=null
  private $refresh=()=>{
    this.curve_changed.emit()
    for(const node of childrenOf(this))if(node instanceof PathFollow3D)node.$updatePath()
  }
  [entered](){this.$curve?.changed.connect(this.$refresh)}
  [leaving](){this.$curve?.changed.disconnect(this.$refresh)}
  get curve(){return this.$curve}
  set curve(value:Curve3D|null){
    const mounted=this.is_inside_tree()
    if(mounted)this.$curve?.changed.disconnect(this.$refresh)
    this.$curve=value
    if(mounted){value?.changed.connect(this.$refresh);this.$refresh()}
  }
}

export function correctPosture(t:Transform3D,mode:number){
  let basis=new Basis()
  if(mode===4)basis=Basis.looking_at(times(t.basis.z,-1))
  else if(mode!==0){
    const e=t.basis.orthonormalized().get_euler(2)
    basis=Basis.from_euler(new Vector3(mode===1?0:e.x,e.y,mode<=2?0:e.z),2)
  }
  return new Transform3D(basis,t.origin)
}

export class PathFollow3D extends Node3D {
  private $path?:Path3D
  private $progress=0
  private $h=0
  private $v=0
  private $mode=3
  private $front=false
  private $loop=true
  private $tilt=true
  cubic_interp=true;
  [entered](){
    const parent=this.get_parent()
    if(parent instanceof Path3D){this.$path=parent;this.$updatePath()}
  }
  [leaving](){this.$path=undefined}
  $updatePath(){
    const curve=this.$path?.curve
    if(!curve?.get_baked_length())return
    let pos:Vector3,basis=new Basis()
    if(this.$mode){
      const t=curve.sample_baked_with_rotation(this.$progress,this.cubic_interp)
      pos=t.origin
      basis=correctPosture(t,this.$mode).basis
      if(this.$front)basis=basis.compose(Basis.from_scale(new Vector3(-1,1,-1)))
      if(this.$tilt)basis=Basis.fromAxis(times(t.basis.z,-1),curve.$tiltAt(this.$progress)).compose(basis)
    }else pos=curve.sample_baked(this.$progress,this.cubic_interp)
    const origin=plus(pos,basis.transform(new Vector3(this.$h,this.$v,0)))
    this.transform=new Transform3D(basis.compose(Basis.from_scale(this.transform.basis.get_scale())),origin)
  }
  get progress(){return this.$progress}
  set progress(v:number){
    if(!Number.isFinite(v))throw RangeError('Expected finite PathFollow3D progress')
    let p=f(v)
    if(this.$progress===p)return
    const size=this.$path?.curve?.get_baked_length()
    if(size!==undefined){
      if(size&&this.$loop){
        const rest=p%size
        p=rest<0?f(rest+size):rest
        if(Math.abs(p)<1e-5&&Math.abs(v)>=1e-5)p=size
      }else p=Math.min(size,Math.max(p,0))
    }
    this.$progress=p
    this.$updatePath()
  }
  get progress_ratio(){
    const n=this.$path?.curve?.get_baked_length()
    return n?f(this.$progress/n):0
  }
  set progress_ratio(p:number){
    const curve=this.$path?.curve
    if(curve)this.progress=f(p)*curve.get_baked_length()
  }
  get h_offset(){return this.$h}
  set h_offset(v:number){if(this.$h!==f(v)){this.$h=f(v);this.$updatePath()}}
  get v_offset(){return this.$v}
  set v_offset(v:number){if(this.$v!==f(v)){this.$v=f(v);this.$updatePath()}}
  get rotation_mode(){return this.$mode}
  set rotation_mode(v:number){if(this.$mode!==v){this.$mode=v;this.$updatePath()}}
  get use_model_front(){return this.$front}
  set use_model_front(v:boolean){if(this.$front!==v){this.$front=v;this.$updatePath()}}
  get loop(){return this.$loop}
  set loop(v:boolean){if(this.$loop!==v){this.$loop=v;this.$updatePath()}}
  get tilt_enabled(){return this.$tilt}
  set tilt_enabled(v:boolean){if(this.$tilt!==v){this.$tilt=v;this.$updatePath()}}
}

let ready=false
export function makePath(world:World,type:string){
  if(type!=='Curve3D'&&type!=='Path3D'&&type!=='PathFollow3D')return
  if(!ready){
    ready=true
    accessors(Curve3D,'closed:is_closed point_count bake_interval up_vector_enabled:is_up_vector_enabled')
    accessors(Path3D,'curve debug_custom_color')
    accessors(PathFollow3D,`progress progress_ratio h_offset v_offset rotation_mode use_model_front:is_using_model_front
      cubic_interp:get_cubic_interpolation:set_cubic_interpolation loop:has_loop tilt_enabled:is_tilt_enabled`)
  }
  if(type==='Curve3D')return new Curve3D(world,type)
  if(type==='Path3D')return new Path3D(world,type)
  return new PathFollow3D(world,type)
}
