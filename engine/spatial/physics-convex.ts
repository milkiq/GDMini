// Distance GJK for cylinders and user-supplied convex point sets. Retain the
// original support points so a sweep can report an actual contact position.
import {Vector3} from '../value.js'
import {cross,dot,length,minus,normalized,plus,right,times,up,back} from './math.js'
import type {Contact,Solid} from './physics-geometry.js'

interface Vertex {v:Vector3,b:Vector3}
interface Simplex {vertices:Vertex[],delta:Vector3,point:Vector3}
type Support=(n:Vector3)=>Vertex
const zero=new Vector3()
const eps=1e-6
const neg=(v:Vector3)=>times(v,-1)
const mix=(p:Vector3,q:Vector3,t:number)=>plus(p,times(minus(q,p),t))
function triangle(a:Vertex,b:Vertex,c:Vertex):Simplex|null{
  const u=minus(b.v,a.v),v=minus(c.v,a.v),n=cross(u,v),den=dot(n,n)
  if(den<1e-18)return null
  const s=dot(cross(v,a.v),n)/den,t=dot(cross(a.v,u),n)/den
  if(s< -eps||t< -eps||s+t>1+eps)return null
  const point=plus(plus(times(a.b,1-s-t),times(b.b,s)),times(c.b,t))
  return {vertices:[a,b,c],delta:times(n,dot(n,a.v)/den),point}
}
function closest(list:Vertex[]):Simplex{
  // At most four vertices. Only retain a face when the projected point has
  // non-negative barycentric coordinates. Degenerate faces reduce to edges.
  let best:Simplex={vertices:[list[0]],delta:list[0].v,point:list[0].b}
  let distance=dot(best.delta,best.delta)
  function consider(s:Simplex){
    const l=dot(s.delta,s.delta)
    if(l<distance){distance=l;best=s}
  }
  let inside=list.length===4
  for(let i=0;i<list.length;i++){
    const a=list[i]
    consider({vertices:[a],delta:a.v,point:a.b})
    for(let j=0;j<i;j++){
      const b=list[j],u=minus(b.v,a.v),d=dot(u,u)
      const t=d?-dot(a.v,u)/d:0
      if(t>0&&t<1)consider({vertices:[a,b],delta:mix(a.v,b.v,t),point:mix(a.b,b.b,t)})
      for(let k=0;k<j;k++){
        const c=list[k],s=triangle(a,b,c)
        if(s)consider(s)
        if(inside){
          const n=cross(u,minus(c.v,a.v)),toOpposite=dot(n,minus(list[6-i-j-k].v,a.v))
          if(Math.abs(toOpposite)<1e-12||dot(n,a.v)*Math.sign(toOpposite)>eps*length(n))inside=false
        }
      }
    }
  }
  return inside?{vertices:list,delta:zero,point:best.point}:best
}

interface Face {a:Vertex,b:Vertex,c:Vertex,n:Vector3,d:number}
// Expand an inscribed tetrahedron towards the origin and then the nearest
// boundary. Orient every face with respect to a fixed interior point: the
// GJK simplex can be just a segment for concentric or axial contacts.
function penetration(get:Support,seed:Simplex,last:Vector3):Contact{
  const fallback={gap:0,normal:last,point:seed.point}
  const a=get(right),b=get(neg(right)),axis=normalized(minus(a.v,b.v))
  let across=cross(axis,up)
  if(length(across)<.1)across=cross(axis,back)
  if(!length(across))return fallback
  const side=normalized(across),l=get(side),r=get(neg(side))
  const c=Math.abs(dot(side,minus(l.v,a.v)))>Math.abs(dot(side,minus(r.v,a.v)))?l:r
  const n=normalized(cross(axis,minus(c.v,a.v)))
  if(!length(n))return fallback
  const top=get(n),bottom=get(neg(n))
  const d=Math.abs(dot(n,minus(top.v,a.v)))>Math.abs(dot(n,minus(bottom.v,a.v)))?top:bottom
  if(Math.abs(dot(n,minus(d.v,a.v)))<eps)return fallback
  const center=times(plus(plus(a.v,b.v),plus(c.v,d.v)),.25)
  let faces:Face[]=[]
  function face(a:Vertex,b:Vertex,c:Vertex){
    let n=cross(minus(b.v,a.v),minus(c.v,a.v))
    const l=length(n)
    if(l<1e-10)return
    n=times(n,1/l)
    if(dot(n,minus(center,a.v))>0){const tmp=b;b=c;c=tmp;n=neg(n)}
    faces.push({a,b,c,n,d:dot(a.v,n)})
  }
  face(a,b,c);face(a,b,d);face(a,c,d);face(b,c,d)
  for(let i=0;i<40&&faces.length;i++){
    const f=faces.reduce((x,y)=>x.d<=y.d?x:y),p=get(f.n)
    if(dot(p.v,f.n)-f.d<1e-5||i===39){
      const witness=closest([f.a,f.b,f.c])
      return {normal:neg(f.n),gap:-f.d,point:witness.point}
    }
    const edges:[Vertex,Vertex][]=[]
    function border(a:Vertex,b:Vertex){
      const i=edges.findIndex(([x,y])=>a===y&&b===x)
      if(i<0)edges.push([a,b])
      else edges.splice(i,1)
    }
    faces=faces.filter(q=>{
      if(dot(q.n,minus(p.v,q.a.v))<eps)return true
      border(q.a,q.b);border(q.b,q.c);border(q.c,q.a)
      return false
    })
    if(!edges.length||edges.length>96)return fallback
    for(const [a,b] of edges)face(a,b,p)
  }
  return fallback
}

export function convexDistance(a:Solid,b:Solid,support:(s:Solid,n:Vector3)=>Vector3):Contact{
  function get(n:Vector3){
    const p=support(b,neg(n))
    return {v:minus(support(a,n),p),b:p}
  }
  let normal=normalized(minus(a.center,b.center))
  if(!length(normal))normal=right
  let s=closest([get(neg(normal))])
  for(let i=0;i<32;i++){
    const gap=length(s.delta)
    if(gap<eps)return penetration(get,s,normal)
    normal=times(s.delta,1/gap)
    const next=get(neg(normal))
    if(gap-dot(next.v,normal)<eps||s.vertices.some(v=>v.v.equals(next.v)))break
    s=closest([...s.vertices,next])
  }
  const gap=length(s.delta)
  return {gap,normal:gap?times(s.delta,1/gap):normal,point:s.point}
}
