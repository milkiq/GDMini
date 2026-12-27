import {Color, Rect2, Rect2i, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion,
  rectExpand,rectGrow,rectGrowIndividual,rectCenter,vectorFromAngle,quaternionFromEuler,packedType,markPacked} from '../value.js'
import * as vector from '../vector-math.js'
import {emptySignal,emptyCallable} from '../object.js'
import * as rect from '../rect-math.js'
import * as colors from '../color-math.js'
import {color_from_hsv,color_from_string,color_from_ok_hsl,color_from_rgbe9995,colorFromValue} from '../color-static.js'
import {Transform2D} from '../affine.js'
import {Basis,Transform3D,AABB,Plane,RID,cross,dot,times,minus,plus,qmul} from './math.js'
import {quaternionFromBasis,vectorOuter,qscale,qslerp,basisSlerp} from '../space-math.js'
import {quaternionArc,quaternionAxisAngle,quaternionVector,vectorQuaternion,
  quaternionAdd,quaternionSubtract,quaternionDivide,quaternionWithComponent} from '../quaternion-math.js'
import {quaternionCall} from './space-methods.js'
import * as spatial from '../space-ops.js'
import * as projection from '../projection-math.js'
import {projectionStatic} from './projection-methods.js'
declare const GDMINI_PROJECTION:boolean

declare const GDMINI_VECTOR_MATH:boolean
declare const GDMINI_COLOR_MATH:boolean
declare const GDMINI_COLOR_OK:boolean
declare const GDMINI_COLOR_RGBE:boolean
type V = Vector2|Vector2i|Vector3|Vector3i|Vector4|Vector4i|Quaternion|Color
const coords = new Map<Function,string>([[Vector2,'xy'],[Vector2i,'xy'],[Vector3,'xyz'],[Vector3i,'xyz'],
  [Vector4,'xyzw'],[Vector4i,'xyzw'],[Quaternion,'xyzw'],[Color,'rgba']])
const types:Record<string,any>={Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Color,Rect2,Rect2i,
  Basis,Transform2D,Transform3D,AABB,Plane,RID}
