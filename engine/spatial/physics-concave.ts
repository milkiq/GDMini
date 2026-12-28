// A concave shape is a hollow triangle surface. Keep it as a single shape
// in the space so shared edges don't duplicate Area or shape-query hits.
import {Vector3} from '../value.js'
import {Basis,Transform3D,cross,dot,length,minus,normalized,times} from './math.js'
import {array} from './containers.js'
import {Shape,accessors} from './physics-objects.js'
import {at,epsilon,nearby,point,separation,sweep,zero,type Contact,type Hit,type Solid} from './physics-geometry.js'

type Triangle={a:Vector3,b:Vector3,c:Vector3,normal:Vector3,index:number,hull:Solid}
type Branch={box:Solid,faces?:Triangle[],left?:Branch,right?:Branch}
const axes=['x','y','z'] as const
const basis=/* @__PURE__ */new Basis()
function box(lo:number[],hi:number[]):Solid{
  const center=new Vector3((lo[0]+hi[0])/2,(lo[1]+hi[1])/2,(lo[2]+hi[2])/2)
  const half=new Vector3((hi[0]-lo[0])/2,(hi[1]-lo[1])/2,(hi[2]-lo[2])/2)
  return {kind:'box',center,basis,half,extent:half,radius:0}
}
function tree(faces:Triangle[]):Branch{
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(const {hull} of faces)for(let i=0;i<3;i++){
    const k=axes[i],p=hull.center[k],r=hull.extent[k]
    lo[i]=Math.min(lo[i],p-r);hi[i]=Math.max(hi[i],p+r)
  }
  const bounds=box(lo,hi)
  if(faces.length<=8)return {box:bounds,faces}
  const {x,y,z}=bounds.extent,k=x>=y&&x>=z?'x':y>=z?'y':'z'
  faces.sort((a,b)=>a.hull.center[k]-b.hull.center[k])
  const mid=faces.length>>1
  return {box:bounds,left:tree(faces.slice(0,mid)),right:tree(faces.slice(mid))}
}
function inside(f:Triangle,p:Vector3){
  const {a,b,c,normal:n}=f
  return dot(n,cross(minus(p,a),minus(b,a)))>=-epsilon&&
    dot(n,cross(minus(p,b),minus(c,b)))>=-epsilon&&dot(n,cross(minus(p,c),minus(a,c)))>=-epsilon
}
function front(f:Triangle,p:Vector3){return dot(f.normal,minus(p,f.a))>=-epsilon}

class TriangleMesh {
  constructor(private readonly root:Branch,private readonly backfaces:boolean){}
  private visit(s:Solid,motion:Vector3,margin:()=>number,accept:(f:Triangle)=>void){
    const stack=[this.root]
    while(stack.length){
      const branch=stack.pop()!
      if(!nearby(s,branch.box,motion,margin()+epsilon))continue
      if(branch.faces){
        for(const f of branch.faces)if(nearby(s,f.hull,motion,margin()+epsilon))accept(f)
      }else stack.push(branch.right!,branch.left!)
    }
  }
  ray(from:Vector3,to:Vector3,backfaces:boolean):Hit|null{
    const motion=minus(to,from)
    let hit:Hit|null=null
    this.visit(point(from),motion,()=>0,f=>{
      const den=dot(f.normal,motion)
      if(!den||den>0&&!(backfaces&&this.backfaces))return
      const t=dot(f.normal,minus(f.a,from))/den
      if(t<0||t>1||hit&&hit.fraction<=t)return
      const p=at(from,motion,t)
      if(inside(f,p))hit={fraction:t,normal:den<0?f.normal:times(f.normal,-1),point:p,gap:0,face:f.index}
    })
    return hit
  }
  contact(s:Solid):Contact{
    if(s.mesh)throw Error('ConcavePolygonShape3D requires a convex query shape')
    let best:Contact={gap:Infinity,normal:zero,point:zero}
    this.visit(s,zero,()=>Math.max(0,best.gap),f=>{
      if(!this.backfaces&&!front(f,s.center))return
      const c=separation(s,f.hull)
      if(c.gap<best.gap)best=c
    })
    return best
  }
  sweep(s:Solid,motion:Vector3,margin:number,initial:boolean):Hit|null{
    let best:Hit|null=null
    this.visit(s,motion,()=>margin,f=>{
      if(!this.backfaces&&!front(f,s.center))return
      const hit=sweep(s,f.hull,motion,margin,initial)
      if(hit&&(!best||hit.fraction<best.fraction))best=hit
    })
    return best
  }
}

export function triangleSolid(data:Vector3[],pose:Transform3D,backfaces=false):Solid|null{
  const faces:Triangle[]=[]
  for(let i=0;i<data.length;i+=3){
    const a=pose.transform(data[i]),b=pose.transform(data[i+1]),c=pose.transform(data[i+2])
    const normal=normalized(cross(minus(c,a),minus(b,a)))
    if(!length(normal))continue
    const hull=box(axes.map(k=>Math.min(a[k],b[k],c[k])),axes.map(k=>Math.max(a[k],b[k],c[k])))
    hull.kind='hull';hull.points=[minus(a,hull.center),minus(b,hull.center),minus(c,hull.center)]
    faces.push({a,b,c,normal,index:i/3,hull})
  }
  if(!faces.length)return null
  const root=tree(faces)
  return {...root.box,kind:'mesh',mesh:new TriangleMesh(root,backfaces)}
}

export class ConcaveShape extends Shape {
  private $faces:Vector3[]=[]
  private $cache?:{pose:Transform3D,backfaces:boolean,solid:Solid|null}
  $facesVersion=0
  backface_collision=false
  get data(){return this.get_faces()}
  set data(v:Vector3[]){this.set_faces(v)}
  get_faces(){return array('PackedVector3Array',this.$faces.slice())}
  set_faces(v:Vector3[]){
    if(v.length%3||v.some(p=>!(p instanceof Vector3)||!Number.isFinite(p.x+p.y+p.z)))
      throw TypeError('ConcavePolygonShape3D requires complete finite triangles')
    this.$faces=v.slice();this.$cache=undefined;this.$facesVersion++
  }
  $solid(pose:Transform3D){
    const old=this.$cache,backfaces=this.backface_collision
    if(old&&old.backfaces===backfaces&&old.pose.equals(pose))return old.solid
    const solid=triangleSolid(this.$faces,pose,backfaces)
    this.$cache={pose,backfaces,solid}
    return solid
  }
  override duplicate(){
    const shape=super.duplicate() as ConcaveShape
    shape.set_faces(this.$faces)
    return shape
  }
}
accessors(ConcaveShape,'backface_collision:is_backface_collision_enabled:set_backface_collision_enabled')
