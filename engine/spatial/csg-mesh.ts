import {Vector3} from '../value.js'
import {cross,dot,minus,normalized,plus,rad,times} from './math.js'
import {Mesh,type Material,type Surface} from './resources.js'
import {plane,stitch,type Corner,type Face} from './csg-boolean.js'
import type {BakedCSG} from './csg.js'

type Triangle={points:Corner[],normal:Vector3,face:Face}
function key(p:Corner){return [Math.fround(p.x),Math.fround(p.y),Math.fround(p.z)].join(',')}
function position(p:Corner){return new Vector3(p.x,p.y,p.z)}

// A split may introduce collinear vertices. Never emit a zero-area triangle
// into a rendering or collision surface, including at a pole of a spun shape.
function triangles(faces:Face[]){
  const out:Triangle[]=[]
  for(const face of faces){
    const vs=face.vertices
    for(let i=2;i<vs.length;i++){
      const points=[vs[0],vs[i-1],vs[i]],n=plane(points)
      if(!n)continue
      out.push({points,normal:new Vector3(n.x,n.y,n.z),face})
      if(out.length>100000)throw RangeError('CSG result exceeds 100000 triangles')
    }
  }
  return out
}

export function csgMesh(root:BakedCSG,faces:Face[]){
  const mesh=new Mesh(root.$world,'ArrayMesh'),list=triangles(stitch(faces))
  const adjacent=new Map<string,Vector3[]>(),surfaces=new Map<Material|null,Surface>()
  const smooth=new Map<string,Vector3>()
  const auto=root.autosmooth,threshold=Math.cos(root.smoothing_angle*rad)
  let work=0
  for(const {points,normal,face} of list)if(auto||face.smooth)for(const p of points){
    const id=key(p)
    if(auto){
      const normals=adjacent.get(id)
      if(normals)normals.push(normal)
      else adjacent.set(id,[normal])
    }else{
      // In particular a cone apex or a sphere pole can have thousands of
      // incident faces. The smooth normal is the same for all of them.
      const current=smooth.get(id)
      smooth.set(id,current?plus(current,normal):normal)
    }
  }
  for(const [id,sum] of smooth)if(dot(sum,sum)>0)smooth.set(id,normalized(sum))
  for(const {points,normal,face} of list){
    const material=face.material
    let s=surfaces.get(material)
    if(!s){
      s={0:[],1:[],4:[],primitive:3,material:material??undefined}
      if(root.calculate_tangents)s[2]=[]
      surfaces.set(material,s)
    }
    if(face.invert)[points[1],points[2]]=[points[2],points[1]]
    const [a,b,c]=points
    let tangent:Vector3|undefined,binormal:Vector3|undefined
    if(s[2]){
      const x=minus(position(b),position(a)),y=minus(position(c),position(a))
      const u=b.u-a.u,v=b.v-a.v,r=c.u-a.u,t=c.v-a.v,det=u*t-r*v
      if(det){
        tangent=times(minus(times(x,t),times(y,v)),1/det)
        binormal=times(minus(times(y,u),times(x,r)),1/det)
      }
    }
    for(const p of points){
      let n=normal
      if(auto&&root.smoothing_angle>.1){
        let sum=new Vector3()
        const normals=adjacent.get(key(p))!
        if((work+=normals.length)>4000000)throw RangeError('CSG autosmooth is too complex (normal test limit)')
        for(const q of normals)if(q===normal||dot(q,normal)>threshold)sum=plus(sum,q)
        if(dot(sum,sum)>0)n=normalized(sum)
      }else if(!auto&&face.smooth){
        const sum=smooth.get(key(p))!
        if(dot(sum,sum)>0)n=sum
      }
      if(face.invert)n=times(n,-1)
      s[0].push(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z))
      s[1]!.push(n.x,n.y,n.z)
      s[4]!.push(Math.fround(p.u),Math.fround(p.v))
      if(s[2]){
        let t=tangent?normalized(minus(tangent,times(n,dot(n,tangent)))):new Vector3()
        if(!dot(t,t))t=normalized(cross(n,Math.abs(n.x)<.9?new Vector3(1):new Vector3(0,1)))
        s[2].push(t.x,t.y,t.z,binormal&&dot(cross(n,t),binormal)>0?-1:1)
      }
    }
  }
  mesh.loadSurfaces([...surfaces.values()])
  return mesh
}