export function axes(v:any){return v!=null?coords.get(v.constructor):undefined}
export function parts(v:any):number[]{return [...axes(v)!].map(k=>v[k])}
export const hsv=colors.colorHSV
export function isValue(v:any){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof projection.Projection)return true
  return !!axes(v)||v instanceof Rect2||v instanceof Rect2i||v instanceof Transform2D||
    v instanceof Basis||v instanceof Transform3D||v instanceof AABB||v instanceof Plane||v instanceof RID
}
export function valueType(v:any){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof projection.Projection)return 'Projection'
  return Object.keys(types).find(name=>v instanceof types[name])
}
export function interpolateValue(a:any,b:any,t:number){
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t
  if(a instanceof Quaternion&&b instanceof Quaternion)return qslerp(a,b,t)
  if(a instanceof Basis&&b instanceof Basis)return basisSlerp(a,b,t)
  if(a instanceof Transform3D&&b instanceof Transform3D)return a.interpolate_with(b,t)
  if(a instanceof Transform2D&&b instanceof Transform2D)return a.interpolate_with(b,t)
  if((a instanceof Vector2||a instanceof Vector3||a instanceof Vector4||a instanceof Color)&&a.constructor===b?.constructor)
    return vectorCall(a,'lerp',[b,t])
  throw TypeError('Incompatible lerp operands')
}
function preservePacked(a:any[],out:any[]){
  const kind=packedType(a)
  return kind===28?out:markPacked(out,kind as Parameters<typeof markPacked>[1])
}
export const dictionaryEqual=Symbol('dictionaryEqual')
export function same(a:any,b:any,depth=0):boolean{
  if(a===b||a==null&&b==null)return true
  if(a==null||b==null||a.constructor!==b.constructor)return false
  if(depth>100)return false
  if(isValue(a))return a.equals(b)
  if(a[dictionaryEqual])return a[dictionaryEqual](b,depth)
  if(Array.isArray(a))return Array.isArray(b)&&packedType(a)===packedType(b)&&a.length===b.length&&a.every((x,i)=>same(x,b[i],depth+1))
  return false
}
export function updated(v:any,key:string|number,value:any):any{
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof projection.Projection)
    return projection.projectionUpdate(v,key,value)
  if(v instanceof Quaternion)return quaternionWithComponent(v,key,value)
  if(v instanceof Basis)return spatial.basisUpdate(v,key,value)
  if(typeof key==='string'){
    if(v instanceof Transform3D)return spatial.transformUpdate(v,key,value)
    if(v instanceof AABB)return spatial.boxUpdate(v,key,value)
    if(v instanceof Plane)return spatial.planeUpdate(v,key,value)
  }
  const list=axes(v)
  if(list){
    if(v instanceof Color&&(key==='h'||key==='s'||key==='v'||key==='r8'||key==='g8'||key==='b8'||key==='a8'))
      return colors.colorUpdate(v,key,value)
    const i=typeof key==='number'?key:list.indexOf(key)
    if(i<0||i>=list.length)throw RangeError('Invalid component '+key)
    const a=parts(v)
    a[i]=value
    return new v.constructor(...a)
  }
  if(v instanceof Rect2||v instanceof Rect2i){
    const C=v.constructor as any
    if(key==='position')return new C(value,v.size)
    if(key==='size')return new C(v.position,value)
    if(key==='end')return new C(v.position,binary('-',value,v.position))
  }else if(v instanceof Transform2D){
    if(key==='origin')return v.withOrigin(value)
    if(key==='x')return v.withX(value)
    if(key==='y')return v.withY(value)
  }
  throw TypeError('Cannot set value component '+key)
}
export function makeValue(type:string,...args:any[]):any{
  const [a,b,c,d]=args,C=types[type]
  if(typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION){
    if(type==='Projection'){
      if(!args.length)return new projection.Projection()
      if(args.length===1&&a instanceof projection.Projection)return a
      if(args.length===1&&a instanceof Transform3D)return projection.projectionTransform(a)
      if(args.length===4&&args.every(v=>v instanceof Vector4))return new projection.Projection(a,b,c,d)
      if(args.length===16&&args.every(v=>typeof v==='number'))return projection.projectionData(args)
      throw TypeError('Invalid Projection constructor')
    }
    if(type==='Transform3D'&&args.length===1&&a instanceof projection.Projection)return projection.transformProjection(a)
  }
  if(!Object.prototype.hasOwnProperty.call(types,type))throw TypeError('Unknown value type '+type)
  if(type==='RID'){
    if(!args.length)return new RID()
    if(args.length===1&&a instanceof RID)return a
    throw TypeError('Invalid RID constructor')
  }
  if(type==='Plane'){
    if(!args.length)return new Plane()
    if(args.length===1&&a instanceof Plane)return a
    if(args.length===4&&args.every(v=>typeof v==='number'))return new Plane(new Vector3(a,b,c),d)
    if(args.length===3&&args.every(v=>v instanceof Vector3))return spatial.planeFromPoints(a,b,c)
    if(args.length===1&&a instanceof Vector3)return new Plane(a)
    if(args.length===2&&a instanceof Vector3){
      if(b instanceof Vector3)return spatial.planeThrough(a,b)
      if(typeof b==='number')return new Plane(a,b)
    }
    throw TypeError('Invalid Plane constructor')
  }
  if(type==='Color'&&(typeof a==='string'||a instanceof Color))return b===undefined?colorFromValue(a):colorFromValue(a,b)
  if(type==='Quaternion'){
    if(!args.length)return new Quaternion()
    if(args.length===1&&a instanceof Quaternion)return a
    if(args.length===1&&a instanceof Basis)return quaternionFromBasis(a)
    if(args.length===2&&a instanceof Vector3&&b instanceof Vector3)return quaternionArc(a,b)
    if(args.length===2&&a instanceof Vector3&&typeof b==='number')return quaternionAxisAngle(a,b)
    if(args.length===4&&args.every(v=>typeof v==='number'))return new Quaternion(a,b,c,d)
    throw TypeError('Invalid Quaternion constructor')
  }
  if(type==='Basis'){
    // Both the scene reader and Recorder emit three columns as nine
    // numbers. The second component alone cannot identify an axis/angle.
    if(!args.length)return new Basis()
    if(args.length===9&&args.every(v=>typeof v==='number'))
      return new Basis(new Vector3(a,b,c),new Vector3(...args.slice(3,6)),new Vector3(...args.slice(6)))
    if(args.length===3&&args.every(v=>v instanceof Vector3))return new Basis(a,b,c)
    if(args.length===1&&a instanceof Quaternion)return Basis.fromQuaternion(a)
    if(args.length===1&&a instanceof Basis)return a
    if(args.length===2&&a instanceof Vector3&&typeof b==='number')return Basis.fromAxis(a,b)
    throw TypeError('Invalid Basis constructor')
  }
  if(type==='Transform3D'){
    if(!args.length)return new Transform3D()
    if(args.length===12&&args.every(v=>typeof v==='number'))
      return new Transform3D(makeValue('Basis',...args.slice(0,9)),new Vector3(...args.slice(9)))
    if(args.length===4&&args.every(v=>v instanceof Vector3))return new Transform3D(new Basis(a,b,c),d)
    if(args.length===2&&a instanceof Basis&&b instanceof Vector3)return new Transform3D(a,b)
    if(args.length===1&&a instanceof Transform3D)return a
    throw TypeError('Invalid Transform3D constructor')
  }
  if(type==='Transform2D'&&args.length===6)return new Transform2D(new Vector2(a,b),new Vector2(c,d),new Vector2(args[4],args[5]))
  if(type==='AABB'){
    if(!args.length)return new AABB()
    if(args.length===1&&a instanceof AABB)return a
    if(args.length===2&&a instanceof Vector3&&b instanceof Vector3)return new AABB(a,b)
    if(args.length===6&&args.every(v=>typeof v==='number'))return new AABB(new Vector3(a,b,c),new Vector3(...args.slice(3)))
    throw TypeError('Invalid AABB constructor')
  }
  if(type==='Rect2'||type==='Rect2i'){
    const P=type==='Rect2'?Vector2:Vector2i
    if(args.length===4)return new C(new P(a,b),new P(c,d))
    if(args.length===1)return new C(new P(a.position.x,a.position.y),new P(a.size.x,a.size.y))
  }
  if(args.length===1&&axes(a))return new C(...parts(a))
  return new C(...args)
}
export function valueStatic(type:string,name:string,args:any[]){
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&type==='Projection')return projectionStatic(name,args)
  const [x,y,z,w]=args
  switch(type+'.'+name){
    case 'Quaternion.from_euler':return quaternionFromEuler(x)
    case 'Basis.from_euler':return Basis.from_euler(x,y)
    case 'Basis.from_scale':return Basis.from_scale(x)
    case 'Basis.looking_at':return Basis.looking_at(x,y,z)
    case 'Vector2.from_angle':return vectorFromAngle(x)
    case 'Vector3.octahedron_decode':
      if(typeof GDMINI_VECTOR_MATH==='undefined'||GDMINI_VECTOR_MATH)return vector.vecOctDecode(x)
      break
    case 'Color.from_hsv':return color_from_hsv(x,y,z,w)
    case 'Color.from_string':return color_from_string(x,y)
    case 'Color.from_ok_hsl':
      if(typeof GDMINI_COLOR_OK==='undefined'||GDMINI_COLOR_OK)return color_from_ok_hsl(x,y,z,w)
      break
    case 'Color.from_rgbe9995':
      if(typeof GDMINI_COLOR_RGBE==='undefined'||GDMINI_COLOR_RGBE)return color_from_rgbe9995(x)
      break
  }
  if(typeof GDMINI_COLOR_MATH==='undefined'||GDMINI_COLOR_MATH)switch(type+'.'+name){
    case 'Color.from_rgba8':return colors.color8(x,y,z,w)
    case 'Color.hex':return colors.colorHex(x)
    case 'Color.html':return colors.colorHTML(x)
    case 'Color.html_is_valid':return colors.colorHTMLValid(x)
  }
  throw TypeError('Unknown value method '+type+'.'+name)
}
export function approx(a:number,b:number){return a===b||Math.abs(a-b)<Math.max(.00001,.00001*Math.abs(a))}
export function clamp(x:number,lo:number,hi:number){return Math.max(lo,Math.min(x,hi))}
function vectorMap(v:any,fn:(a:number,i:number)=>number){return new v.constructor(...parts(v).map(fn))}
export function vectorCall(v:any,name:string,args:any[]):any{
  const [p,q,r,t,e,l,h]=args
  if(v instanceof Quaternion)return quaternionCall(v,name,args)
  if(v instanceof Vector3&&name==='outer')return vectorOuter(v,p)
  if(typeof GDMINI_VECTOR_MATH==='undefined'||GDMINI_VECTOR_MATH){
    switch(name){
      case 'slerp':return vector.vecSlerp(v,p,q)
      case 'bezier_interpolate':return vector.vecBezier(v,p,q,r,t)
      case 'bezier_derivative':return vector.vecDerivative(v,p,q,r,t)
      case 'cubic_interpolate':return vector.vecCubic(v,p,q,r,t)
      case 'cubic_interpolate_in_time':return vector.vecCubicTime(v,p,q,r,t,e,l,h)
      case 'octahedron_encode':return vector.vecOctEncode(v)
    }
  }
  if((typeof GDMINI_COLOR_MATH==='undefined'||GDMINI_COLOR_MATH)&&v instanceof Color)switch(name){
    case 'blend':return colors.colorBlend(v,p)
    case 'inverted':return colors.colorInvert(v)
    case 'clamp':return colors.colorClamp(v,p,q)
    case 'get_luminance':return colors.colorLuminance(v)
    case 'linear_to_srgb':return colors.colorSrgb(v)
    case 'srgb_to_linear':return colors.colorLinear(v)
    case 'to_argb32':return colors.colorARGB(v)
    case 'to_abgr32':return colors.colorABGR(v)
    case 'to_rgba32':return colors.colorRGBA(v)
  }
  if(v instanceof Vector2i||v instanceof Vector3i||v instanceof Vector4i){
    switch(name){
      case 'length':return vector.vecLength(v)
      case 'length_squared':return vector.vecLengthSquared(v)
      case 'distance_to':return vector.vecDistance(v,p)
      case 'distance_squared_to':return vector.vecDistanceSquared(v,p)
    }
  }
  const list=axes(v)!
  const map=(fn:(a:number,b:number,i:number)=>number)=>vectorMap(v,(a,i)=>fn(a,p?.[list[i]],i))
  const square=()=>parts(v).reduce((n,k)=>n+k*k,0)
  switch(name){
    case 'length_squared':return Math.fround(square())
    case 'length':return Math.fround(Math.sqrt(square()))
    case 'normalized':{
      const n=Math.sqrt(square())
      return n?vectorMap(v,x=>x/n):v
    }
    case 'limit_length':{
      const n=Math.sqrt(square()),limit=p??1
      return n>limit?vectorMap(v,x=>x*limit/n):v
    }
    case 'is_finite':return parts(v).every(Number.isFinite)
    case 'is_normalized':return Math.abs(square()-1)<.00001
    case 'min_axis_index':return parts(v).reduce((j,x,i)=>x<=v[list[j]]?i:j,0)
    case 'max_axis_index':return parts(v).reduce((j,x,i)=>x>v[list[j]]?i:j,0)
    case 'inverse':return vectorMap(v,x=>1/x)
    case 'sign':return vectorMap(v,Math.sign)
    case 'move_toward':{
      const d=vectorCall(v,'distance_to',[p])
      return d<=q||d<.00001?p:map((a,b)=>a+(b-a)*q/d)
    }
    case 'slide':case 'bounce':case 'reflect':case 'project':{
      const d=vectorCall(v,'dot',[p])
      if(name==='project')return map((_,b)=>b*d/vectorCall(p,'length_squared',[]))
      if(name==='slide')return map((a,b)=>a-b*d)
      return map((a,b)=>(a-2*b*d)*(name==='bounce'?1:-1))
    }
    case 'signed_angle_to':{
      const turn=cross(v,p)
      return Math.atan2(vectorCall(turn,'length',[]),dot(v,p))*(dot(turn,q)<0?-1:1)
    }
    case 'is_equal_approx':return parts(v).every((x,i)=>approx(x,p[list[i]]))
    case 'is_zero_approx':return parts(v).every(x=>approx(x,0))
    case 'dot':return Math.fround(parts(v).reduce((n,k,i)=>n+k*p[list[i]],0))
    case 'cross':return list.length===2?v.x*p.y-v.y*p.x:cross(v,p)
    case 'distance_to':case 'distance_squared_to':{
      const k=parts(v).reduce((n,x,i)=>n+(x-p[list[i]])**2,0)
      return Math.fround(name==='distance_to'?Math.sqrt(k):k)
    }
    case 'direction_to':return vectorCall(binary('-',p,v),'normalized',[])
    case 'angle':return Math.atan2(v.y,v.x)
    case 'angle_to_point':return Math.atan2(p.y-v.y,p.x-v.x)
    case 'angle_to':return list.length===2?Math.atan2(v.x*p.y-v.y*p.x,v.x*p.x+v.y*p.y):
      Math.atan2(vectorCall(cross(v,p),'length',[]),dot(v,p))
    case 'orthogonal':return new Vector2(v.y,-v.x)
    case 'rotated':return list.length===2?
      new Vector2(v.x*Math.cos(p)-v.y*Math.sin(p),v.x*Math.sin(p)+v.y*Math.cos(p)):Basis.fromAxis(p,q).transform(v)
    case 'abs':return vectorMap(v,Math.abs)
    case 'floor':return vectorMap(v,Math.floor)
    case 'ceil':return vectorMap(v,Math.ceil)
    case 'round':return vectorMap(v,x=>Math.sign(x)*Math.round(Math.abs(x)))
    case 'lerp':return map((a,b)=>a+(b-a)*q)
    case 'clamp':return map((a,b,i)=>clamp(a,b,q[list[i]]))
    case 'clampf':case 'clampi':return vectorMap(v,x=>clamp(x,p,q))
    case 'minf':case 'mini':return vectorMap(v,x=>Math.min(x,p))
    case 'maxf':case 'maxi':return vectorMap(v,x=>Math.max(x,p))
    case 'snapped':case 'snappedf':case 'snappedi':return map((a,b)=>{
      const step=name==='snapped'?b:p
      return step?Math.floor(a/step+.5)*step:a
    })
    case 'posmod':case 'posmodv':return map((a,b)=>{
      const d=name==='posmodv'?b:p
      return ((a%d)+d)%d
    })
    case 'min':return map((a,b)=>Math.min(a,b))
    case 'max':return map((a,b)=>Math.max(a,b))
    case 'darkened':return new Color(v.r*(1-p),v.g*(1-p),v.b*(1-p),v.a)
    case 'lightened':return new Color(v.r+(1-v.r)*p,v.g+(1-v.g)*p,v.b+(1-v.b)*p,v.a)
    case 'to_html':return colors.colorToHTML(v,p)
  }
  throw TypeError('Unknown vector method '+name)
}
export function rectCall(r:Rect2|Rect2i,name:string,args:any[]){
  const [p,q,x,y]=args
  switch(name){
    case 'abs':return rect.rectAbs(r)
    case 'get_center':return r instanceof Rect2?rectCenter(r):rect.rectCenterI(r)
    case 'expand':return r instanceof Rect2?rectExpand(r,p):rect.rectExpandI(r,p)
    case 'grow':return r instanceof Rect2?rectGrow(r,p):rect.rectGrowI(r,p)
    case 'grow_individual':return rect.rectGrowSides(r,p,q,x,y)
    case 'grow_side':return rect.rectGrowSide(r,p,q)
    case 'get_area':return rect.rectArea(r)
    case 'has_area':return rect.rectHasArea(r)
    case 'has_point':return r.has_point(p)
    case 'merge':return rect.rectMerge(r,p)
    case 'encloses':return rect.rectEncloses(r,p)
    case 'intersects':return rect.rectIntersects(r,p,q)
    case 'intersection':return rect.rectIntersection(r,p)
    case 'get_support':if(r instanceof Rect2)return rect.rectSupport(r,p);break
    case 'is_equal_approx':if(r instanceof Rect2)return rect.rectIsEqual(r,p);break
    case 'is_finite':if(r instanceof Rect2)return rect.rectIsFinite(r);break
  }
  throw TypeError('Unknown rectangle method '+name)
}

