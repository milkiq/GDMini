// Extra Variant channels are linked only by projects that use them. Integer
// vectors round the blended real components, including ties away from zero.
import {Color,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Quaternion,Rect2,Rect2i,markPacked,packedType} from './value.js'
import {colorField,colorUpdate} from './color-math.js'
import {Transform2D} from './affine.js'
import {AABB,Basis,Plane,Transform3D,lerp,plus,qmul,qslerp} from './space-math.js'
import {basisUpdate,boxUpdate,planeUpdate,transformUpdate} from './space-ops.js'
import {GDObject,alive,isMethodSlot} from './object.js'
import type {TweenArray,TweenValue} from './tween-port.js'

declare const GDMINI_TWEEN_SPACE:boolean
const f=Math.fround
const round=(x:number)=>x<0?-Math.round(-x):Math.round(x)
const integer=(a:number,b:number,k:number)=>round(f(f(a)+f(f(f(b)-f(a))*k)))
const real=(a:number,b:number,k:number)=>f(a+f(f(b-a)*k))
const pair=(a:Vector2i,b:Vector2i,k:number)=>new Vector2i(integer(a.x,b.x,k),integer(a.y,b.y,k))

function arrayKind(tag:number){
  if(tag===30||tag===31||tag===32||tag===33||tag===35||tag===36||tag===37||tag===38)return tag
  throw TypeError('Unsupported tween array')
}
export function copyTweenArray(a:TweenArray){
  const kind=packedType(a)
  // An untagged host-side copy can borrow the other endpoint's tag.
  return kind===28?a.slice():markPacked(a.slice(),arrayKind(kind))
}
export function packedValue(a:TweenArray,b:TweenArray,k:number|undefined,
    mix:(a:TweenValue,b:TweenValue,k?:number,integral?:boolean)=>TweenValue):TweenArray{
  const left=packedType(a),right=packedType(b),kind=arrayKind(left===28?right:left)
  if(right!==28&&kind!==right)throw TypeError('Mismatched tween arrays')
  const empty=kind===35?new Vector2():kind===36?new Vector3():kind===37?new Color(0,0,0,1):kind===38?new Vector4():0
  const element=(items:TweenArray,i:number)=>{
    if(!items.length)return empty
    const v=items[Math.min(i,items.length-1)]
    if(kind<=33&&typeof v==='number'||kind===35&&v instanceof Vector2||kind===36&&v instanceof Vector3||
       kind===37&&v instanceof Color||kind===38&&v instanceof Vector4)return v
    throw TypeError('Invalid tween array element')
  }
  // Animation interpolates polygons of unequal length by repeating the
  // shorter polygon's last point. The final property write uses the target.
  const length=k!==undefined&&Math.abs(k)<1e-5?a.length:
    k!==undefined&&Math.abs(1-k)<1e-5?b.length:Math.max(a.length,b.length)
  const result:TweenArray=[]
  for(let i=0;i<length;i++){
    const x=element(a,i),y=element(b,i)
    if(kind===30&&typeof x==='number'&&typeof y==='number'){
      // Godot converts Int32 arrays through Float32 before rounding.
      result.push(round(f(mix(f(x),f(y),k) as number))|0)
    }else{
      const value=mix(x,y,k,kind===31) as TweenArray[number]
      result.push(kind===32&&typeof value==='number'?f(value):value)
    }
  }
  return markPacked(result,kind)
}

function text(a:string,b:string,k:number){
  // Strings interpolate their common Unicode scalar values. New or removed
  // characters snap into place as the rounded length changes.
  const left=Array.from(a),right=Array.from(b)
  const size=round(left.length+(right.length-left.length)*k)
  const min=Math.min(left.length,right.length),max=Math.max(left.length,right.length)
  const length=size<0?max:Math.max(min,Math.min(size,max))
  let result=''
  for(let i=0;i<length;i++){
    if(i>=min){result+=left[i]??right[i];continue}
    const x=left[i].codePointAt(0)!,y=right[i].codePointAt(0)!
    const code=round(f(x+(y-x)*k))
    result+=code<=0||code>0x10ffff||(code>=0xd800&&code<=0xdfff)?' ':String.fromCodePoint(code)
  }
  return result
}

