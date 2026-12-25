// 2D strip construction follows Godot 4.8 scene/2d/line_builder.cpp and
// core/math/geometry_2d.h (Godot contributors, MIT, see ../Godot-MIT.txt).
import {Vector2,Color,vectorDot,vectorDistance,vectorLengthSquared} from './value.js'
import type {Texture,TriangleMesh} from './ports.js'
import type {Curve,Gradient} from './curve.js'

type Style={
  width:number;closed:boolean;width_curve:Curve|null;gradient:Gradient|null
  texture:Texture|null;texture_mode:number;joint_mode:number;sharp_limit:number
  begin_cap_mode:number;end_cap_mode:number;round_precision:number
}
export type Stroke={points:Vector2[];mesh:TriangleMesh}
const f=Math.fround
const normal=(v:Vector2)=>new Vector2(v.y,-v.x)
const radial=(angle:number,r:number)=>new Vector2(Math.cos(angle),Math.sin(angle)).times(r)
const cross=(a:Vector2,b:Vector2)=>f(f(a.x*b.y)-f(a.y*b.x))

// Intersect finite inner edges. Extending them to infinite rays would add
// spurious miters at very short segments or nearly reversing turns.
function intersection(a:Vector2,b:Vector2,c:Vector2,d:Vector2){
  const edge=b.minus(a),len=vectorLengthSquared(edge)
  if(!len)return
  const basis=new Vector2(edge.x/len,edge.y/len)
  const start=c.minus(a),end=d.minus(a)
  const y0=cross(basis,start),y1=cross(basis,end)
  if(Math.min(y0,y1)>1e-5||Math.max(y0,y1)<-1e-5||Math.abs(y0-y1)<1e-5*Math.max(1,Math.abs(y0)))return
  const x1=vectorDot(basis,end)
  const t=f(x1+f(f(f(vectorDot(basis,start)-x1)*y1)/f(y1-y0)))
  if(t>=0&&t<=1)return a.plus(edge.times(t))
}

export function lineMesh(path:Vector2[],s:Style):Stroke{
  const points:Vector2[]=[],indices:number[]=[],mesh:TriangleMesh={indices}
  const result={points,mesh}
  const n=path.length,loop=s.closed&&n>2,h=s.width/2
  const curve=s.width_curve,gradient=s.gradient,tex=s.texture
  const aspect=tex?f(tex.width/tex.height):1
  if(tex)mesh.texture=tex
  if(s.texture_mode)mesh.uv=[]
  if(gradient)mesh.colors=[]
  const at=(i:number)=>path[(i+n)%n]
  const half=(x:number)=>curve?f(h*curve.sample_baked(f(x))):h
  const first=half(0),last=half(1)
  const start=loop?0:s.begin_cap_mode,end=loop?0:s.end_cap_mode
  let length=0
  for(let i=1;i<=n-1+Number(loop);i++)length=f(length+vectorDistance(at(i-1),at(i)))
  if(start)length=f(length+first)
  if(end)length=f(length+last)
  if(length<1e-5&&(gradient||curve||s.texture_mode))return result
  const u=(d:number)=>s.texture_mode===1?f(d/f(s.width*aspect)):s.texture_mode===2?f(d/length):0
  let color=gradient?.get_color(0)??new Color()
  function append(p:Vector2,x:number,y:number){
    mesh.uv?.push(new Vector2(x,y));mesh.colors?.push(color)
    return points.push(p)-1
  }
  let up=-1,down=-1
  function pair(a:Vector2,b:Vector2,x:number,connect=true){
    const i=append(a,x,0),j=append(b,x,1)
    if(connect&&up>=0)indices.push(up,j,down,up,i,j)
    up=i;down=j
  }
  function cap(center:Vector2,v:Vector2,sign:number,x:number,width:number){
    const pivot=append(center,x,.5),angle=Math.atan2(v.y,v.x),radius=v.length()
    for(let i=0;i<=s.round_precision;i++){
      const turn=sign*Math.PI*i/s.round_precision
      const k=append(center.plus(radial(angle+turn,radius)),x+width*.5*Math.sin(turn),.5-.5*Math.cos(turn))
      if(i)indices.push(pivot,k-1,k)
    }
  }
  function joint(center:Vector2,outer:Vector2,upper:boolean,round:boolean,x:number){
    const inside=upper?up:down
    let from=upper?down:up
    function triangle(to:Vector2){
      const k=append(to,x,upper?1:0)
      indices.push(from,k,inside);from=k
    }
    if(round){
      const a=points[from].minus(center),b=outer.minus(center),angle=Math.atan2(a.y,a.x)
      const arc=Math.atan2(cross(a,b)||0,vectorDot(a,b)),step=Math.PI/s.round_precision
      for(let i=1;i*step<Math.abs(arc);i++)triangle(center.plus(radial(angle+i*step*Math.sign(arc),a.length())))
    }
    triangle(outer)
    if(upper)down=from;else up=from
  }
  let distance=start?first:0
  let direction=loop?at(0).minus(at(-1)).normalized():at(1).minus(at(0)).normalized()
  let prev=normal(direction)
  if(!loop){
    const center=start===1?at(0).minus(direction.times(first)):at(0)
    const offset=prev.times(first)
    const x=start===2?u(s.texture_mode===2?2*first:first):0
    if(start===2)cap(center,offset,-1,x,x*2)
    pair(center.plus(offset),center.minus(offset),x)
  }
  let closure:{center:Vector2;radius:Vector2}|undefined
  for(let i=loop?0:1;i<=(loop?n:n-2);i++){
    const a=at(i-1),b=at(i),c=at(i+1)
    const forward=c.minus(b).normalized(),next=normal(forward)
    if(i)distance=f(distance+vectorDistance(a,b))
    const t=length?f(distance/length):0,r=half(t),x=u(distance)
    if(gradient)color=i?gradient.sample(t):new Color()
    if(i===n&&closure){
      const v=closure.radius.times(first?r/first:0)
      pair(closure.center.plus(v),closure.center.minus(v),x)
      break
    }
    const upper=vectorDot(prev,forward)>0
    const oldOffset=prev.times(r),newOffset=next.times(r)
    const p=upper?oldOffset:oldOffset.times(-1),q=upper?newOffset:newOffset.times(-1)
    const hit=intersection(a.plus(p),b.plus(p),b.plus(q),c.plus(q))
    const sharp=hit&&s.joint_mode===0&&vectorLengthSquared(hit.minus(b))<=r*r*s.sharp_limit*s.sharp_limit
    const outer=sharp?b.times(2).minus(hit):b.minus(p)
    const inner=hit??b.plus(p)
    const top=upper?inner:outer,bottom=upper?outer:inner
    if(!i&&curve&&!sharp)closure={center:top.plus(bottom).times(.5),radius:top.minus(bottom).times(.5)}
    pair(top,bottom,x)
    if(!sharp&&i!==n){
      joint(b,b.minus(q),upper,s.joint_mode===2,x)
      if(!hit)pair(b.plus(newOffset),b.minus(newOffset),x,false)
    }
    prev=next;direction=forward
  }
  if(!loop){
    distance=f(distance+vectorDistance(at(n-2),at(n-1)))
    if(gradient)color=gradient.get_color(gradient.get_point_count()-1)
    const center=end===1?at(n-1).plus(direction.times(last)):at(n-1)
    const offset=prev.times(last),x=u(end===1?f(distance+last):distance)
    pair(center.plus(offset),center.minus(offset),x)
    if(end===2)cap(center,offset,1,x,u(2*last))
  }
  return result
}
