// Procedural geometry for script-created meshes and edits to imported
// primitives. Keep the 4.8 PrimitiveMesh UV seams, tangent directions and
// clockwise index order (Godot MIT, see Godot-MIT.txt).
import type {Mesh,Surface} from './resources.js'

const tau=2*Math.PI
const divisions=(n:number)=>1+Math.max(0,Math.trunc(n))

export function primitive(mesh:Mesh):Surface{
  const p:number[]=[],normal:number[]=[],tangent:number[]=[],uv:number[]=[],indices:number[]=[]
  function point(x:number,y:number,z:number,nx:number,ny:number,nz:number,
                 tx:number,ty:number,tz:number,u:number,v:number){
    p.push(x,y,z)
    normal.push(nx,ny,nz)
    tangent.push(tx,ty,tz,1)
    uv.push(u,v)
  }
  // A single parameter grid can also generate two independent faces in
  // interleaved vertex order. The first row of each prism end is a fan.
  function grid(cols:number,rows:number,emit:(u:number,v:number)=>void,stride=1,tip=false,torus=false){
    if(!Number.isSafeInteger(cols)||!Number.isSafeInteger(rows)||cols<1||rows<1)
      throw RangeError('Invalid primitive mesh divisions')
    const row=(cols+1)*stride
    for(let j=0;j<=rows;j++){
      for(let i=0;i<=cols;i++){
        const first=p.length/3
        emit(i/cols,j/rows)
        if(!i||!j)continue
        for(let k=0;k<stride;k++){
          const d=first+k,c=d-stride,b=d-row,a=b-stride
          if(torus)indices.push(c,b,a,c,d,b)
          else{
            if(!tip||j!==1)indices.push(a,b,c)
            indices.push(b,d,c)
          }
        }
      }
    }
  }
  const {x:w,y:h,z:d}=mesh.size,o=mesh.center_offset
  const width=divisions(mesh.subdivide_width),height=divisions(mesh.subdivide_height),depth=divisions(mesh.subdivide_depth)
  const sides=mesh.radial_segments,rows=mesh.rings+1,r=mesh.radius,l=mesh.height
  switch(mesh.$kind){
    case 'PlaneMesh':case 'QuadMesh':
      grid(width,depth,(u,v)=>{
        const x=(u-.5)*w,z=(v-.5)*h
        if(mesh.orientation===0)point(o.x,o.y+z,o.z+x,1,0,0,0,0,-1,1-u,1-v)
        else if(mesh.orientation===1)point(o.x-x,o.y,o.z-z,0,1,0,1,0,0,1-u,1-v)
        else point(o.x-x,o.y+z,o.z,0,0,1,1,0,0,1-u,1-v)
      })
      break
    case 'BoxMesh':case 'PrismMesh':{
      const prism=mesh.$kind==='PrismMesh',tip=mesh.left_to_right
      grid(width,height,(u,v)=>{
        const a=prism?tip*(1-v)+u*v:u,b=prism?(1-tip)*(1-v)+u*v:u
        point((a-.5)*w,(.5-v)*h,d/2,0,0,1,1,0,0,a/3,v/2)
        point((.5-b)*w,(.5-v)*h,-d/2,0,0,-1,-1,0,0,(2+b)/3,v/2)
      },2,prism)
      const riseR=prism?w*(1-tip):0,riseL=prism?w*tip:0
      const nr=Math.hypot(h,riseR)||1,nl=Math.hypot(h,riseL)||1
      grid(depth,height,(u,v)=>{
        point(w/2-riseR*(1-v),(.5-v)*h,(.5-u)*d,h/nr,riseR/nr,0,0,0,-1,(1+u)/3,v/2)
        point(riseL*(1-v)-w/2,(.5-v)*h,(u-.5)*d,-h/nl,riseL/nl,0,0,0,1,u/3,(1+v)/2)
      },2)
      grid(width,depth,(u,v)=>{
        if(!prism)point((.5-u)*w,h/2,(.5-v)*d,0,1,0,-1,0,0,(1+u)/3,(1+v)/2)
        point((u-.5)*w,-h/2,(.5-v)*d,0,-1,0,1,0,0,(2+u)/3,(1+v)/2)
      },prism?1:2)
      break
    }
    case 'SphereMesh':{
      const scale=l*(mesh.is_hemisphere?1:.5)/(r||1)
      grid(sides,rows,(u,v)=>{
        const x=Math.sin((u%1)*tau),z=Math.cos((u%1)*tau),s=v===1?0:Math.sin(Math.PI*v),c=Math.cos(Math.PI*v)
        const flat=mesh.is_hemisphere&&c<0,k=Math.hypot(scale*s,c)||1
        point(x*r*s,flat?0:r*scale*c,z*r*s,flat?0:x*s*scale/k,flat?-1:c/k,flat?0:z*s*scale/k,z,0,-x,u,v)
      })
      break
    }
    case 'CapsuleMesh':{
      const half=l/2-r
      for(let band=0;band<3;band++)grid(sides,rows,(u,v)=>{
        const a=(u%1)*tau,x=-Math.sin(a),z=-Math.cos(a)
        const b=band===1?1:v+band/2,s=b===2?0:Math.sin(b*Math.PI/2),c=b===1?0:Math.cos(b*Math.PI/2)
        point(x*s*r,half*(band===1?1-2*v:1-band)+c*r,z*s*r,x*s,c,z*s,z,0,-x,u,(band+v)/3)
      })
      break
    }
    case 'CylinderMesh':{
      const {top_radius:top,bottom_radius:bottom}=mesh
      const slope=(bottom-top)/(l||1),k=Math.hypot(1,slope)
      grid(sides,rows,(u,v)=>{
        const x=Math.sin((u%1)*tau),z=Math.cos((u%1)*tau),radius=top+(bottom-top)*v
        point(x*radius,l*(.5-v),z*radius,x/k,slope/k,z/k,z,0,-x,u,v/2)
      })
      for(const sign of [1,-1]){
        const radius=sign>0?top:bottom
        if(radius<=0||!(sign>0?mesh.cap_top:mesh.cap_bottom))continue
        const center=p.length/3,u=sign>0?.25:.75,y=l*sign/2
        point(0,y,0,0,sign,0,1,0,0,u,.75)
        for(let i=0;i<=sides;i++){
          const a=(i%sides)*tau/sides,x=Math.sin(a),z=Math.cos(a),index=center+i
          point(x*radius,y,z*radius,0,sign,0,1,0,0,u+x*.25,.75+z*.25*sign)
          if(i)indices.push(center,index+(sign>0?1:0),index+(sign>0?0:1))
        }
      }
      break
    }
    case 'TorusMesh':{
      const mid=(mesh.outer_radius+mesh.inner_radius)/2,radius=Math.abs(mesh.outer_radius-mesh.inner_radius)/2
      if(radius===0)throw RangeError('Torus radii must differ')
      grid(mesh.ring_segments,mesh.rings,(v,u)=>{
        const a=(u%1)*tau,b=(v%1)*tau,x=-Math.sin(a),z=-Math.cos(a),nx=-Math.cos(b),ny=Math.sin(b)
        const distance=mid+nx*radius
        point(x*distance,ny*radius,z*distance,x*nx,ny,z*nx,z,0,-x,u,v)
      },1,false,true)
      break
    }
    default:throw TypeError('Unsupported primitive '+mesh.$kind)
  }
  if(mesh.flip_faces){
    for(let i=0;i<normal.length;i++)normal[i]=-normal[i]
    for(let i=0;i<indices.length;i+=3)[indices[i],indices[i+1]]=[indices[i+1],indices[i]]
  }
  return {0:p,1:normal,2:tangent,4:uv,12:indices}
}