// With no weight this is Animation::add_variant (relative targets and
// interpolate_value's delta). Rotations and transforms compose in order.
export function extendedValue(a:TweenValue,b:TweenValue,k?:number):TweenValue{
  if(typeof a==='string'&&typeof b==='string')return k===undefined?b:text(a,b,k)
  if(a instanceof Vector2i&&b instanceof Vector2i)return k===undefined?a.plus(b):pair(a,b,k)
  if(a instanceof Rect2&&b instanceof Rect2)return k===undefined?
    new Rect2(a.position.plus(b.position),a.size.plus(b.size)):
    new Rect2(a.position.plus(b.position.minus(a.position).times(k)),a.size.plus(b.size.minus(a.size).times(k)))
  if(a instanceof Rect2i&&b instanceof Rect2i)return k===undefined?
    new Rect2i(a.position.plus(b.position),a.size.plus(b.size)):new Rect2i(pair(a.position,b.position,k),pair(a.size,b.size,k))
  if(a instanceof Transform2D&&b instanceof Transform2D)return k===undefined?a.times(b):a.interpolate_with(b,k)
  if(a instanceof Vector3&&b instanceof Vector3)return k===undefined?plus(a,b):lerp(a,b,k)
  if(a instanceof Vector3i&&b instanceof Vector3i)return k===undefined?
    new Vector3i(a.x+b.x,a.y+b.y,a.z+b.z):new Vector3i(integer(a.x,b.x,k),integer(a.y,b.y,k),integer(a.z,b.z,k))
  if(a instanceof Vector4&&b instanceof Vector4)return k===undefined?
    new Vector4(a.x+b.x,a.y+b.y,a.z+b.z,a.w+b.w):
    new Vector4(real(a.x,b.x,k),real(a.y,b.y,k),real(a.z,b.z,k),real(a.w,b.w,k))
  if(a instanceof Vector4i&&b instanceof Vector4i)return k===undefined?
    new Vector4i(a.x+b.x,a.y+b.y,a.z+b.z,a.w+b.w):
    new Vector4i(integer(a.x,b.x,k),integer(a.y,b.y,k),integer(a.z,b.z,k),integer(a.w,b.w,k))
  if(typeof GDMINI_TWEEN_SPACE==='undefined'||GDMINI_TWEEN_SPACE){
    if(a instanceof Quaternion&&b instanceof Quaternion)return k===undefined?qmul(a,b):qslerp(a,b,k)
    if(a instanceof Basis&&b instanceof Basis)return k===undefined?a.compose(b):
      new Basis(lerp(a.x,b.x,k),lerp(a.y,b.y,k),lerp(a.z,b.z,k))
    if(a instanceof Transform3D&&b instanceof Transform3D)return k===undefined?a.compose(b):a.interpolate_with(b,k)
    if(a instanceof AABB&&b instanceof AABB)return k===undefined?
      new AABB(plus(a.position,b.position),plus(a.size,b.size)):
      new AABB(lerp(a.position,b.position,k),lerp(a.size,b.size,k))
    if(a instanceof Plane&&b instanceof Plane)return k===undefined?
      new Plane(plus(a.normal,b.normal),a.d+b.d):new Plane(lerp(a.normal,b.normal,k),a.d+(b.d-a.d)*k)
  }
  throw TypeError('Incompatible tween values')
}

function extraColor(key:string):key is Parameters<typeof colorField>[1]{
  return key==='h'||key==='s'||key==='v'||key==='r8'||key==='g8'||key==='b8'||key==='a8'
}
function component(v:TweenValue,key:string):TweenValue{
  if(v instanceof Color){
    if(extraColor(key))return colorField(v,key)
    if(key==='r'||key==='g'||key==='b'||key==='a')return v[key]
  }
  if(v instanceof Vector2||v instanceof Vector2i||v instanceof Vector3||v instanceof Vector3i||
      v instanceof Vector4||v instanceof Vector4i||v instanceof Quaternion){
    if(key==='x'||key==='y')return v[key]
    if(key==='z'&&'z' in v)return v.z
    if(key==='w'&&'w' in v)return v.w
  }
  if(v instanceof Rect2||v instanceof Rect2i){
    if(key==='position'||key==='size'||key==='end')return v[key]
  }
  if(v instanceof Transform2D&&(key==='x'||key==='y'||key==='origin'))return v[key]
  if(typeof GDMINI_TWEEN_SPACE==='undefined'||GDMINI_TWEEN_SPACE){
    if(v instanceof Basis&&(key==='x'||key==='y'||key==='z'))return v[key]
    if(v instanceof Transform3D&&(key==='origin'||key==='basis'))return v[key]
    if(v instanceof AABB&&(key==='position'||key==='size'||key==='end'))return v[key]
    if(v instanceof Plane&&(key==='normal'||key==='x'||key==='y'||key==='z'||key==='d'))return v[key]
  }
  throw TypeError('Invalid tween component '+key)
}

