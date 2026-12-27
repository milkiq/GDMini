// Shared pure values. The canvas profile can use them without the scene or camera runtime.
import {Vector3,Quaternion} from './value.js'
import {nearReal} from './vector-math.js'

export const right = /* @__PURE__ */new Vector3(1,0,0), up = /* @__PURE__ */new Vector3(0,1,0), back = /* @__PURE__ */new Vector3(0,0,1)
export const one = /* @__PURE__ */new Vector3(1,1,1)
const f = Math.fround
export function plus(a:Vector3,b:Vector3){ return new Vector3(a.x+b.x,a.y+b.y,a.z+b.z) }
export function minus(a:Vector3,b:Vector3){ return new Vector3(a.x-b.x,a.y-b.y,a.z-b.z) }
export function times(a:Vector3,k:number){ return new Vector3(a.x*k,a.y*k,a.z*k) }
export function dot(a:Vector3,b:Vector3){
  return f(f(f(a.x*b.x)+f(a.y*b.y))+f(a.z*b.z))
}
export function cross(a:Vector3,b:Vector3){
  return new Vector3(f(a.y*b.z)-f(a.z*b.y),f(a.z*b.x)-f(a.x*b.z),f(a.x*b.y)-f(a.y*b.x))
}
export function length(a:Vector3){ return f(Math.sqrt(dot(a,a))) }
export function normalized(a:Vector3){
  const n=length(a)
  return n ? new Vector3(a.x/n,a.y/n,a.z/n) : new Vector3()
}
export function lerp(a:Vector3,b:Vector3,t:number){return plus(a,times(minus(b,a),t))}
export function perpendicular(v:Vector3){
  const x=Math.abs(v.x)
  return normalized(cross(v,x<=Math.abs(v.y)&&x<=Math.abs(v.z)?right:up))
}
export function closeVector(a:Vector3,b:Vector3){
  return nearReal(a.x,b.x)&&nearReal(a.y,b.y)&&nearReal(a.z,b.z)
}
export function finiteVector(v:Vector3){return Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z)}
export function qdot(a:Quaternion,b:Quaternion){
  return f(f(f(f(a.x*b.x)+f(a.y*b.y))+f(a.z*b.z))+f(a.w*b.w))
}
export function qmul(a:Quaternion,b:Quaternion){
  const component=(x:number,y:number,z:number,w:number)=>f(f(f(x)+f(y))+f(z))-f(w)
  return new Quaternion(
    component(a.w*b.x,a.x*b.w,a.y*b.z,a.z*b.y),
    component(a.w*b.y,a.y*b.w,a.z*b.x,a.x*b.z),
    component(a.w*b.z,a.z*b.w,a.x*b.y,a.y*b.x),
    component(a.w*b.w,-a.x*b.x,-a.y*b.y,a.z*b.z))
}
export function qinverse(a:Quaternion){return new Quaternion(-a.x,-a.y,-a.z,a.w)}
export function qscale(a:Quaternion,k:number){k=f(k);return new Quaternion(a.x*k,a.y*k,a.z*k,a.w*k)}
export function qnormalized(a:Quaternion){
  const d=f(Math.sqrt(qdot(a,a)))
  return d?qscale(a,f(1/d)):new Quaternion()
}
export function qslerp(a:Quaternion,b:Quaternion,t:number,shortest=true){
  t=f(t)
  let d=Math.max(-1,Math.min(1,qdot(a,b))),sign=1
  if(!shortest&&Math.abs(d)>f(.9999))return a
  if(shortest&&d<0){sign=-1;d=-d}
  let u=f(1-t),v=t
  if(1-d>1e-5){
    const angle=f(Math.acos(d)),s=f(Math.sin(angle))
    u=shortest?f(Math.sin((1-t)*angle)/s):f(f(Math.sin(f(u*angle)))*f(1/s))
    v=shortest?f(f(Math.sin(f(t*angle)))/s):f(f(Math.sin(f(t*angle)))*f(1/s))
  }
  v*=sign
  return new Quaternion(f(a.x*u)+f(b.x*v),f(a.y*u)+f(b.y*v),f(a.z*u)+f(b.z*v),f(a.w*u)+f(b.w*v))
}
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]

