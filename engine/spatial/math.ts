import {Vector2, Vector3, Quaternion} from '../value.js'

export const right = new Vector3(1,0,0), up = new Vector3(0,1,0), back = new Vector3(0,0,1)
export const one = new Vector3(1,1,1)
export const rad = Math.PI / 180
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

// Columns follow Godot's Basis.x/y/z and WebGL's column-major matrix layout.
export class Basis {
  constructor(readonly x=right,readonly y=up,readonly z=back){}
  static from_scale(v:Vector3){return new Basis(times(right,v.x),times(up,v.y),times(back,v.z))}
  static fromAxis(axis:Vector3,angle:number){
    const {x,y,z}=normalized(axis), c=Math.cos(angle),s=Math.sin(angle),t=1-c
    return new Basis(
      new Vector3(c+x*x*t,y*x*t+z*s,z*x*t-y*s),
      new Vector3(x*y*t-z*s,c+y*y*t,z*y*t+x*s),
      new Vector3(x*z*t+y*s,y*z*t-x*s,c+z*z*t))
  }
  static fromQuaternion({x,y,z,w}:Quaternion){
    const s=2/(x*x+y*y+z*z+w*w)
    return new Basis(
      new Vector3(1-s*(y*y+z*z),s*(x*y+z*w),s*(x*z-y*w)),
      new Vector3(s*(x*y-z*w),1-s*(x*x+z*z),s*(y*z+x*w)),
      new Vector3(s*(x*z+y*w),s*(y*z-x*w),1-s*(x*x+y*y)))
  }
  static from_euler(v:Vector3,order=2){
    const axes=[right,up,back], angles=[v.x,v.y,v.z]
    const sequence=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]][order]
    if(!sequence)throw RangeError('Unknown Euler order')
    return sequence.reduce((b,i)=>b.compose(Basis.fromAxis(axes[i],angles[i])),new Basis())
  }
  static looking_at(target:Vector3,y=up,modelFront=false){
    const z=times(normalized(target),modelFront?1:-1), x=normalized(cross(y,z))
    return new Basis(x,cross(z,x),z)
  }
  transform(p:Vector3){
    const {x,y,z}=this
    return new Vector3(x.x*p.x+y.x*p.y+z.x*p.z,x.y*p.x+y.y*p.y+z.y*p.z,x.z*p.x+y.z*p.y+z.z*p.z)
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
    return new Basis(times(cross(y,z),1/d),times(cross(z,x),1/d),times(cross(x,y),1/d)).transposed()
  }
  orthonormalized(){
    const x=normalized(this.x), y=normalized(minus(this.y,times(x,dot(x,this.y))))
    return new Basis(x,y,times(cross(x,y),this.determinant()<0?-1:1))
  }
  get_scale(){
    const sign=this.determinant()<0?-1:1
    return new Vector3(sign*length(this.x),sign*length(this.y),sign*length(this.z))
  }
  get_euler(){
    const m=this.orthonormalized(),x=Math.asin(Math.min(1,Math.max(-1,-m.z.y)))
    return Math.abs(m.z.y)<.999999 ?
      new Vector3(x,Math.atan2(m.z.x,m.z.z),Math.atan2(m.x.y,m.y.y)):
      new Vector3(x,Math.atan2(-m.x.z,m.x.x),0)
  }
  scaled(v:Vector3){return Basis.from_scale(v).compose(this)}
  rotated(axis:Vector3,angle:number){return Basis.fromAxis(axis,angle).compose(this)}
  equals(b:Basis){return this.x.equals(b.x)&&this.y.equals(b.y)&&this.z.equals(b.z)}
}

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
  scaled(v:Vector3){return new Transform3D(Basis.from_scale(v)).compose(this)}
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
}

export function multiply4(a:Float32Array,b:Float32Array){
  const m=new Float32Array(16)
  for(let i=0;i<16;i++){
    const row=i%4,col=i-row
    m[i]=a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3]
  }
  return m
}

// Use one frustum for drawing, unprojection and picking. Godot looks down -Z.
export class CameraProjection {
  readonly half:Vector2
  constructor(readonly eye:Transform3D,readonly viewport:Vector2,readonly ortho:boolean,
              keepWidth:boolean,extent:number,readonly near:number,readonly far:number){
    const k=ortho?extent/2:Math.tan(extent*rad/2)
    this.half=viewport.times(k/(keepWidth?viewport.x:viewport.y))
  }
  matrix(){
    const {near:n,far:f,half:h,ortho:o}=this
    return new Float32Array([1/h.x,0,0,0,0,1/h.y,0,0,
      0,0,(o?2:f+n)/(n-f),o?0:-1,0,0,(o?f+n:2*n*f)/(n-f),o?1:0])
  }
  unproject(world:Vector3){
    const p=this.eye.basis.inverseTransform(minus(world,this.eye.origin)),d=this.ortho?1:-p.z
    return new Vector2((1+p.x/(d*this.half.x))*this.viewport.x/2,(1-p.y/(d*this.half.y))*this.viewport.y/2)
  }
  local(screen:Vector2,depth:number){
    const k=this.ortho?1:depth
    return new Vector3((2*screen.x/this.viewport.x-1)*this.half.x*k,
      (1-2*screen.y/this.viewport.y)*this.half.y*k,-depth)
  }
  project(screen:Vector2,depth:number){return this.eye.transform(this.local(screen,depth))}
  origin(screen:Vector2){return this.ortho?this.project(screen,this.near):this.eye.origin}
  direction(screen:Vector2){
    return normalized(this.eye.basis.transform(this.ortho?new Vector3(0,0,-1):this.local(screen,1)))
  }
}