export function truth(v:any):boolean{
  if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&v instanceof projection.Projection)
    return !v.equals(new projection.Projection())
  if(v===emptySignal||v===emptyCallable)return false
  if(v instanceof RID)return v.is_valid()
  if(v instanceof Quaternion)return !v.equals(new Quaternion())
  if(v instanceof Basis)return !v.equals(new Basis())
  if(v instanceof Transform3D)return !v.equals(new Transform3D())
  if(v instanceof AABB)return !v.equals(new AABB())
  if(v instanceof Plane)return !v.equals(new Plane())
  if(v==null||v===false||v===0||v==='')return false
  if(Array.isArray(v))return !!v.length
  if(v[dictionaryEqual])return v.size()!==0
  if(axes(v))return parts(v).some(x=>x!==0)
  return true
}
export function unary(op:string,v:any){
  switch(op){
    case 'not':return !truth(v)
    case 'unary-':return v instanceof Color?colors.colorNegative(v):v instanceof Plane?new Plane(times(v.normal,-1),-v.d):axes(v)?vectorMap(v,x=>-x):-v
    case 'unary+':return v
    case '~':return -1-v
  }
  throw TypeError('Unknown unary operator '+op)
}
export function formatText(fmt:string,value:any){
  const args=Array.isArray(value)?value:[value]
  let i=0
  return fmt.replace(/%([0+ -]*)(\d*)(?:\.(\d+))?([sdifxX%])/g,(_,flags,width,digits,spec)=>{
    if(spec==='%')return '%'
    const item=args[i++]
    let out=spec==='s'?String(item):spec==='f'?Number(item).toFixed(digits===undefined?6:+digits):
      Math.trunc(item).toString(spec==='x'||spec==='X'?16:10)
    if(spec==='X')out=out.toUpperCase()
    if(flags.includes('+')&&item>=0)out='+'+out
    if(flags.includes('-'))return out.padEnd(+width)
    if(flags.includes('0')&&/^[+-]/.test(out))return out[0]+out.slice(1).padStart(+width-1,'0')
    return out.padStart(+width,flags.includes('0')?'0':' ')
  })
}
// GDScript uses signed 64-bit masks. Mini-game VMs may lack BigInt, and a
// single JS bitwise operation would wrap shifts at 32 instead of 64.
const word=0x100000000
function signed64(hi:number,lo:number){return (hi|0)*word+(lo>>>0)}
function bits(op:string,a:number,b:number){
  if(!Number.isInteger(a)||!Number.isInteger(b))throw RangeError('Expected integer operands')
  const hi=Math.floor(a/word)|0,lo=a>>>0
  const other=Math.floor(b/word)|0
  if(op==='&')return signed64(hi&other,lo&b)
  if(op==='|')return signed64(hi|other,lo|b)
  if(op==='^')return signed64(hi^other,lo^b)
  const shift=b&63
  if(!shift)return signed64(hi,lo)
  if(op==='<<')return shift>=32?signed64(lo<<(shift-32),0):
    signed64((hi<<shift)|(lo>>>(32-shift)),lo<<shift)
  return shift>=32?signed64(hi>>31,hi>>(shift-32)):
    signed64(hi>>shift,(lo>>>shift)|(hi<<(32-shift)))
}
export function binary(op:string,a:any,b:any,scalarFloat=false):any{
  if((op==='<'||op==='>'||op==='<='||op==='>=')&&axes(a)&&!(a instanceof Color||a instanceof Quaternion)&&a.constructor===b?.constructor)
    return vector.vecCompare(a,b,op)
  if(op==='*'||op==='/'||op==='%'){
    const swap=typeof a==='number'&&op==='*',v=swap?b:a,other=swap?a:b
    if(v instanceof Vector2i||v instanceof Vector3i||v instanceof Vector4i)
      return vector.vecBinary(v,other,op,typeof other==='number'&&(scalarFloat||!Number.isInteger(other)))
  }
  switch(op){
    case '==':return same(a,b)
    case '!=':return !same(a,b)
    case 'in':return Array.isArray(b)?b.some(x=>same(x,a)):typeof b==='string'?b.includes(a):b.has(a)
    case 'and':return truth(a)&&truth(b)
    case 'or':return truth(a)||truth(b)
    case 'xor':return truth(a)!==truth(b)
    case '<':return a<b
    case '>':return a>b
    case '>=':return a>=b
    case '<=':return a<=b
    case '&':case '|':case '^':case '<<':case '>>':return bits(op,a,b)
    case '%':if(typeof a==='string')return formatText(a,b);break
    case '+':
      if(Array.isArray(a)&&Array.isArray(b))return packedType(a)===packedType(b)?preservePacked(a,a.concat(b)):a.concat(b)
      if(a instanceof Quaternion&&b instanceof Quaternion)return quaternionAdd(a,b)
      if(a instanceof Vector3&&b instanceof Vector3)return plus(a,b)
      break
    case '-':
      if(a instanceof Quaternion&&b instanceof Quaternion)return quaternionSubtract(a,b)
      if(a instanceof Vector3&&b instanceof Vector3)return minus(a,b)
      break
    case '/':
      if(typeof b==='number'){
        if(a instanceof Quaternion)return quaternionDivide(a,b)
        if(a instanceof Basis)return spatial.basisDivide(a,b)
        if(a instanceof Transform3D)return spatial.transformDivide(a,b)
      }
      break
    case '*':
      if(typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION){
        if(a instanceof projection.Projection&&b instanceof Vector4)return projection.projectionVector(a,b)
        if(a instanceof Vector4&&b instanceof projection.Projection)return projection.vectorProjection(a,b)
        if(a instanceof projection.Projection&&b instanceof projection.Projection)return projection.projectionProduct(a,b)
        if(a instanceof projection.Projection||b instanceof projection.Projection)throw TypeError('Invalid Projection product')
      }
      if(typeof a==='number'||typeof b==='number'){
        const [v,k]=typeof a==='number'?[b,a]:[a,b]
        if(v instanceof Quaternion)return qscale(v,k)
        if(a instanceof Basis)return spatial.basisScalar(a,k)
        if(a instanceof Transform3D)return spatial.transformScalar(a,k)
        if(b instanceof Basis||b instanceof Transform3D)throw TypeError('Expected right-hand scalar')
      }
      if(a instanceof Quaternion&&b instanceof Quaternion)return qmul(a,b)
      if(a instanceof Quaternion&&b instanceof Vector3)return quaternionVector(a,b)
      if(b instanceof Quaternion&&a instanceof Vector3)return vectorQuaternion(a,b)
      if(a instanceof Transform3D&&b instanceof Plane)return spatial.transformPlane(a,b)
      if(b instanceof Transform3D&&a instanceof Plane)return spatial.planeTransform(a,b)
      if(a instanceof Transform3D&&b instanceof AABB)return spatial.transformBox(a,b)
      if(b instanceof Transform3D&&a instanceof AABB)return spatial.boxTransform(a,b)
      if(b instanceof Transform3D&&Array.isArray(a)&&packedType(a)===36)return spatial.pointsTransform(a,b)
      if(a instanceof Transform3D&&Array.isArray(b)&&packedType(b)===36)return spatial.transformPoints(a,b)
      if(a instanceof Transform2D&&Array.isArray(b))return preservePacked(b,b.map(p=>a.times(p)))
      if(b instanceof Transform2D&&Array.isArray(a))return binary('*',b.inverse(),a)
      if(a instanceof Transform3D&&b instanceof Transform3D)return a.compose(b)
      if(a instanceof Transform3D&&b instanceof Vector3)return a.transform(b)
      if(b instanceof Transform3D&&a instanceof Vector3)return spatial.vectorTransform(a,b)
      if(a instanceof Basis&&b instanceof Basis)return a.compose(b)
      if(a instanceof Basis&&b instanceof Vector3)return a.transform(b)
      if(b instanceof Basis&&a instanceof Vector3)return b.inverseTransform(a)
      if(a instanceof Transform2D)return a.times(b)
      if(b instanceof Transform2D)return b.inverse().times(a)
      if(a instanceof Vector3&&typeof b==='number')return times(a,b)
      if(b instanceof Vector3&&typeof a==='number')return times(b,a)
      break
  }
  if(a instanceof Quaternion||b instanceof Quaternion||a instanceof Basis||b instanceof Basis||
      a instanceof Transform3D||b instanceof Transform3D||a instanceof Plane||b instanceof Plane||
      a instanceof AABB||b instanceof AABB||
      (typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&(a instanceof projection.Projection||b instanceof projection.Projection))
    throw TypeError('Invalid spatial value operands')
  const left=axes(a),right=axes(b)
  if(left||right){
    const v=left?a:b
    return vectorMap(v,(_,i)=>binary(op,left?a[left[i]]:a,right?b[right[i]]:b))
  }
  switch(op){
    case '+':return a+b
    case '-':return a-b
    case '*':return a*b
    case '/':return a/b
    case '%':return a%b
    case '**':return a**b
  }
  throw TypeError('Invalid operator '+op)
}