// Columns follow Godot's Basis.x/y/z and WebGL's column-major matrix layout.
export class Basis {
  constructor(readonly x=right,readonly y=up,readonly z=back){}
  static from_scale(v:Vector3){return new Basis(new Vector3(v.x),new Vector3(0,v.y),new Vector3(0,0,v.z))}
  static fromAxis(axis:Vector3,angle:number){
    const {x,y,z}=axis,c=f(Math.cos(f(angle))),s=f(Math.sin(f(angle))),t=f(1-c)
    const xx=f(x*x),yy=f(y*y),zz=f(z*z),xy=f(f(x*y)*t),xz=f(f(x*z)*t),yz=f(f(y*z)*t)
    return new Basis(
      new Vector3(xx+f(c*f(1-xx)),xy+f(z*s),xz-f(y*s)),
      new Vector3(xy-f(z*s),yy+f(c*f(1-yy)),yz+f(x*s)),
      new Vector3(xz+f(y*s),yz-f(x*s),zz+f(c*f(1-zz))))
  }
  static fromQuaternion(q:Quaternion){
    const {x,y,z,w}=q,s=f(2/qdot(q,q)),xs=f(x*s),ys=f(y*s),zs=f(z*s)
    const xx=f(x*xs),yy=f(y*ys),zz=f(z*zs),xy=f(x*ys),xz=f(x*zs),yz=f(y*zs)
    return new Basis(
      new Vector3(1-f(yy+zz),xy+f(w*zs),xz-f(w*ys)),
      new Vector3(xy-f(w*zs),1-f(xx+zz),yz+f(w*xs)),
      new Vector3(xz+f(w*ys),yz-f(w*xs),1-f(xx+yy)))
  }
  static from_euler(v:Vector3,order=2){
    const axes=[right,up,back], angles=[v.x,v.y,v.z]
    const sequence=orders[order]
    if(!sequence)throw RangeError('Unknown Euler order')
    return sequence.reduce((b,i)=>b.compose(Basis.fromAxis(axes[i],angles[i])),new Basis())
  }
  static looking_at(target:Vector3,y=up,modelFront=false){
    const z=times(normalized(target),modelFront?1:-1),side=cross(y,z)
    const x=normalized(Math.max(Math.abs(side.x),Math.abs(side.y),Math.abs(side.z))<1e-5?perpendicular(y):side)
    return new Basis(x,cross(z,x),z)
  }
  transform(p:Vector3){
    const {x,y,z}=this
    const row=(a:number,b:number,c:number)=>f(f(a*p.x)+f(b*p.y))+f(c*p.z)
    return new Vector3(row(x.x,y.x,z.x),row(x.y,y.y,z.y),row(x.z,y.z,z.z))
  }
  inverseTransform(p:Vector3){return new Vector3(dot(this.x,p),dot(this.y,p),dot(this.z,p))}
  compose(b:Basis):Basis{return new Basis(this.transform(b.x),this.transform(b.y),this.transform(b.z))}
  determinant(){return dot(this.x,cross(this.y,this.z))}
  transposed(){
    const {x,y,z}=this
    return new Basis(new Vector3(x.x,y.x,z.x),new Vector3(x.y,y.y,z.y),new Vector3(x.z,y.z,z.z))
  }
  inverse(){
    const {x,y,z}=this,d=this.determinant()
    if(!d)throw RangeError('Singular 3D basis')
    return new Basis(times(cross(y,z),f(1/d)),times(cross(z,x),f(1/d)),times(cross(x,y),f(1/d))).transposed()
  }
  orthonormalized(){
    const x=normalized(this.x), y=normalized(minus(this.y,times(x,dot(x,this.y))))
    const z=normalized(minus(minus(this.z,times(x,dot(x,this.z))),times(y,dot(y,this.z))))
    return new Basis(x,y,z)
  }
  get_scale(){
    const sign=Math.sign(this.determinant())
    return new Vector3(sign*length(this.x),sign*length(this.y),sign*length(this.z))
  }
  private rotation(){
    const m=this.orthonormalized()
    return m.determinant()<0?new Basis(times(m.x,-1),times(m.y,-1),times(m.z,-1)):m
  }
  get_rotation_quaternion(){
    return quaternionFromBasis(this.rotation())
  }
  // Node transforms may carry scale. Script Basis.get_euler reads the raw
  // columns, so its binding calls basisEuler directly.
  get_euler(order=2){
    return basisEuler(this.rotation(),order)
  }
  slerp(b:Basis,t:number){
    const q=qslerp(this.get_rotation_quaternion(),b.get_rotation_quaternion(),t)
    return Basis.fromQuaternion(q).compose(Basis.from_scale(lerp(this.get_scale(),b.get_scale(),t)))
  }
  scaled(v:Vector3){return Basis.from_scale(v).compose(this)}
  scaled_local(v:Vector3){return new Basis(times(this.x,v.x),times(this.y,v.y),times(this.z,v.z))}
  rotated(axis:Vector3,angle:number){return Basis.fromAxis(axis,angle).compose(this)}
  tdotx(v:Vector3){return dot(this.x,v)}
  tdoty(v:Vector3){return dot(this.y,v)}
  tdotz(v:Vector3){return dot(this.z,v)}
  private orthogonal(){
    return Math.abs(dot(this.x,this.y))<1e-5&&Math.abs(dot(this.x,this.z))<1e-5&&Math.abs(dot(this.y,this.z))<1e-5
  }
  is_conformal(){
    const sq=dot(this.x,this.x)
    return nearReal(sq,dot(this.y,this.y))&&nearReal(sq,dot(this.z,this.z))&&this.orthogonal()
  }
  is_orthonormal(){
    return nearReal(dot(this.x,this.x),1)&&nearReal(dot(this.y,this.y),1)&&nearReal(dot(this.z,this.z),1)&&this.orthogonal()
  }
  is_equal_approx(b:Basis){return closeVector(this.x,b.x)&&closeVector(this.y,b.y)&&closeVector(this.z,b.z)}
  is_finite(){return finiteVector(this.x)&&finiteVector(this.y)&&finiteVector(this.z)}
  equals(b:Basis){return this.x.equals(b.x)&&this.y.equals(b.y)&&this.z.equals(b.z)}
}

