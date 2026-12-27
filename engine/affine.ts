import {Vector2,vectorDot} from './value.js'
import {nearReal} from './vector-math.js'
import type {Affine} from './ports.js'

// [xx, xy, yx, yy, ox, oy]. Column vectors; compose(a,b) applies b first.
export const identity:Affine=Object.freeze([1,0,0,1,0,0])
export function compose(a:Affine,b:Affine):Affine{
  const [p,q,r,s,x,y]=a,[m,n,o,t,u,v]=b
  return [p*m+r*n,q*m+s*n,p*o+r*t,q*o+s*t,p*u+r*v+x,q*u+s*v+y]
}
// Godot's real_t basis products round before the translation is added.
// A near-zero contact normal can amplify even a small error in these sums.
const f=Math.fround
function basisDot(a:number,b:number,x:number,y:number){
  return f(f(f(a)*f(x))+f(f(b)*f(y)))
}
export function compose32(a:Affine,b:Affine):Affine{
  const [p,q,r,s,x,y]=a,[m,n,o,t,u,v]=b
  return [basisDot(p,r,m,n),basisDot(q,s,m,n),basisDot(p,r,o,t),basisDot(q,s,o,t),
    f(basisDot(p,r,u,v)+f(x)),f(basisDot(q,s,u,v)+f(y))]
}
export function realPose(position:Vector2,angle:number,scale:Vector2,skew:number):Affine{
  const a=f(angle),b=f(a+f(skew))
  return [f(f(Math.cos(a))*scale.x),f(f(Math.sin(a))*scale.x),
    f(-f(Math.sin(b))*scale.y),f(f(Math.cos(b))*scale.y),position.x,position.y]
}
export function transformPoint(a:Affine,v:Vector2){
  return new Vector2(a[0]*v.x+a[2]*v.y+a[4],a[1]*v.x+a[3]*v.y+a[5])
}
export function determinant(m:Affine){return m[0]*m[3]-m[1]*m[2]}
export function inverse(m:Affine):Affine{
  const [a,b,c,d,x,y]=m,det=determinant(m)
  if(!det||!Number.isFinite(det))throw Error('Singular canvas transform')
  return [d/det,-b/det,-c/det,a/det,(c*y-d*x)/det,(b*x-a*y)/det]
}
export function local(position:Vector2,angle:number,scale:Vector2,pivot?:Vector2):Affine{
  const c=Math.cos(angle),s=Math.sin(angle)
  const a=c*scale.x,b=s*scale.x,d=c*scale.y,k=-s*scale.y
  const x=pivot?.x??0,y=pivot?.y??0
  return [a,b,k,d,position.x+x-a*x-k*y,position.y+y-b*x-d*y]
}
// 4.8 core/math/transform_2d.cpp and transform_interpolator.cpp. A reflected
// basis cannot be smoothly interpolated through a singular matrix. Canvas
// items switch to the new basis on reflection while translating continuously.
function scaleOf(m:Affine){return new Vector2(Math.hypot(m[0],m[1]),Math.sign(determinant(m))*Math.hypot(m[2],m[3]))}
function skewOf(m:Affine){
  const length=Math.hypot(m[0],m[1])*Math.hypot(m[2],m[3])
  return length?-Math.asin(Math.max(-1,Math.min(1,Math.sign(determinant(m))*(m[0]*m[2]+m[1]*m[3])/length))):0
}
function mix(a:number,b:number,t:number){return a+(b-a)*t}
export function mixAngle(a:number,b:number,t:number){
  const delta=(b-a)%(2*Math.PI)
  return a+((2*delta)%(2*Math.PI)-delta)*t
}
export function interpolateAffine(a:Affine,b:Affine,t:number,canvas=false):Affine{
  const x=mix(a[4],b[4],t),y=mix(a[5],b[5],t)
  if(t===1)return b
  if((a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2]&&a[3]===b[3])||
     (canvas&&Math.sign(determinant(a))!==Math.sign(determinant(b))))
    return [b[0],b[1],b[2],b[3],x,y]
  if(!t)return a
  const from=scaleOf(a),to=scaleOf(b)
  const sx=mix(from.x,to.x,t),sy=mix(from.y,to.y,t)
  const angle=mixAngle(Math.atan2(a[1],a[0]),Math.atan2(b[1],b[0]),t)
  const second=angle+mixAngle(skewOf(a),skewOf(b),t)
  return [Math.cos(angle)*sx,Math.sin(angle)*sx,-Math.sin(second)*sy,Math.cos(second)*sy,x,y]
}

/** Immutable GDScript Transform2D. A component assignment replaces the value,
 * keeping script copies independent without boxing internal draw matrices. */
