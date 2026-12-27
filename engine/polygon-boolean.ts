// Planar arrangement of straight edges. Split at crossings, test both sides
// of each resulting edge, then trace the boundary of the requested region.
// This also removes loops formed by inward offsets around narrow notches.
import {Vector2,markPacked} from './value.js'
import {typedArray} from './collection-tags.js'
import {doubleArea} from './polygon-partition.js'

type Point={x:number;y:number}
type Edge={a:Point;b:Point;delta:Point;cuts:number[]}
type Arc={from:string;to:string;p:Point;direction:Point;used:boolean}
const grid=1e5
const eps=1e-9
const add=(a:Point,b:Point)=>({x:a.x+b.x,y:a.y+b.y})
const sub=(a:Point,b:Point)=>({x:a.x-b.x,y:a.y-b.y})
const scale=(p:Point,t:number)=>({x:p.x*t,y:p.y*t})
const dot=(p:Point,q:Point)=>p.x*q.x+p.y*q.y
const cross=(p:Point,q:Point)=>p.x*q.y-p.y*q.x
const key=(p:Point)=>Math.round(p.x*grid)+','+Math.round(p.y*grid)
const vector=(p:Point)=>new Vector2(Math.round(p.x*grid)/grid,Math.round(p.y*grid)/grid)
const packed=(path:Point[])=>markPacked(path.map(vector),35)
const paths=(polys:Vector2[][])=>typedArray(polys,'PackedVector2Array')
const along=(edge:Edge,t:number)=>add(edge.a,scale(edge.delta,t))

function edges(path:Point[],closed=true){
  const out:Edge[]=[]
  for(let i=0;i<path.length-(closed?0:1);i++){
    const a=path[i],b=path[(i+1)%path.length]
    if(key(a)!==key(b))out.push({a,b,delta:sub(b,a),cuts:[0,1]})
  }
  return out
}
function split(e:Edge,f:Edge){
  const a=e.delta,b=f.delta,c=sub(f.a,e.a)
  const det=cross(a,b)
  if(Math.abs(det)>eps){
    const s=cross(c,b)/det,t=cross(c,a)/det
    if(s< -eps||s>1+eps||t< -eps||t>1+eps)return
    if(s>eps&&s<1-eps)e.cuts.push(s)
    if(t>eps&&t<1-eps)f.cuts.push(t)
  }else if(Math.abs(cross(a,c))<eps){
    for(const [line,other] of [[e,f],[f,e]])for(const p of [other.a,other.b]){
      const t=dot(sub(p,line.a),line.delta)/dot(line.delta,line.delta)
      if(t>eps&&t<1-eps)line.cuts.push(t)
    }
  }
}
function parts(edge:Edge,visit:(p:Point,q:Point,mid:Point)=>void){
  const cuts=edge.cuts.sort((a,b)=>a-b)
  for(let i=1;i<cuts.length;i++){
    if(cuts[i]-cuts[i-1]<eps)continue
    const a=along(edge,cuts[i-1]),b=along(edge,cuts[i])
    if(key(a)!==key(b))visit(a,b,scale(add(a,b),.5))
  }
}
function winding(p:Point,lines:Edge[]){
  let result=0
  for(const {a,b,delta} of lines){
    if(a.y<=p.y&&p.y<b.y&&cross(delta,sub(p,a))>0)result++
    else if(b.y<=p.y&&p.y<a.y&&cross(delta,sub(p,a))<0)result--
  }
  return result
}
function contours(lines:Edge[],contains:(p:Point)=>boolean){
  for(let i=0;i<lines.length;i++)for(let j=i+1;j<lines.length;j++)split(lines[i],lines[j])
  const arcs=new Map<string,Arc>(),next=new Map<string,Arc[]>()
  for(const line of lines)parts(line,(p,q,mid)=>{
    const d=sub(q,p),len=Math.hypot(d.x,d.y)
    const side=scale({x:-d.y,y:d.x},Math.min(1e-6,len*.05)/len)
    const left=contains(add(mid,side)),right=contains(sub(mid,side))
    if(left===right)return
    if(!left)[p,q]=[q,p]
    const from=key(p),to=key(q),id=from+'>'+to
    if(arcs.has(id))return
    const arc={from,to,p,direction:sub(q,p),used:false}
    arcs.set(id,arc)
    let followers=next.get(from)
    if(!followers)next.set(from,followers=[])
    followers.push(arc)
  })
  const result:Vector2[][]=[]
  for(const start of arcs.values()){
    if(start.used)continue
    let current:Arc|undefined=start
    const path:Point[]=[]
    while(current){
      path.push(current.p)
      current.used=true
      if(current.to===start.from)break
      const incoming:Point=current.direction
      let best:Arc|undefined,angle=-Infinity
      for(const candidate of next.get(current.to)??[]){
        if(candidate.used)continue
        const d=candidate.direction,turn=Math.atan2(cross(incoming,d),dot(incoming,d))
        if(turn>angle){angle=turn;best=candidate}
      }
      current=best
    }
    if(!current)continue
    const clean=path.filter((v,i)=>{
      const a=sub(v,path[(i+path.length-1)%path.length]),b=sub(path[(i+1)%path.length],v)
      return Math.abs(cross(a,b))>eps
    })
    if(clean.length>=3){
      const poly=packed(clean)
      if(Math.abs(doubleArea(poly))>eps)result.push(poly)
    }
  }
  return paths(result.sort((a,b)=>Math.abs(doubleArea(b))-Math.abs(doubleArea(a))))
}
export function combinePolygons(a:Vector2[],b:Vector2[],operation:number){
  const left=edges(a),right=edges(b)
  return contours(left.concat(right),p=>{
    const x=!!(winding(p,left)&1),y=!!(winding(p,right)&1)
    return operation===0?x||y:operation===1?x&&!y:operation===2?x&&y:x!==y
  })
}
export function clipLine(line:Vector2[],mask:Vector2[],inside:boolean){
  const boundary=edges(mask),result:Vector2[][]=[]
  let chain:Point[]=[]
  const end=()=>{if(chain.length>1)result.push(packed(chain));chain=[]}
  for(const edge of edges(line,false)){
    for(const b of boundary)split(edge,b)
    parts(edge,(p,q,mid)=>{
      if(inside!==!!(winding(mid,boundary)&1)){end();return}
      if(!chain.length)chain.push(p)
      chain.push(q)
    })
  }
  end()
  return paths(result)
}