export function quaternionFromBasis({x,y,z}:Basis){
  const trace=f(f(x.x+y.y)+z.z)
  // Extract the largest component first. The tie rule fixes the sign at half turns.
  if(trace>0){
    const s=f(Math.sqrt(f(1+trace))),k=f(.5/s)
    return new Quaternion(f(y.z-z.y)*k,f(z.x-x.z)*k,f(x.y-y.x)*k,.5*s)
  }
  const col=[x,y,z],keys=['x','y','z'] as const
  const i=x.x<y.y?(y.y<z.z?2:1):(x.x<z.z?2:0),j=(i+1)%3,k=(i+2)%3
  const r=(row:number,column:number)=>col[column][keys[row]]
  const s=f(Math.sqrt(f(f(f(r(i,i)-r(j,j))-r(k,k))+1))),scale=f(.5/s),v=[0,0,0]
  v[i]=s*.5
  v[j]=f(r(j,i)+r(i,j))*scale
  v[k]=f(r(k,i)+r(i,k))*scale
  return new Quaternion(v[0],v[1],v[2],f(r(k,j)-r(j,k))*scale)
}
export function basisEuler(m:Basis,order=2){
  if(!Number.isInteger(order)||!orders[order])throw RangeError('Unknown Euler order')
  const {x,y,z}=m,[i,j,k]=orders[order],sign=(i+1)%3===j?1:-1
  const col=[x,y,z],axis=['x','y','z'] as const,r=(a:number,b:number)=>col[b][axis[a]]
  const s=sign*r(i,k),v=[0,0,0]
  if(Math.abs(s)<f(1-.00000025)){
    if(order===0&&x.y===0&&y.x===0&&z.y===0&&y.z===0&&y.y===1)
      return new Vector3(0,Math.atan2(z.x,x.x),0)
    if(order===2&&x.y===0&&y.x===0&&z.x===0&&x.z===0&&x.x===1)
      return new Vector3(Math.atan2(-z.y,y.y),0,0)
    v[j]=Math.asin(s)
    v[i]=Math.atan2(-sign*r(j,k),r(k,k))
    v[k]=Math.atan2(-sign*r(i,j),r(i,i))
  }else{
    // Godot zeroes different axes in the six gimbal-lock branches.
    v[j]=Math.sign(s)*Math.PI*.5
    switch(order){
      case 0:v[0]=Math.atan2(y.z,y.y);break
      case 1:v[0]=-Math.atan2(z.y,z.z);break
      case 2:v[1]=Math.sign(s)*Math.atan2(y.x,x.x);break
      case 3:v[0]=Math.atan2(y.z,z.z);break
      case 4:v[1]=Math.atan2(z.x,x.x);break
      case 5:v[2]=-Math.atan2(y.x,y.y);break
    }
  }
  return new Vector3(v[0],v[1],v[2])
}
export function basisSlerp(a:Basis,b:Basis,t:number){
  const rot=Basis.fromQuaternion(qslerp(quaternionFromBasis(a),quaternionFromBasis(b),t))
  const rowSizes=(m:Basis)=>{const {x,y,z}=m.transposed();return new Vector3(length(x),length(y),length(z))}
  return rot.scaled(lerp(rowSizes(a),rowSizes(b),f(t)))
}
export function vectorOuter(v:Vector3,b:Vector3){return new Basis(times(v,b.x),times(v,b.y),times(v,b.z))}
export function basisFromEuler(v:Vector3,order=2){return Basis.from_euler(v,order)}
export function basisFromScale(v:Vector3){return Basis.from_scale(v)}
export function basisQuaternion(q:Quaternion){return Basis.fromQuaternion(q)}
export function basisAxisAngle(axis:Vector3,angle:number){return Basis.fromAxis(axis,angle)}
export function basisLookingAt(v:Vector3,y=up,front=false){return Basis.looking_at(v,y,front)}

