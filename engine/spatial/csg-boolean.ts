// Keep intersections in double precision until the final mesh is written.
// Each convex face carries its own UV seam and material through every cut.
import type {Material} from './resources.js'
import type {Transform3D} from './math.js'
import {Vector3} from '../value.js'

export type Corner={x:number,y:number,z:number,u:number,v:number}
export type Face={vertices:Corner[],smooth:boolean,invert:boolean,material:Material|null,cut?:boolean}
type Plane={x:number,y:number,z:number,d:number}
type Bounds={min:number[],max:number[]}
const axes=['x','y','z'] as const

// Godot faces wind clockwise when viewed from outside the solid.
export function plane(vertices:Corner[]):Plane|null{
  const a=vertices[0]
  for(let i=2;i<vertices.length;i++){
    const b=vertices[i],c=vertices[i-1]
    const x=(b.y-a.y)*(c.z-a.z)-(b.z-a.z)*(c.y-a.y)
    const y=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)
    const z=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
    const size=Math.hypot(x,y,z)
    if(size>1e-16)return {x:x/size,y:y/size,z:z/size,d:(x*a.x+y*a.y+z*a.z)/size}
  }
  return null
}

export function transformed(faces:Face[],t:Transform3D){
  const det=t.basis.determinant()
  if(!Number.isFinite(det)||det===0)throw Error('CSG operand needs a finite, invertible transform')
  return faces.map(f=>{
    const vertices=f.vertices.map(p=>{
      const q=t.transform(new Vector3(p.x,p.y,p.z))
      return {x:q.x,y:q.y,z:q.z,u:p.u,v:p.v}
    })
    if(det<0)vertices.reverse()
    return {...f,vertices}
  })
}

export function bounds(faces:Face[]):Bounds{
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(const f of faces)for(const p of f.vertices)for(let i=0;i<3;i++){
    const x=p[axes[i]]
    if(!Number.isFinite(x))throw Error('CSG requires finite vertices')
    if(x<min[i])min[i]=x
    if(x>max[i])max[i]=x
  }
  return {min,max}
}

function distance(p:Corner,n:Plane){return n.x*p.x+n.y*p.y+n.z*p.z-n.d}
function blend(a:Corner,b:Corner,t:number):Corner{
  return {x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y),z:a.z+t*(b.z-a.z),
    u:a.u+t*(b.u-a.u),v:a.v+t*(b.v-a.v)}
}

// For an oriented boundary the empty half-space is in front, the solid
// half-space behind. Build only branches reached by a candidate polygon.
// Iterative traversal also handles a long chain of convex supporting planes.
class Partition {
  front?:Partition
  back?:Partition
  readonly normal:Plane
  constructor(private faces:Face[],private readonly job:Cut){
    this.normal=plane(faces[0].vertices)!
  }
  expand(){
    if(!this.faces.length)return
    const plus:Face[]=[],minus:Face[]=[]
    for(let i=1;i<this.faces.length;i++)this.job.split(this.faces[i],this.normal,plus,minus,0)
    if(plus.length)this.front=new Partition(plus,this.job)
    if(minus.length)this.back=new Partition(minus,this.job)
    this.faces=[]
  }
}

class Cut {
  private tests=0
  private splits=0
  constructor(private readonly epsilon:number){}
  // A coplanar boundary is classified at a small offset along its own
  // normal. A zero offset means we are building the partition itself.
  split(f:Face,n:Plane,plus:Face[],minus:Face[],side:number){
    if(++this.tests>4000000)throw RangeError('CSG boolean is too complex (plane test limit)')
    const vs=f.vertices,e=this.epsilon
    let front=false,back=false
    for(const p of vs){
      const d=distance(p,n)
      if(d>e)front=true
      if(d< -e)back=true
    }
    if(!front&&!back){
      if(side){
        const m=plane(vs)!
        if(side*(m.x*n.x+m.y*n.y+m.z*n.z)>0)plus.push(f)
        else minus.push(f)
      }
    }else if(!back)plus.push(f)
    else if(!front)minus.push(f)
    else{
      if(++this.splits>50000)throw RangeError('CSG boolean is too complex (face split limit)')
      const a:Corner[]=[],b:Corner[]=[]
      let last=vs[vs.length-1],d=distance(last,n)
      for(const p of vs){
        const next=distance(p,n)
        if(d>e&&next< -e||d< -e&&next>e){
          const intersection=blend(last,p,d/(d-next))
          a.push(intersection);b.push(intersection)
        }
        if(next>= -e)a.push(p)
        if(next<=e)b.push(p)
        last=p;d=next
      }
      if(a.length>=3&&plane(a))plus.push({...f,vertices:a,cut:true})
      if(b.length>=3&&plane(b))minus.push({...f,vertices:b,cut:true})
    }
  }
  keep(faces:Face[],tree:Partition,inside:boolean,side:number){
    const stack:[Face[],Partition][]=[[faces,tree]],out:Face[]=[]
    while(stack.length){
      const [list,node]=stack.pop()!
      if(!list.length)continue
      node.expand()
      const front:Face[]=[],back:Face[]=[]
      for(const f of list)this.split(f,node.normal,front,back,side)
      if(node.front)stack.push([front,node.front])
      else if(!inside)for(const f of front)out.push(f)
      if(node.back)stack.push([back,node.back])
      else if(inside)for(const f of back)out.push(f)
    }
    return out
  }
}

