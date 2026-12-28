// Godot 4.8 CSG winding, segment counts and UV layouts (Godot MIT, see
// Godot-MIT.txt). These are different from the corresponding PrimitiveMesh.
import {Vector2,Vector3} from '../value.js'
import {Basis,Transform3D,minus,dot,normalized,rad,times,up} from './math.js'
import {triangulate} from './geometry.js'
import {plane,type Corner,type Face} from './csg-boolean.js'
import type {BakedCSG} from './csg.js'
import type {Path3D} from './path.js'
import type {Material,Mesh} from './resources.js'
declare const GDMINI_SPATIAL_PATH:boolean

const tau=2*Math.PI
const corner=(x:number,y:number,z:number,u:number,v:number):Corner=>({x,y,z,u,v})
function limit(n:number){
  if(!Number.isSafeInteger(n)||n<0||n>100000)throw RangeError('CSG primitive exceeds 100000 triangles')
}
type Emit=(vertices:Corner[],smooth?:boolean,material?:Material|null)=>void

function meshFaces(mesh:Mesh,override:Material|null,emit:Emit){
  const edges=new Map<string,number>()
  let total=0
  for(const [index,s] of mesh.get_surfaces().entries()){
    if((s.primitive??3)!==3)continue
    const p=s[0],n=s[1],uv=s[4],ix=s[12],count=ix?.length||p.length/3
    if(count%3)throw Error('CSGMesh3D needs complete triangles')
    limit(total+=count/3)
    const material=override??mesh.surface_get_material(index)
    for(let i=0;i<count;i+=3){
      const vertices:Corner[]=[]
      let smooth=false
      for(let j=0;j<3;j++){
        const k=ix?.[i+j]??i+j,h=ix?.[i]??i
        if(!Number.isInteger(k)||k<0||3*k+2>=p.length)throw Error('Invalid CSGMesh3D index')
        vertices.push(corner(p[3*k],p[3*k+1],p[3*k+2],uv?.[2*k]??0,uv?.[2*k+1]??0))
        if(n)for(let l=0;l<3;l++)if(Math.abs(n[3*k+l]-n[3*h+l])>1e-5)smooth=true
      }
      if(!plane(vertices))continue
      // Index splits at UV seams do not constitute open edges.
      const ids=vertices.map(p=>[p.x,p.y,p.z].map(x=>Math.round(x*1e6)).join(','))
      for(let j=0;j<3;j++){
        const edge=ids[j]+'/'+ids[(j+1)%3]
        edges.set(edge,(edges.get(edge)??0)+1)
      }
      emit(vertices,smooth,material)
    }
  }
  for(const [key,count] of edges){
    const [a,b]=key.split('/')
    if(count!==1||edges.get(b+'/'+a)!==1)throw Error('CSGMesh3D requires a closed, consistently wound triangle mesh')
  }
}

