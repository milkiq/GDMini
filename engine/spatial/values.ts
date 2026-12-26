import {Color, Rect2, Rect2i, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, Quaternion,
  rectExpand,rectGrow,rectGrowIndividual,rectCenter,vectorFromAngle} from '../value.js'
import {color_from_hsv,colorFromValue} from '../color-static.js'
import {Transform2D} from '../affine.js'
import {Basis,Transform3D,AABB,cross,dot,normalized,times,minus,plus} from './math.js'

type V = Vector2|Vector2i|Vector3|Vector3i|Vector4|Vector4i|Quaternion|Color
const coords = new Map<Function,string>([[Vector2,'xy'],[Vector2i,'xy'],[Vector3,'xyz'],[Vector3i,'xyz'],
  [Vector4,'xyzw'],[Vector4i,'xyzw'],[Quaternion,'xyzw'],[Color,'rgba']])
const types:Record<string,any>={Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Color,Rect2,Rect2i,
  Basis,Transform2D,Transform3D,AABB}
export function axes(v:any){return v!=null?coords.get(v.constructor):undefined}
export function parts(v:any):number[]{return [...axes(v)!].map(k=>v[k])}
export function hsv({r,g,b}:Color){
  const v=Math.max(r,g,b),chroma=v-Math.min(r,g,b)
  const h=chroma===0?0:v===r?(g-b)/chroma:v===g?2+(b-r)/chroma:4+(r-g)/chroma
  return {h:(h<0?h+6:h)/6,s:v===0?0:chroma/v,v}
}
export function isValue(v:any){
  return !!axes(v)||v instanceof Rect2||v instanceof Rect2i||v instanceof Transform2D||
    v instanceof Basis||v instanceof Transform3D||v instanceof AABB
}
export function valueType(v:any){
  return Object.keys(types).find(name=>v instanceof types[name])
}
export function same(a:any,b:any):boolean{
  if(a===b||a==null&&b==null)return true
  if(a==null||b==null||a.constructor!==b.constructor)return false
  if(isValue(a))return a.equals(b)
  if(Array.isArray(a))return a.length===b.length&&a.every((x,i)=>same(x,b[i]))
  return false
}
export function updated(v:any,key:string|number,value:any){
  const list=axes(v)
  if(list){
    if(v instanceof Color&&(key==='h'||key==='s'||key==='v')){
      const c=hsv(v);c[key]=value
      return color_from_hsv(c.h,c.s,c.v,v.a)
    }
    const i=typeof key==='number'?key:list.indexOf(key)
    if(i<0||i>=list.length)throw RangeError('Invalid component '+key)
    const a=parts(v)
    a[i]=value
    return new v.constructor(...a)
  }
  if(v instanceof Rect2||v instanceof Rect2i||v instanceof AABB){
    const C=v.constructor as any
    if(key==='position')return new C(value,v.size)
    if(key==='size')return new C(v.position,value)
    if(key==='end')return new C(v.position,binary('-',value,v.position))
  }else if(v instanceof Transform2D){
    if(key==='origin')return v.withOrigin(value)
    if(key==='x')return v.withX(value)
    if(key==='y')return v.withY(value)
  }else if(v instanceof Basis){
    if(key==='x'||key==='y'||key==='z')return new Basis(key==='x'?value:v.x,key==='y'?value:v.y,key==='z'?value:v.z)
  }else if(v instanceof Transform3D){
    if(key==='basis')return new Transform3D(value,v.origin)
    if(key==='origin')return new Transform3D(v.basis,value)
  }
  throw TypeError('Cannot set value component '+key)
}
export function makeValue(type:string,...args:any[]):any{
  const [a,b,c,d]=args,C=types[type]
  if(!Object.prototype.hasOwnProperty.call(types,type))throw TypeError('Unknown value type '+type)
  if(type==='Color'&&(typeof a==='string'||a instanceof Color))return b===undefined?colorFromValue(a):colorFromValue(a,b)
  if(type==='Basis'){
    // Both the scene reader and Recorder emit three columns as nine
    // numbers. The second component alone cannot identify an axis/angle.
    if(args.length===9)return new Basis(new Vector3(a,b,c),new Vector3(...args.slice(3,6)),new Vector3(...args.slice(6)))
    if(a instanceof Quaternion)return Basis.fromQuaternion(a)
    if(a instanceof Basis)return a
    if(args.length===2&&a instanceof Vector3&&typeof b==='number')return Basis.fromAxis(a,b)
  }
  if(type==='Transform3D'){
    if(args.length===12)return new Transform3D(makeValue('Basis',...args.slice(0,9)),new Vector3(...args.slice(9)))
    if(args.length===4)return new Transform3D(new Basis(a,b,c),d)
    if(a instanceof Transform3D)return a
  }
  if(type==='Transform2D'&&args.length===6)return new Transform2D(new Vector2(a,b),new Vector2(c,d),new Vector2(args[4],args[5]))
  if(type==='AABB'&&args.length===6)return new AABB(new Vector3(a,b,c),new Vector3(...args.slice(3)))
  if(type==='Rect2'||type==='Rect2i'){
    const P=type==='Rect2'?Vector2:Vector2i
    if(args.length===4)return new C(new P(a,b),new P(c,d))
    if(args.length===1)return new C(new P(a.position.x,a.position.y),new P(a.size.x,a.size.y))
  }
  if(args.length===1&&axes(a))return new C(...parts(a))
  return new C(...args)
}
export function valueStatic(type:string,name:string,args:any[]){
  const [x,y,z,w]=args
  switch(type+'.'+name){
    case 'Basis.from_euler':return Basis.from_euler(x,y)
    case 'Basis.from_scale':return Basis.from_scale(x)
    case 'Basis.looking_at':return Basis.looking_at(x,y,z)
    case 'Vector2.from_angle':return vectorFromAngle(x)
    case 'Color.from_hsv':return color_from_hsv(x,y,z,w)
  }
  throw TypeError('Unknown value method '+type+'.'+name)
}
export function approx(a:number,b:number){return a===b||Math.abs(a-b)<Math.max(.00001,.00001*Math.abs(a))}
export function clamp(x:number,lo:number,hi:number){return Math.max(lo,Math.min(x,hi))}
function vectorMap(v:any,fn:(a:number,i:number)=>number){return new v.constructor(...parts(v).map(fn))}
export function vectorCall(v:any,name:string,args:any[]):any{
  const [p,q]=args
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
    case 'min':return map((a,b)=>Math.min(a,b))
    case 'max':return map((a,b)=>Math.max(a,b))
    case 'darkened':return new Color(v.r*(1-p),v.g*(1-p),v.b*(1-p),v.a)
    case 'lightened':return new Color(v.r+(1-v.r)*p,v.g+(1-v.g)*p,v.b+(1-v.b)*p,v.a)
    case 'to_html':return parts(v).slice(0,p===false?3:4).map(x=>Math.round(clamp(x,0,1)*255).toString(16).padStart(2,'0')).join('')
  }
  throw TypeError('Unknown vector method '+name)
}
export function rectCall(r:Rect2,name:string,args:any[]){
  const [p,q]=args
  switch(name){
    case 'get_center':return rectCenter(r)
    case 'expand':return rectExpand(r,p)
    case 'grow':return rectGrow(r,p)
    case 'grow_side':return rectGrowIndividual(r,p===0?q:0,p===1?q:0,p===2?q:0,p===3?q:0)
    case 'has_area':return r.size.x>0&&r.size.y>0
    case 'has_point':return r.has_point(p)
    case 'merge':return rectExpand(rectExpand(r,p.position),p.end)
    case 'intersects':{
      const a=Math.min(r.end.x,p.end.x)-Math.max(r.position.x,p.position.x)
      const b=Math.min(r.end.y,p.end.y)-Math.max(r.position.y,p.position.y)
      return q?a>=0&&b>=0:a>0&&b>0
    }
  }
  throw TypeError('Unknown Rect2 method '+name)
}