export class Transform3D {
  constructor(readonly basis=new Basis(),readonly origin=new Vector3()){}
  transform(p:Vector3){return plus(this.basis.transform(p),this.origin)}
  compose(b:Transform3D){return new Transform3D(this.basis.compose(b.basis),this.transform(b.origin))}
  private inverted(b:Basis){return new Transform3D(b,times(b.transform(this.origin),-1))}
  inverse(){return this.inverted(this.basis.transposed())}
  affine_inverse(){return this.inverted(this.basis.inverse())}
  orthonormalized(){return new Transform3D(this.basis.orthonormalized(),this.origin)}
  translated(v:Vector3){return new Transform3D(this.basis,plus(this.origin,v))}
  translated_local(v:Vector3){return new Transform3D(this.basis,this.transform(v))}
  rotated(axis:Vector3,angle:number){return new Transform3D(Basis.fromAxis(axis,angle)).compose(this)}
  rotated_local(axis:Vector3,angle:number){return new Transform3D(this.basis.compose(Basis.fromAxis(axis,angle)),this.origin)}
  scaled(v:Vector3){return new Transform3D(Basis.from_scale(v)).compose(this)}
  scaled_local(v:Vector3){return new Transform3D(this.basis.scaled_local(v),this.origin)}
  looking_at(target:Vector3,y=up,modelFront=false){
    return new Transform3D(Basis.looking_at(minus(target,this.origin),y,modelFront),this.origin)
  }
  interpolate_with(b:Transform3D,t:number){
    const rotation=qnormalized(qslerp(this.basis.get_rotation_quaternion(),b.basis.get_rotation_quaternion(),t))
    const scale=lerp(this.basis.get_scale(),b.basis.get_scale(),f(t))
    return new Transform3D(Basis.fromQuaternion(rotation).scaled_local(scale),lerp(this.origin,b.origin,f(t)))
  }
  is_equal_approx(b:Transform3D){return this.basis.is_equal_approx(b.basis)&&closeVector(this.origin,b.origin)}
  is_finite(){return this.basis.is_finite()&&finiteVector(this.origin)}
  equals(b:Transform3D){return this.basis.equals(b.basis)&&this.origin.equals(b.origin)}
  matrix(){
    const {x,y,z}=this.basis,o=this.origin
    return new Float32Array([x.x,x.y,x.z,0,y.x,y.y,y.z,0,z.x,z.y,z.z,0,o.x,o.y,o.z,1])
  }
}