export function combine(a:Face[],b:Face[],operation:number):Face[]{
  if(!a.length||!b.length)return operation===0?a.concat(b):operation===1?[]:a
  const left=bounds(a),right=bounds(b)
  let span=0
  for(let i=0;i<3;i++){
    if(left.min[i]>right.max[i]||right.min[i]>left.max[i])
      return operation===0?a.concat(b):operation===1?[]:a
    span=Math.max(span,left.max[i]-left.min[i],right.max[i]-right.min[i])
  }
  const cut=new Cut(Math.max(1e-9,span*1e-7)),tree=new Partition(a,cut)
  // Prefer A on coincident surfaces. B must pass the classification on
  // both sides to avoid doubled faces, including opposite-facing contacts.
  const result=cut.keep(a,new Partition(b,cut),operation===1,operation===0?1:-1)
  const first=cut.keep(b,tree,operation!==0,1)
  for(const f of cut.keep(first,tree,operation!==0,-1))
    result.push(operation===2?{...f,vertices:f.vertices.slice().reverse()}:f)
  return result
}

// A partition plane can end at the middle of another polygon's edge. Split
// those edges as well so the result can be reused as a closed CSGMesh3D.
// UVs are interpolated on the receiving face, not copied across a seam.
export function stitch(input:Face[]):Face[]{
  if(!input.some(f=>f.cut))return input
  const {min,max}=bounds(input)
  const epsilon=Math.min(1e-5,Math.max(1e-9,...max.map((v,i)=>(v-min[i])*2e-7)))
  const cells=new Map<string,number>(),points:Corner[]=[]
  function index(p:Corner){
    const x=Math.floor(p.x/epsilon),y=Math.floor(p.y/epsilon),z=Math.floor(p.z/epsilon)
    const cell=x+','+y+','+z,known=cells.get(cell)
    if(known!==undefined)return known
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
      const id=cells.get([x+i,y+j,z+k].join(','))
      if(id===undefined)continue
      const q=points[id]
      if(Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<=epsilon)return id
    }
    const id=points.length
    cells.set(cell,id);points.push(p)
    return id
  }
  const triangles:{face:Face,ids:number[]}[]=[],open=new Map<string,[number,number]>()
  for(const face of input){
    const ids=face.vertices.map(index)
    for(let i=2;i<ids.length;i++){
      const indexes=[ids[0],ids[i-1],ids[i]]
      if(new Set(indexes).size<3)continue
      const vertices=[face.vertices[0],face.vertices[i-1],face.vertices[i]].map((p,k)=>{
        const q=points[indexes[k]]
        return p===q?p:{...p,x:q.x,y:q.y,z:q.z}
      })
      if(!plane(vertices))continue
      triangles.push({face:{...face,vertices},ids:indexes})
      for(let k=0;k<3;k++){
        const a=indexes[k],b=indexes[(k+1)%3]
        if(!open.delete(b+'/'+a))open.set(a+'/'+b,[a,b])
      }
    }
  }
  const ends=new Set<Corner>()
  for(const [a,b] of open.values()){ends.add(points[a]);ends.add(points[b])}
  const sorted=axes.map(k=>[...ends].sort((a,b)=>a[k]-b[k]))
  let work=0
  function split(a:Corner,b:Corner){
    const delta=axes.map(k=>b[k]-a[k])
    const magnitude=delta.map(Math.abs),axis=magnitude.indexOf(Math.max(...magnitude))
    const k=axes[axis],list=sorted[axis],lo=Math.min(a[k],b[k]),hi=Math.max(a[k],b[k])
    let start=0,end=list.length
    while(start<end){
      const mid=(start+end)>>1
      if(list[mid][k]<=lo)start=mid+1
      else end=mid
    }
    const cuts:Corner[]=[]
    for(let i=start;i<list.length&&list[i][k]<hi;i++){
      if(++work>4000000)throw RangeError('CSG boolean is too complex (edge repair limit)')
      const q=list[i],t=(q[k]-a[k])/delta[axis]
      if(Math.abs(a.x+delta[0]*t-q.x)>epsilon||Math.abs(a.y+delta[1]*t-q.y)>epsilon||
         Math.abs(a.z+delta[2]*t-q.z)>epsilon)continue
      cuts.push({...q,u:a.u+t*(b.u-a.u),v:a.v+t*(b.v-a.v)})
    }
    return a[k]<b[k]?cuts:cuts.reverse()
  }
  const out:Face[]=[]
  for(const {face,ids} of triangles){
    const parts=[face.vertices]
    for(let i=0;i<3;i++){
      const j=(i+1)%3
      if(!open.has(ids[i]+'/'+ids[j]))continue
      const a=face.vertices[i],b=face.vertices[j],cuts=split(a,b)
      if(!cuts.length)continue
      const pos=parts.findIndex(p=>p.includes(a)&&p.includes(b))
      const part=parts.splice(pos,1)[0],other=part.find(q=>q!==a&&q!==b)!
      let last=a
      for(const q of cuts){parts.push([last,q,other]);last=q}
      parts.push([last,b,other])
    }
    for(const vertices of parts)out.push({...face,vertices})
  }
  return out
}