// Rebuild from the leaf outwards so parallel component tracks see one
// another's writes, and never mutate a previous value held by a script.
function replace(v:TweenValue,parts:string[],index:number,value:TweenValue):TweenValue{
  if(index===parts.length)return value
  const key=parts[index],next=replace(component(v,key),parts,index+1,value)
  if(typeof next==='number'){
    if(v instanceof Color){
      if(extraColor(key))return colorUpdate(v,key,next)
      return new Color(key==='r'?next:v.r,key==='g'?next:v.g,key==='b'?next:v.b,key==='a'?next:v.a)
    }
    if(v instanceof Vector2||v instanceof Vector2i||v instanceof Vector3||v instanceof Vector3i||
        v instanceof Vector4||v instanceof Vector4i||v instanceof Quaternion){
      const x=key==='x'?next:v.x,y=key==='y'?next:v.y
      if(v instanceof Vector2)return new Vector2(x,y)
      if(v instanceof Vector2i)return new Vector2i(x,y)
      const z=key==='z'?next:v.z
      if(v instanceof Vector3)return new Vector3(x,y,z)
      if(v instanceof Vector3i)return new Vector3i(x,y,z)
      const w=key==='w'?next:v.w
      if(v instanceof Vector4)return new Vector4(x,y,z,w)
      if(v instanceof Vector4i)return new Vector4i(x,y,z,w)
      return new Quaternion(x,y,z,w)
    }
  }
  if(v instanceof Rect2&&next instanceof Vector2)return new Rect2(key==='position'?next:v.position,
    key==='position'?v.size:key==='end'?next.minus(v.position):next)
  if(v instanceof Rect2i&&next instanceof Vector2i)return new Rect2i(key==='position'?next:v.position,
    key==='position'?v.size:key==='end'?next.minus(v.position):next)
  if(v instanceof Transform2D&&next instanceof Vector2)return key==='x'?v.withX(next):key==='y'?v.withY(next):v.withOrigin(next)
  if(typeof GDMINI_TWEEN_SPACE==='undefined'||GDMINI_TWEEN_SPACE){
    if(v instanceof Basis&&next instanceof Vector3)return basisUpdate(v,key,next)
    if(v instanceof Transform3D&&(next instanceof Basis||next instanceof Vector3))return transformUpdate(v,key,next)
    if(v instanceof AABB&&next instanceof Vector3)return boxUpdate(v,key,next)
    if(v instanceof Plane&&(typeof next==='number'||next instanceof Vector3))return planeUpdate(v,key,next)
  }
  throw TypeError('Invalid tween component value')
}

/** The compiler has already linked the Object fields against ClassDB or a
 * script declaration. Only GDObjects can own those fields. Value components
 * are resolved exclusively through the explicit cases above. */
export class TweenValueChannel {
  readonly #parts:string[]
  readonly #field:number
  readonly integral:boolean
  constructor(private readonly target:GDObject,path:string){
    this.#parts=path.split(':')
    if(!this.#parts.every(name=>name&&!name.startsWith('__')&&!name.startsWith('$')&&
        name!=='prototype'&&!(name in Object.prototype)&&!name.includes('/')))throw Error('Invalid tween property '+path)
    let value:unknown=target,index=0
    while(value instanceof GDObject&&index<this.#parts.length){
      const name=this.#parts[index++]
      if(!value[alive]||!(name in value)||isMethodSlot(value,name))throw Error('Invalid tween field '+name)
      value=Reflect.get(value,name)
    }
    this.#field=index-1
    this.integral=false
    while(index<this.#parts.length){
      const key=this.#parts[index++]
      this.integral=value instanceof Vector2i||value instanceof Vector3i||value instanceof Vector4i||
        (value instanceof Color&&key.endsWith('8'))
      value=component(value as TweenValue,key)
    }
  }
  #owner(){
    let owner=this.target
    for(let i=0;i<this.#field;i++){
      const next=Reflect.get(owner,this.#parts[i])
      if(!(next instanceof GDObject)||!next[alive])throw Error('Invalid tween property owner')
      owner=next
    }
    const key=this.#parts[this.#field]
    if(!(key in owner)||isMethodSlot(owner,key))throw Error('Invalid tween field '+key)
    return owner
  }
  read():TweenValue{
    let value=Reflect.get(this.#owner(),this.#parts[this.#field])
    for(let i=this.#field+1;i<this.#parts.length;i++)value=component(value,this.#parts[i])
    return value
  }
  write(value:TweenValue){
    if(!this.target[alive])return
    const owner=this.#owner(),key=this.#parts[this.#field]
    if(this.#field+1<this.#parts.length)value=replace(Reflect.get(owner,key),this.#parts,this.#field+1,value)
    if(!Reflect.set(owner,key,value))throw Error('Cannot tween '+key)
  }
}
