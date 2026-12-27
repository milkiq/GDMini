import {Vector3,markPacked} from './value.js'
import {AABB,Basis,Plane,Transform3D,cross,dot,minus,normalized,plus,times} from './space-math.js'

const f=Math.fround
export function planeFromPoints(a:Vector3,b:Vector3,c:Vector3){
  const n=normalized(cross(minus(a,c),minus(a,b)))
  return new Plane(n,dot(n,a))
}
export function planeThrough(normal:Vector3,point:Vector3){return new Plane(normal,dot(normal,point))}
export function planeNegative(p:Plane){return new Plane(times(p.normal,-1),-p.d)}
export function basisColumn(a:Basis,key:number|string){
  switch(key){
    case 0:case 'x':return a.x
    case 1:case 'y':return a.y
    case 2:case 'z':return a.z
    default:throw RangeError('Invalid Basis column')
  }
}
export function basisUpdate(a:Basis,key:number|string,value:Vector3){
  if(!(value instanceof Vector3))throw TypeError('Expected Vector3 column')
  switch(key){
    case 0:case 'x':return new Basis(value,a.y,a.z)
    case 1:case 'y':return new Basis(a.x,value,a.z)
    case 2:case 'z':return new Basis(a.x,a.y,value)
    default:throw RangeError('Invalid Basis column')
  }
}
export function transformUpdate(a:Transform3D,key:string,value:Vector3|Basis){
  if(key==='basis'&&value instanceof Basis)return new Transform3D(value,a.origin)
  if(key==='origin'&&value instanceof Vector3)return new Transform3D(a.basis,value)
  throw TypeError('Invalid Transform3D component')
}
export function boxUpdate(a:AABB,key:string,value:Vector3){
  if(!(value instanceof Vector3))throw TypeError('Expected Vector3 box component')
  if(key==='position')return new AABB(value,a.size)
  if(key==='size')return new AABB(a.position,value)
  if(key==='end')return new AABB(a.position,minus(value,a.position))
  throw TypeError('Invalid AABB component')
}
export function planeUpdate(a:Plane,key:string,value:Vector3|number){
  if(key==='normal'&&value instanceof Vector3)return new Plane(value,a.d)
  if(typeof value==='number'){
    if(key==='d')return new Plane(a.normal,value)
    if(key==='x'||key==='y'||key==='z')
      return new Plane(new Vector3(key==='x'?value:a.x,key==='y'?value:a.y,key==='z'?value:a.z),a.d)
  }
  throw TypeError('Invalid Plane component')
}

export function basisProduct(a:Basis,b:Basis){return a.compose(b)}
export function basisVector(a:Basis,v:Vector3){return a.transform(v)}
export function vectorBasis(v:Vector3,a:Basis){return a.inverseTransform(v)}
export function basisScalar(a:Basis,k:number){
  const s=f(k)
  return new Basis(times(a.x,s),times(a.y,s),times(a.z,s))
}
function divided(v:Vector3,k:number){return new Vector3(v.x/k,v.y/k,v.z/k)}
export function basisDivide(a:Basis,k:number){
  const s=f(k)
  return new Basis(divided(a.x,s),divided(a.y,s),divided(a.z,s))
}
export function transformScalar(t:Transform3D,k:number){return new Transform3D(basisScalar(t.basis,k),times(t.origin,f(k)))}
export function transformDivide(t:Transform3D,k:number){return new Transform3D(basisDivide(t.basis,k),divided(t.origin,f(k)))}
export function transformProduct(a:Transform3D,b:Transform3D){return a.compose(b)}
export function transformInterpolate(a:Transform3D,b:Transform3D,t:number){return a.interpolate_with(b,t)}
export function transformVector(t:Transform3D,v:Vector3){return t.transform(v)}
export function vectorTransform(v:Vector3,t:Transform3D){return t.basis.inverseTransform(minus(v,t.origin))}
export function transformPoints(t:Transform3D,a:Vector3[]){return markPacked(a.map(v=>t.transform(v)),36)}
export function pointsTransform(a:Vector3[],t:Transform3D){return markPacked(a.map(v=>vectorTransform(v,t)),36)}

// Planes require inverse-transpose normals, even though right multiplication
// by a transform uses the transpose alone for vectors and boxes.
export function transformPlane(t:Transform3D,p:Plane){
  const normal=normalized(t.basis.inverse().inverseTransform(p.normal))
  return planeThrough(normal,t.transform(p.get_center()))
}
export function planeTransform(p:Plane,t:Transform3D){
  const normal=normalized(t.basis.inverseTransform(p.normal))
  return planeThrough(normal,t.affine_inverse().transform(p.get_center()))
}
export function transformBox(t:Transform3D,a:AABB){
  const p=a.position,e=a.end
  let lo=t.origin,hi=t.origin
  for(const k of ['x','y','z'] as const){
    const u=times(t.basis[k],p[k]),v=times(t.basis[k],e[k])
    lo=plus(lo,new Vector3(Math.min(u.x,v.x),Math.min(u.y,v.y),Math.min(u.z,v.z)))
    hi=plus(hi,new Vector3(Math.max(u.x,v.x),Math.max(u.y,v.y),Math.max(u.z,v.z)))
  }
  return new AABB(lo,minus(hi,lo))
}
export function boxTransform(a:AABB,t:Transform3D){
  const p=a.position,e=a.end
  let lo=vectorTransform(e,t),hi=lo
  for(let i=6;i>=0;i--){
    const v=vectorTransform(new Vector3(i&4?e.x:p.x,i&2?e.y:p.y,i&1?e.z:p.z),t)
    lo=new Vector3(Math.min(lo.x,v.x),Math.min(lo.y,v.y),Math.min(lo.z,v.z))
    hi=new Vector3(Math.max(hi.x,v.x),Math.max(hi.y,v.y),Math.max(hi.z,v.z))
  }
  return new AABB(lo,minus(hi,lo))
}