function direction(a:Point,b:Point){
  const d=sub(b,a)
  return scale(d,1/Math.hypot(d.x,d.y))
}
const normal=(d:Point)=>({x:d.y,y:-d.x})
function arc(path:Point[],center:Point,r:Point,angle:number){
  const radius=Math.hypot(r.x,r.y)
  const step=2*Math.acos(1-Math.min(.25,radius)/radius)*Math.sign(angle)
  for(let i=0;i<Math.ceil(Math.abs(angle/step));i++){
    const a=i*step,c=Math.cos(a),s=Math.sin(a)
    path.push(add(center,{x:c*r.x-s*r.y,y:s*r.x+c*r.y}))
  }
}
function join(path:Point[],p:Point,u:Point,v:Point,d:number,style:number){
  const a=scale(normal(u),d),b=scale(normal(v),d),cos=dot(u,v),sin=cross(u,v)
  if(Math.abs(sin)<eps&&cos>0){path.push(add(p,b));return}
  if(sin*d<0){
    path.push(add(p,a),p,add(p,b))
  }else if(style===1){
    arc(path,p,a,Math.atan2(sin,cos))
    path.push(add(p,b))
  }else if(style===2&&cos>-.5){
    path.push(add(p,scale(add(a,b),1/(1+cos))))
  }else{
    const trim=Math.abs(d*Math.tan(Math.atan2(sin,cos)/4))
    path.push(add(add(p,a),scale(u,trim)),sub(add(p,b),scale(v,trim)))
  }
}
function outline(points:Point[],delta:number,style:number){
  const path:Point[]=[],n=points.length
  for(let i=0;i<n;i++){
    const p=points[i]
    join(path,p,direction(points[(i+n-1)%n],p),direction(p,points[(i+1)%n]),delta,style)
  }
  return edges(path)
}
function bank(points:Point[],radius:number,style:number,end:number){
  const path:Point[]=[]
  let u=direction(points[0],points[1])
  path.push(add(points[0],scale(normal(u),radius)))
  for(let i=1;i<points.length-1;i++){
    const v=direction(points[i],points[i+1])
    join(path,points[i],u,v,radius,style)
    u=v
  }
  const last=points[points.length-1],n=scale(normal(u),radius)
  if(end===4)arc(path,last,n,Math.PI)
  else{
    const tip=end===3?add(last,scale(u,radius)):last
    path.push(add(tip,n),sub(tip,n))
  }
  return path
}
function clean(input:Vector2[]){
  const points=input.filter((p,i)=>!i||!p.equals(input[i-1]))
  if(points.length>1&&points[0].equals(points[points.length-1]))points.pop()
  return points
}
export function offsetPolygon(input:Vector2[],delta:number,style:number,cap=0){
  if(!Number.isFinite(delta)||![0,1,2].includes(style)||![0,1,2,3,4].includes(cap))
    throw RangeError('Invalid polygon offset arguments')
  const points=clean(input),radius=Math.abs(delta)
  if(points.length<(cap?2:3))return paths([])
  let lines:Edge[]
  if(!cap){
    if(!radius)return paths([packed(points)])
    const clockwise=doubleArea(points)<0
    if(clockwise)points.reverse()
    lines=outline(points,delta,style)
    const result=contours(lines,p=>winding(p,lines)>0)
    if(clockwise)for(const contour of result)contour.reverse()
    return result
  }
  if(!radius)return paths([])
  if(cap===1&&doubleArea(points)){
    if(doubleArea(points)<0)points.reverse()
    const outer=outline(points,radius,style),inner=outline(points,-radius,style)
    return contours(outer.concat(inner),p=>winding(p,outer)>0&&winding(p,inner)<=0)
  }
  const end=cap===1?3:cap
  lines=edges(bank(points,radius,style,end).concat(bank(points.reverse(),radius,style,end)))
  return contours(lines,p=>winding(p,lines)>0)
}
