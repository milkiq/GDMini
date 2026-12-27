// Godot's Projection stores four Vector4 columns. Keep these operations
// separate from the renderer's camera matrices and from ordinary 3D values.
import {Rect2,Vector2,Vector3,Vector4} from './value.js'
import {AABB,Basis,Plane,Transform3D} from './space-math.js'

const f=Math.fround
const axes=['x','y','z','w'] as const
const rad=Math.PI/180
export class Projection {
  constructor(readonly x=new Vector4(1),readonly y=new Vector4(0,1),
              readonly z=new Vector4(0,0,1),readonly w=new Vector4(0,0,0,1)){}
  equals(b:Projection){return this.x.equals(b.x)&&this.y.equals(b.y)&&this.z.equals(b.z)&&this.w.equals(b.w)}
}
export function projectionFields(p:Projection){
  const {x,y,z,w}=p
  return [x.x,x.y,x.z,x.w,y.x,y.y,y.z,y.w,z.x,z.y,z.z,z.w,w.x,w.y,w.z,w.w]
}
export function projectionData(a:number[]){
  if(a.length!==16)throw RangeError('Expected 16 Projection components')
  const column=(i:number)=>new Vector4(a[i],a[i+1],a[i+2],a[i+3])
  return new Projection(column(0),column(4),column(8),column(12))
}
export function projectionTransform(m:Transform3D){
  const column=(v:Vector3,w=0)=>new Vector4(v.x,v.y,v.z,w)
  return new Projection(column(m.basis.x),column(m.basis.y),column(m.basis.z),column(m.origin,1))
}
export function transformProjection(p:Projection){
  const column=(v:Vector4)=>new Vector3(v.x,v.y,v.z)
  return new Transform3D(new Basis(column(p.x),column(p.y),column(p.z)),column(p.w))
}
function columnKey(key:number|string){
  if(typeof key==='number'&&Number.isInteger(key)&&key>=0&&key<4)return axes[key]
  if(key==='x'||key==='y'||key==='z'||key==='w')return key
  throw RangeError('Invalid Projection column')
}
export function projectionColumn(p:Projection,key:number|string){return p[columnKey(key)]}
export function projectionUpdate(p:Projection,key:number|string,value:Vector4){
  if(!(value instanceof Vector4))throw TypeError('Expected Vector4 column')
  const k=columnKey(key)
  return new Projection(k==='x'?value:p.x,k==='y'?value:p.y,k==='z'?value:p.z,k==='w'?value:p.w)
}
function dot(a:number,b:number,c:number,d:number,v:Vector4){
  return f(f(f(f(a*v.x)+f(b*v.y))+f(c*v.z))+f(d*v.w))
}
export function projectionVector(p:Projection,v:Vector4){
  const row=(k:typeof axes[number])=>dot(p.x[k],p.y[k],p.z[k],p.w[k],v)
  return new Vector4(row('x'),row('y'),row('z'),row('w'))
}
export function vectorProjection(v:Vector4,p:Projection){
  const col=(a:Vector4)=>dot(a.x,a.y,a.z,a.w,v)
  return new Vector4(col(p.x),col(p.y),col(p.z),col(p.w))
}
export function projectionProduct(p:Projection,q:Projection){
  return new Projection(projectionVector(p,q.x),projectionVector(p,q.y),projectionVector(p,q.z),projectionVector(p,q.w))
}
export function projectionDeterminant(p:Projection){
  // Expand in ascending row order along W and Z. Keep each product in
  // real_t precision, including the two terms of each remaining 2x2 minor.
  const m=projectionFields(p)
  let d=0
  for(let w=0;w<4;w++)for(let z=0;z<4;z++){
    if(w===z)continue
    const [a,b]=[0,1,2,3].filter(i=>i!==w&&i!==z)
    const sign=(w+z+Number(z>w))%2?-1:1
    const term=(i:number,j:number)=>f(f(f(m[i]*m[4+j])*m[8+z])*m[12+w])
    d=f(f(d+sign*term(b,a))-sign*term(a,b))
  }
  return d
}
export function projectionInverse(p:Projection){
  // Partial pivoting, followed by back substitution on an augmented
  // matrix. A singular input leaves the native matrix unchanged.
  const rows=axes.map((k,i)=>new Float32Array([p.x[k],p.y[k],p.z[k],p.w[k],
    Number(i===0),Number(i===1),Number(i===2),Number(i===3)]))
  for(let i=0;i<4;i++){
    for(let j=3;j>i;j--)if(Math.abs(rows[j][i])>Math.abs(rows[j-1][i])){
      const tmp=rows[j];rows[j]=rows[j-1];rows[j-1]=tmp
    }
    if(rows[i][i]===0)return p
    for(let j=i+1;j<4;j++){
      const scale=f(rows[j][i]/rows[i][i])
      for(let k=i+1;k<8;k++)rows[j][k]-=f(scale*rows[i][k])
    }
  }
  for(let i=3;i>=0;i--){
    const inv=f(1/rows[i][i])
    for(let k=4;k<8;k++){
      rows[i][k]*=inv
      for(let j=0;j<i;j++)rows[j][k]-=f(rows[j][i]*rows[i][k])
    }
  }
  const col=(j:number)=>new Vector4(rows[0][j],rows[1][j],rows[2][j],rows[3][j])
  return new Projection(col(4),col(5),col(6),col(7))
}
function diagonal(x:number,y:number,z:number,w:Vector4){
  return new Projection(new Vector4(x),new Vector4(0,y),new Vector4(0,0,z),w)
}
export function projectionCreateDepthCorrection(flip:boolean){
  return diagonal(1,flip?-1:1,-.5,new Vector4(0,0,.5,1))
}
export function projectionCreateLightAtlasRect(r:Rect2){
  return diagonal(r.size.x,r.size.y,1,new Vector4(r.position.x,r.position.y,0,1))
}
export function projectionCreateFitAabb(a:AABB){
  const lo=a.position,hi=a.end,dx=f(hi.x-lo.x),dy=f(hi.y-lo.y),dz=f(hi.z-lo.z)
  return diagonal(2/dx,2/dy,2/dz,new Vector4(-f(hi.x+lo.x)/dx,-f(hi.y+lo.y)/dy,-f(hi.z+lo.z)/dz,1))
}
export function projectionGetFovy(fovx:number,aspect:number){
  return f(2*Math.atan(f(aspect)*Math.tan(f(f(fovx)*rad)*.5))/rad)
}
function perspective(x:number,y:number,a:number,b:number,near:number,far:number){
  const dz=f(far-near)
  return new Projection(new Vector4(x),new Vector4(0,y),
    new Vector4(a,b,-f(far+near)/dz,-1),new Vector4(0,0,f(-2*near*far)/dz,0))
}
export function projectionCreatePerspective(fovy:number,aspect:number,near:number,far:number,flip=false){
  aspect=f(aspect);near=f(near);far=f(far)
  const angle=f((flip?projectionGetFovy(fovy,1/aspect):f(fovy))*.5*rad),s=f(Math.sin(angle))
  if(far===near||s===0||aspect===0)return new Projection()
  const cot=f(f(Math.cos(angle))/s)
  return perspective(cot/aspect,cot,0,0,near,far)
}
export function projectionCreateFrustum(left:number,right:number,bottom:number,top:number,near:number,far:number){
  left=f(left);right=f(right);bottom=f(bottom);top=f(top);near=f(near);far=f(far)
  if(right<=left||top<=bottom||far<=near)return new Projection()
  const dx=f(right-left),dy=f(top-bottom)
  return perspective(2*near/dx,2*near/dy,f(right+left)/dx,f(top+bottom)/dy,near,far)
}
export function projectionCreateFrustumAspect(size:number,aspect:number,offset:Vector2,near:number,far:number,flip=false){
  aspect=f(aspect)
  const x=f(f(size)*(flip?1:aspect))*.5,y=f(x/aspect)
  return projectionCreateFrustum(offset.x-x,offset.x+x,offset.y-y,offset.y+y,near,far)
}
export function projectionCreateOrthogonal(left:number,right:number,bottom:number,top:number,near:number,far:number){
  left=f(left);right=f(right);bottom=f(bottom);top=f(top);near=f(near);far=f(far)
  const dx=f(right-left),dy=f(top-bottom),dz=f(far-near)
  return diagonal(2/dx,2/dy,-2/dz,new Vector4(-f(right+left)/dx,-f(top+bottom)/dy,-f(far+near)/dz,1))
}
export function projectionCreateOrthogonalAspect(size:number,aspect:number,near:number,far:number,flip=false){
  aspect=f(aspect)
  const x=f(f(size)*(flip?1:aspect))*.5,y=f(x/aspect)
  return projectionCreateOrthogonal(-x,x,-y,y,near,far)
}
export function projectionCreatePerspectiveHmd(fovy:number,aspect:number,near:number,far:number,flip:boolean,
                                                eye:number,interocular:number,convergence:number){
  aspect=f(aspect);near=f(near)
  const angle=flip?projectionGetFovy(fovy,1/aspect):f(fovy)
  const y=f(near*Math.tan(angle*rad*.5)),x=f(y*aspect)
  const shift=f(interocular)*(eye===1 ? .5 : eye===2 ? -.5 : 0)
  const offset=f(shift*near/f(convergence))
  const base=projectionCreateFrustum(offset-x,offset+x,-y,y,near,far)
  return new Projection(base.x,base.y,base.z,projectionVector(base,new Vector4(shift,0,0,1)))
}
export function projectionCreateForHmd(eye:number,aspect:number,interocular:number,displayWidth:number,
                                       lens:number,oversample:number,near:number,far:number){
  if(eye!==1&&eye!==2)return new Projection()
  near=f(near);interocular=f(interocular);displayWidth=f(displayWidth);lens=f(lens);oversample=f(oversample)
  const inner=f(interocular*.5/lens),outer=f(f(displayWidth-interocular)*.5/lens)
  const add=f(f(inner+outer)*(oversample-1)*.5)
  const a=f(inner+add),b=f(outer+add)
  const y=f(f(f(displayWidth*.25/lens)*oversample)/f(aspect))*near
  return projectionCreateFrustum(-(eye===1?b:a)*near,(eye===1?a:b)*near,-y,y,near,far)
}
export function projectionGetZNear(p:Projection){return f(f(p.w.w+p.w.z)/f(p.z.w+p.z.z))}
export function projectionGetZFar(p:Projection){return f(f(p.w.w-p.w.z)/f(p.z.w-p.z.z))}
export function projectionPerspectiveZnearAdjusted(p:Projection,near:number){
  near=f(near)
  const far=projectionGetZFar(p),dz=f(far-near)
  return new Projection(p.x,p.y,new Vector4(p.z.x,p.z.y,-f(far+near)/dz,p.z.w),
    new Vector4(p.w.x,p.w.y,f(-2*near*far)/dz,p.w.w))
}
export function projectionGetProjectionPlane(p:Projection,plane:number){
  if(!Number.isInteger(plane)||plane<0||plane>5)throw RangeError('Invalid Projection plane')
  const k=plane<2?'z':plane===2||plane===4?'x':'y',sign=plane===0||plane===2||plane===5?1:-1
  const side=(v:Vector4)=>f(v.w+sign*v[k])
  return new Plane(new Vector3(-side(p.x),-side(p.y),-side(p.z)),side(p.w)).normalized()
}
export function projectionFlippedY(p:Projection){
  const {x,y,z,w}=p.y
  return new Projection(p.x,new Vector4(-x,-y,-z,-w),p.z,p.w)
}
export function projectionJitterOffseted(p:Projection,offset:Vector2){
  const {x,y,z,w}=p.w
  return new Projection(p.x,p.y,p.z,new Vector4(x+offset.x,y+offset.y,z,w))
}
export function projectionGetAspect(p:Projection){return f(p.y.y/p.x.x)}
export function projectionGetFov(p:Projection){
  const x=p.x.x,z=p.z.x
  const angle=z===0?2*f(Math.atan2(1,x)):f(f(Math.atan2(f(z+1),x))-f(Math.atan2(f(z-1),x)))
  return f(angle/rad)
}
export function projectionIsOrthogonal(p:Projection){return p.z.w===0}
function halfExtents(p:Projection,depth:number){
  const w=f(f(-depth*p.z.w)+p.w.w)
  return new Vector2(w/p.x.x,w/p.y.y)
}
export function projectionGetViewportHalfExtents(p:Projection){return halfExtents(p,projectionGetZNear(p))}
export function projectionGetFarPlaneHalfExtents(p:Projection){return halfExtents(p,projectionGetZFar(p))}
export function projectionGetPixelsPerMeter(p:Projection,width:number){
  return Math.trunc(f(f(width)/(2*projectionGetViewportHalfExtents(p).x)))
}
export function projectionGetLodMultiplier(p:Projection){return f(2/p.x.x)}