export class Transform2D {
  readonly x:Vector2
  readonly y:Vector2
  readonly origin:Vector2
  constructor()
  constructor(copy:Transform2D)
  constructor(rotation:number,origin:Vector2)
  constructor(x:Vector2,y:Vector2,origin:Vector2)
  constructor(rotation:number,scale:Vector2,skew:number,origin:Vector2)
  constructor(a?:Transform2D|number|Vector2,b?:Vector2,c?:number|Vector2,d?:Vector2){
    if(a instanceof Transform2D){
      this.x=a.x;this.y=a.y;this.origin=a.origin
    }else if(a instanceof Vector2){
      if(!(b instanceof Vector2&&c instanceof Vector2))throw TypeError('Invalid Transform2D columns')
      this.x=a;this.y=b;this.origin=c
    }else if(a===undefined){
      this.x=new Vector2(1,0);this.y=new Vector2(0,1);this.origin=new Vector2()
    }else{
      const angle=Math.fround(a),skew=typeof c==='number'?c:0
      const scale=d?b!:new Vector2(1,1)
      const basis=realPose(d??b!,angle,scale,skew)
      this.x=new Vector2(basis[0],basis[1])
      this.y=new Vector2(basis[2],basis[3])
      this.origin=d??b!
    }
  }
  static get IDENTITY(){return new Transform2D()}
  static fromAffine(m:Affine){return new Transform2D(new Vector2(m[0],m[1]),new Vector2(m[2],m[3]),new Vector2(m[4],m[5]))}
  get affine():Affine{return [this.x.x,this.x.y,this.y.x,this.y.y,this.origin.x,this.origin.y]}
  get_origin(){return this.origin}
  get_rotation(){return Math.fround(Math.atan2(this.x.y,this.x.x))}
  get_scale(){return new Vector2(this.x.length(),Math.sign(this.determinant())*this.y.length())}
  get_skew(){return Math.fround(skewOf(this.affine))}
  determinant(){return Math.fround(Math.fround(this.x.x*this.y.y)-Math.fround(this.x.y*this.y.x))}
  is_finite(){return this.affine.every(Number.isFinite)}
  is_equal_approx(b:Transform2D){
    const other=b.affine
    return this.affine.every((n,i)=>nearReal(n,other[i]))
  }
  is_conformal(){
    return nearReal(this.x.x,this.y.y)&&nearReal(this.x.y,-this.y.x)||
      nearReal(this.x.x,-this.y.y)&&nearReal(this.x.y,this.y.x)
  }
  orthonormalized(){
    const x=this.x.normalized(),y=this.y.minus(x.times(vectorDot(x,this.y))).normalized()
    return new Transform2D(x,y,this.origin)
  }
  looking_at(target=new Vector2()){
    const local=this.affine_inverse().times(target),scale=this.get_scale()
    const theta=Math.atan2(local.y*scale.y,local.x*scale.x)
    return new Transform2D(this.get_rotation()+theta,this.origin)
  }
  equals(v:Transform2D){return this.x.equals(v.x)&&this.y.equals(v.y)&&this.origin.equals(v.origin)}
  withX(value:Vector2){return new Transform2D(value,this.y,this.origin)}
  withY(value:Vector2){return new Transform2D(this.x,value,this.origin)}
  withOrigin(value:Vector2){return new Transform2D(this.x,this.y,value)}
  basis_xform(v:Vector2){return this.x.times(v.x).plus(this.y.times(v.y))}
  basis_xform_inv(v:Vector2){
    return new Vector2(this.x.x*v.x+this.x.y*v.y,this.y.x*v.x+this.y.y*v.y)
  }
  inverse(){
    return new Transform2D(new Vector2(this.x.x,this.y.x),new Vector2(this.x.y,this.y.y),
      this.basis_xform_inv(this.origin.times(-1)))
  }
  affine_inverse(){return Transform2D.fromAffine(inverse(this.affine))}
  interpolate_with(other:Transform2D,t:number){return Transform2D.fromAffine(interpolateAffine(this.affine,other.affine,t))}
  translated(v:Vector2){return this.withOrigin(this.origin.plus(v))}
  translated_local(v:Vector2){return this.withOrigin(this.times(v))}
  rotated(angle:number){return new Transform2D(angle,new Vector2()).times(this)}
  rotated_local(angle:number){return this.times(new Transform2D(angle,new Vector2()))}
  scaled(scale:Vector2){
    const s=(v:Vector2)=>new Vector2(v.x*scale.x,v.y*scale.y)
    return new Transform2D(s(this.x),s(this.y),s(this.origin))
  }
  scaled_local(scale:Vector2){return new Transform2D(this.x.times(scale.x),this.y.times(scale.y),this.origin)}
  times(other:Vector2):Vector2
  times(other:Transform2D):Transform2D
  times(other:Vector2|Transform2D){
    return other instanceof Vector2?this.basis_xform(other).plus(this.origin):
      Transform2D.fromAffine(compose32(this.affine,other.affine))
  }
}
export type Bounds=readonly [number,number,number,number]
export function bounds(m:Affine,size:Vector2):Bounds{
  const a=transformPoint(m,new Vector2()),b=transformPoint(m,size)
  const c=transformPoint(m,new Vector2(size.x,0)),d=transformPoint(m,new Vector2(0,size.y))
  const x=Math.min(a.x,b.x,c.x,d.x),y=Math.min(a.y,b.y,c.y,d.y)
  return [x,y,Math.max(a.x,b.x,c.x,d.x)-x,Math.max(a.y,b.y,c.y,d.y)-y]
}
export function intersect(a:Bounds|undefined,b:Bounds):Bounds{
  if(!a)return b
  const x=Math.max(a[0],b[0]),y=Math.max(a[1],b[1])
  return [x,y,Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-x),Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-y)]
}

export function moveLocal(t:Transform2D,axis:0|1,delta:number,scaled:boolean){
  const v=axis?t.y:t.x
  return t.origin.plus((scaled?v:v.normalized()).times(delta))
}
export function angleToPoint(t:Transform2D,scale:Vector2,target:Vector2){
  const p=t.affine_inverse().times(target)
  return Math.fround(Math.atan2(Math.fround(p.y*scale.y),Math.fround(p.x*scale.x)))
}