export class AABB {
  constructor(readonly position=new Vector3(),readonly size=new Vector3()){}
  get end(){return plus(this.position,this.size)}
  get_center(){return plus(this.position,times(this.size,.5))}
  has_point(p:Vector3){
    const a=this.position,b=this.end
    return p.x>=a.x&&p.x<=b.x&&p.y>=a.y&&p.y<=b.y&&p.z>=a.z&&p.z<=b.z
  }
  equals(b:AABB){return this.position.equals(b.position)&&this.size.equals(b.size)}
  is_equal_approx(b:AABB){return closeVector(this.position,b.position)&&closeVector(this.size,b.size)}
  is_finite(){return finiteVector(this.position)&&finiteVector(this.size)}
}

export class Plane {
  constructor(readonly normal=new Vector3(),readonly d=0){this.d=f(d)}
  get x(){return this.normal.x}
  get y(){return this.normal.y}
  get z(){return this.normal.z}
  equals(b:Plane){return this.normal.equals(b.normal)&&this.d===b.d}
  is_equal_approx(b:Plane){
    return closeVector(this.normal,b.normal)&&nearReal(this.d,b.d)
  }
  is_finite(){return [this.x,this.y,this.z,this.d].every(Number.isFinite)}
  normalized(){
    const l=length(this.normal)
    return l?new Plane(times(this.normal,1/l),this.d/l):new Plane()
  }
  get_center(){return times(this.normal,this.d)}
  distance_to(p:Vector3){return f(dot(p,this.normal)-this.d)}
  has_point(p:Vector3,epsilon=.00001){return Math.abs(this.distance_to(p))<=f(epsilon)}
  is_point_over(p:Vector3){return this.distance_to(p)>0}
  project(p:Vector3){return minus(p,times(this.normal,this.distance_to(p)))}
  intersect_3(b:Plane,c:Plane){
    const ab=cross(this.normal,b.normal),det=dot(ab,c.normal)
    if(Math.abs(det)<1e-5)return null
    const v=plus(plus(times(cross(b.normal,c.normal),this.d),times(cross(c.normal,this.normal),b.d)),times(ab,c.d))
    return new Vector3(v.x/det,v.y/det,v.z/det)
  }
  private $intersect(p:Vector3,v:Vector3,limit:number){
    const speed=dot(this.normal,v)
    if(Math.abs(speed)<1e-5)return null
    const t=f(-this.distance_to(p)/speed)
    return t>=f(-1e-5)&&t<=f(limit+1e-5)?plus(p,times(v,t)):null
  }
  intersects_ray(from:Vector3,direction:Vector3){return this.$intersect(from,direction,Infinity)}
  intersects_segment(from:Vector3,to:Vector3){return this.$intersect(from,minus(to,from),1)}
}