type Section={pose:Transform3D,u:number}
export function pathFor(n:BakedCSG){
  const target=n.get_node_or_null(n.path_node) as Path3D|null
  return target?.$kind==='Path3D'?target:null
}
function pathSections(n:BakedCSG,points:number):Section[]{
  const path=pathFor(n),curve=path?.curve
  if(!path||!curve||curve.point_count<2)throw Error('CSG path_node needs a Path3D with at least two Curve3D points')
  if(!Number.isFinite(n.path_interval)||n.path_interval<=0)throw RangeError('CSG path_interval must be positive and finite')
  const size=curve.get_baked_length(),joined=n.path_joined
  const steps=n.path_interval_type===0?Math.max(1,Math.ceil(size/n.path_interval)):
    Math.ceil(curve.point_count/n.path_interval)-1
  if(!size||steps<1)throw Error('CSG path needs a nonzero length and at least one interval')
  const segments=steps+(joined?1:0)
  limit(2*segments*points)
  const base=n.path_local?new Transform3D():path.global_transform
  const sections:Section[]=[]
  const scale=n.path_u_distance>0?size/n.path_u_distance:1
  const angle=Math.cos(n.path_simplify_angle*rad)
  let previous:Vector3|undefined
  for(let i=0;i<=segments;i++){
    const distance=(i>steps?0:i)*size/steps
    const pose=curve.sample_baked_with_rotation(distance),point=pose.origin
    const before=curve.sample_baked((i?i-1:joined?steps:0)*size/steps)
    const after=curve.sample_baked((i===segments?(joined?1:i):i+1)*size/steps)
    const direction=n.path_rotation===0?new Vector3(0,0,-1):
      n.path_rotation_accurate?times(pose.basis.z,-1):minus(after,before)
    const vertical=n.path_rotation===2?curve.sample_baked_up_vector(distance,true):up
    if(i>0&&n.path_simplify_angle>0){
      const axis=normalized(minus(point,before))
      if(previous&&dot(axis,previous)>angle)sections.pop()
      else previous=axis
    }
    const frame=new Transform3D(Basis.looking_at(direction,vertical),point)
    sections.push({pose:base.compose(frame),u:i*scale/segments})
  }
  return sections
}

function polygon(n:BakedCSG,emit:Emit){
  const p:Vector2[]=n.polygon.slice(),count=p.length
  if(count<3)return
  if(count>2048)throw RangeError('CSGPolygon3D exceeds 2048 outline points')
  let area=0,x=Infinity,y=Infinity,w=-Infinity,h=-Infinity
  for(let i=0;i<count;i++){
    const a=p[i],b=p[(i+1)%count]
    area+=a.x*b.y-a.y*b.x
    x=Math.min(x,a.x);y=Math.min(y,a.y);w=Math.max(w,a.x);h=Math.max(h,a.y)
  }
  if(area>0)p.reverse()
  const cap=triangulate(p)
  if(!cap.length||!area)throw Error('CSGPolygon3D needs a simple, non-degenerate outline')
  const capped=n.mode===0||n.mode===1&&n.spin_degrees<360||n.mode===2&&!n.path_joined
  const sections:Section[]=[]
  if(n.mode===2){
    if(typeof GDMINI_SPATIAL_PATH!=='undefined'&&!GDMINI_SPATIAL_PATH)
      throw Error('CSGPolygon3D path mode requires the Path3D module')
    for(const section of pathSections(n,count))sections.push(section)
  }else{
    const steps=n.mode===1?n.spin_sides:1
    limit(2*steps*count)
    for(let i=0;i<=steps;i++){
      const u=i/steps
      const pose=n.mode===0?new Transform3D(undefined,new Vector3(0,0,-u*n.depth)):
        new Transform3D(Basis.fromAxis(up,(!capped&&i===steps?0:u*n.spin_degrees)*rad))
      sections.push({pose,u:n.path_u_distance>0?u/n.path_u_distance:u})
    }
  }
  const pt=(s:Section,i:number,u:number,v:number)=>{
    const q=s.pose.transform(new Vector3(p[i].x,p[i].y,0))
    return corner(q.x,q.y,q.z,u,v)
  }
  const end=(s:Section,front:boolean)=>{
    for(let j=0;j<cap.length;j+=3){
      const vs=cap.slice(j,j+3).map(i=>{
        const u=.5*(p[i].x-x)/(w-x)
        return pt(s,i,front?u:1-u,1-.5*(p[i].y-y)/(h-y))
      })
      emit(front?vs.reverse():vs,false)
    }
  }
  if(capped)end(sections[0],true)
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],b=sections[i],reset=n.mode===2&&!n.path_continuous_u
    const u=reset?0:a.u,t=reset?1:b.u
    for(let j=0;j<count;j++){
      const k=(j+1)%count,v=j/(2*count),z=(j+1)/(2*count)
      const q=pt(a,j,u,v),r=pt(b,j,t,v),s=pt(b,k,t,z),l=pt(a,k,u,z)
      emit([q,r,s]);emit([s,l,q])
    }
  }
  if(capped)end(sections[sections.length-1],false)
}

