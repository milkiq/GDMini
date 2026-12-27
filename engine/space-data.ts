// Only closed, numeric Variant layouts. Text, binary, and hash use basis
// rows. Script fields, the Recorder, JSON.from_native and str use columns.
import {Quaternion,Vector2,Vector3} from './value.js'
import {Transform2D} from './affine.js'
import {AABB,Basis,Plane,Transform3D,quaternionFromBasis} from './space-math.js'
import {Projection,projectionFields,projectionData,projectionTransform,transformProjection} from './projection-math.js'
declare const GDMINI_PROJECTION:boolean

function rows({x,y,z}:Basis){
  return [x.x,y.x,z.x,x.y,y.y,z.y,x.z,y.z,z.z]
}
export function spaceInfo(v:unknown):[string,number[]]|undefined{
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof Projection)
    return ['Projection',projectionFields(v)]
  if(v instanceof Plane)return ['Plane',[v.x,v.y,v.z,v.d]]
  if(v instanceof AABB){
    const {position:p,size:s}=v
    return ['AABB',[p.x,p.y,p.z,s.x,s.y,s.z]]
  }
  if(v instanceof Basis)return ['Basis',rows(v)]
  if(v instanceof Transform3D){
    const o=v.origin
    return ['Transform3D',[...rows(v.basis),o.x,o.y,o.z]]
  }
}
export function spaceData(type:string,a:number[]){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&type==='Projection'&&a.length===16)
    return projectionData(a)
  const point=(i:number)=>new Vector3(a[i],a[i+1],a[i+2])
  const column=(i:number)=>new Vector3(a[i],a[i+3],a[i+6])
  if(type==='Plane'&&a.length===4)return new Plane(point(0),a[3])
  if(type==='AABB'&&a.length===6)return new AABB(point(0),point(3))
  if(type==='Basis'&&a.length===9||type==='Transform3D'&&a.length===12){
    const b=new Basis(column(0),column(1),column(2))
    return type==='Basis'?b:new Transform3D(b,point(9))
  }
}
export function spaceDefault(type?:string){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&type==='Projection')return new Projection()
  switch(type){
    case 'Plane':return new Plane()
    case 'AABB':return new AABB()
    case 'Basis':return new Basis()
    case 'Transform3D':return new Transform3D()
  }
}
export function spaceKey(v:unknown){
  const info=spaceInfo(v)
  if(info)return info[0]+':'+info[1].join(',')
}
export function spaceEqual(a:unknown,b:unknown){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&a instanceof Projection)
    return b instanceof Projection&&a.equals(b)
  if(a instanceof Basis)return b instanceof Basis&&a.equals(b)
  if(a instanceof Transform3D)return b instanceof Transform3D&&a.equals(b)
  if(a instanceof AABB)return b instanceof AABB&&a.equals(b)
  if(a instanceof Plane)return b instanceof Plane&&a.equals(b)
}
export function spaceTruth(v:unknown){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof Projection)return !v.equals(new Projection())
  if(v instanceof Basis)return !v.equals(new Basis())
  if(v instanceof Transform3D)return !v.equals(new Transform3D())
  if(v instanceof AABB)return !v.equals(new AABB())
  if(v instanceof Plane)return !v.equals(new Plane())
}
export function spaceTag(v:unknown){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof Projection)return 19
  if(v instanceof Plane)return 14
  if(v instanceof AABB)return 16
  if(v instanceof Basis)return 17
  if(v instanceof Transform3D)return 18
}
function asTransform(v:unknown){
  if(v instanceof Transform3D)return v
  if(v instanceof Quaternion)return new Transform3D(Basis.fromQuaternion(v))
  if(v instanceof Basis)return new Transform3D(v)
  if(v instanceof Transform2D){
    const lift=(p:Vector2)=>new Vector3(p.x,p.y,0)
    return new Transform3D(new Basis(lift(v.x),lift(v.y)),lift(v.origin))
  }
  return new Transform3D()
}
export function spaceConvert(v:unknown,type:number){
  if(typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION){
    if(type===19)return v instanceof Projection?v:projectionTransform(asTransform(v))
    if(type===18&&v instanceof Projection)return transformProjection(v)
  }
  switch(type){
    case 11:
      if(v instanceof Transform3D){
        const flat=(p:Vector3)=>new Vector2(p.x,p.y)
        return new Transform2D(flat(v.basis.x),flat(v.basis.y),flat(v.origin))
      }
      break
    case 14:return v instanceof Plane?v:new Plane()
    case 15:
      if(v instanceof Basis||v instanceof Transform3D)return quaternionFromBasis(v instanceof Basis?v:v.basis)
      break
    case 16:return v instanceof AABB?v:new AABB()
    case 17:
      if(v instanceof Basis)return v
      if(v instanceof Quaternion)return Basis.fromQuaternion(v)
      if(v instanceof Transform3D)return v.basis
      return new Basis()
    case 18:return asTransform(v)
  }
}