export function truth(v:any):boolean{
  if(v==null||v===false||v===0||v==='')return false
  if(Array.isArray(v))return !!v.length
  if(axes(v))return parts(v).some(x=>x!==0)
  return true
}
export function unary(op:string,v:any){
  switch(op){
    case 'not':return !truth(v)
    case 'unary-':return axes(v)?vectorMap(v,x=>-x):-v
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
export function binary(op:string,a:any,b:any):any{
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
      if(Array.isArray(a)&&Array.isArray(b))return a.concat(b)
      if(a instanceof Vector3&&b instanceof Vector3)return plus(a,b)
      break
    case '-':if(a instanceof Vector3&&b instanceof Vector3)return minus(a,b);break
    case '*':
      if((a instanceof Transform3D||a instanceof Transform2D)&&Array.isArray(b))return b.map(p=>a instanceof Transform3D?a.transform(p):a.times(p))
      if((b instanceof Transform3D||b instanceof Transform2D)&&Array.isArray(a))return binary('*',b.inverse(),a)
      if(a instanceof Transform3D)return b instanceof Transform3D?a.compose(b):a.transform(b)
      if(b instanceof Transform3D)return b.inverse().transform(a)
      if(a instanceof Basis)return b instanceof Basis?a.compose(b):a.transform(b)
      if(b instanceof Basis)return b.inverseTransform(a)
      if(a instanceof Transform2D)return a.times(b)
      if(b instanceof Transform2D)return b.inverse().times(a)
      if(a instanceof Vector3&&typeof b==='number')return times(a,b)
      if(b instanceof Vector3&&typeof a==='number')return times(b,a)
      break
  }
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