export function primitiveFaces(n:BakedCSG):Face[]{
  const faces:Face[]=[]
  const emit:Emit=(vertices,smooth=n.smooth_faces??false,material=n.material)=>{
    if(plane(vertices))faces.push({vertices,smooth,invert:n.flip_faces,material})
  }
  switch(n.$kind){
    case 'CSGCombiner3D':break
    case 'CSGMesh3D':if(n.mesh)meshFaces(n.mesh,n.material,emit);break
    case 'CSGPolygon3D':polygon(n,emit);break
    case 'CSGBox3D':{
      const size=[n.size.x/2,n.size.y/2,n.size.z/2]
      if(!size.every(x=>x!==0))break
      for(let axis=0;axis<3;axis++)for(const sign of [1,-1]){
        const vertices:Corner[]=[]
        for(const [u,v] of [[0,0],[0,1],[1,1],[1,0]]){
          const q=[0,0,0]
          q[axis]=sign;q[(axis+1)%3]=1-2*u;q[(axis+2)%3]=sign*(1-2*v)
          vertices.push(corner(q[0]*size[0],q[1]*size[1],q[2]*size[2],u,v))
        }
        emit(vertices,false)
      }
      break
    }
    case 'CSGSphere3D':{
      const count=n.radial_segments,rings=n.rings,r=n.radius
      limit(2*count*rings)
      const at=(i:number,j:number)=>{
        const u=i/count,v=j/rings,a=(i%count)*tau/count,h=v*Math.PI
        const radius=j===0||j===rings?0:r*Math.sin(h)
        return corner(radius*Math.sin(a),r*Math.cos(h),radius*Math.cos(a),u,v)
      }
      for(let j=0;j<rings;j++)for(let i=0;i<count;i++){
        const a=at(i,j),b=at(i+1,j),c=at(i+1,j+1),d=at(i,j+1)
        if(j>0)emit([a,b,c])
        if(j+1<rings)emit([c,d,a])
      }
      break
    }
    case 'CSGCylinder3D':{
      const count=n.sides,r=n.radius,h=n.height/2
      limit(4*count)
      if(!r||!h)break
      const at=(i:number,top:boolean)=>{
        const u=i%count/count,s=top&&n.cone?0:r
        return corner(Math.cos(tau*u)*s,top?h:-h,Math.sin(tau*u)*s,u,+top)
      }
      for(let i=0;i<count;i++){
        const a=at(i,false),b=at(i+1,false),c=at(i+1,true),d=at(i,true)
        emit([a,b,c])
        if(!n.cone)emit([c,d,a])
        const u=.5+.5*b.x/r,v=.5+.5*a.x/r
        emit([{...b,u,v:0},{...a,u:v,v:0},corner(0,-h,0,.5,.5)],false)
        if(!n.cone)emit([{...d,u,v:0},{...c,u:v,v:0},corner(0,h,0,.5,.5)],false)
      }
      break
    }
    case 'CSGTorus3D':{
      const sides=n.sides,rings=n.ring_sides
      const mid=(n.inner_radius+n.outer_radius)/2,r=Math.abs(n.inner_radius-n.outer_radius)/2
      if(!r)break
      limit(2*sides*rings)
      const at=(i:number,j:number)=>{
        const u=i%sides/sides,v=j%rings/rings,s=mid+r*Math.cos(tau*v)
        return corner(Math.cos(tau*u)*s,r*Math.sin(tau*v),Math.sin(tau*u)*s,u,v)
      }
      for(let i=0;i<sides;i++)for(let j=0;j<rings;j++){
        const a=at(i,j),b=at(i,j+1),c=at(i+1,j+1),d=at(i+1,j)
        emit([a,c,b]);emit([d,c,a])
      }
      break
    }
    default:throw Error('Unsupported runtime CSG shape '+n.$kind)
  }
  return faces
}
