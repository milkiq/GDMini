import {Color,Vector2,Vector3} from './value.js'
import {GDObject,alive} from './object.js'
import {Resource} from './resource.js'

declare const GDMINI_SPATIAL:boolean
export const spatialChannels=typeof GDMINI_SPATIAL==='undefined'||GDMINI_SPATIAL
export type MotionValue=number|boolean|Vector2|Vector3|Color|string|Resource|null
function reference(v:unknown){return v===null||v instanceof Resource}
export function blendValue(a:MotionValue,b:MotionValue,k:number):MotionValue {
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*k
  if(a instanceof Vector2&&b instanceof Vector2)return a.plus(b.minus(a).times(k))
  if(spatialChannels&&a instanceof Vector3&&b instanceof Vector3)
    return new Vector3(a.x+(b.x-a.x)*k,a.y+(b.y-a.y)*k,a.z+(b.z-a.z)*k)
  if(a instanceof Color&&b instanceof Color){
    const mix=(x:number,y:number)=>x+(y-x)*k
    return new Color(mix(a.r,b.r),mix(a.g,b.g),mix(a.b,b.b),mix(a.a,b.a))
  }
  if((typeof a==='boolean'||typeof a==='string')&&typeof b===typeof a||reference(a)&&reference(b))
    return k<1?a:b
  throw TypeError('Incompatible animation key types')
}
function isValue(value:unknown):value is MotionValue{
  return (typeof value==='number'&&Number.isFinite(value))||typeof value==='boolean'||typeof value==='string'||
    value instanceof Vector2||(spatialChannels&&value instanceof Vector3)||value instanceof Color||reference(value)
}

type Parameterized=GDObject&{
  _getAnimationParameter(path:string):unknown
  _setAnimationParameter(path:string,value:MotionValue):void
}
function valid(name:string){
  return name&&!name.startsWith('__')&&name!=='prototype'&&!(name in Object.prototype)
}

/** Write a component through its typed setter. Resolve intermediate resources
 * each time so a texture/shape replacement never leaves a stale property owner. */
export class PropertyChannel {
  readonly #owners:string[]
  readonly #key:string
  readonly #part?:string
  readonly #parameter:boolean
  constructor(private readonly target:GDObject,path:string){
    const names=path.split(':')
    if(!target[alive]||!names.every(name=>name.split('/').every(valid)))
      throw Error('Invalid animation property '+path)
    const lastSeg=names[names.length-1]
    this.#parameter=(names.length===1&&path.startsWith('parameters/'))||lastSeg.startsWith('shader_parameter/')
    if(!this.#parameter&&path.includes('/'))throw Error('Invalid animation property '+path)
    if(!this.#parameter&&names.length>1&&lastSeg.length===1&&'xyzrgba'.includes(lastSeg)){
      const v=this.#traverse(names.slice(0,-2))
      const value=Reflect.get(v,names[names.length-2])
      if(value instanceof Vector2||value instanceof Color||(spatialChannels&&value instanceof Vector3))this.#part=names.pop()
    }
    this.#key=names.pop()!
    this.#owners=names
    const current=this.#raw(this.#traverse(names))
    const part=this.#part
    if(part!==undefined&&!((current instanceof Vector2&&'xy'.includes(part))||
                            (spatialChannels&&current instanceof Vector3&&'xyz'.includes(part))||
                            (current instanceof Color&&'rgba'.includes(part))))
      throw Error('Invalid animation component '+path)
  }
  #traverse(keys:string[]){
    let owner=this.target
    for(const key of keys){
      const next=Reflect.get(owner,key)
      if(!(next instanceof GDObject)||!next[alive])throw Error('Invalid property owner '+key)
      owner=next
    }
    return owner
  }
  #raw(owner:GDObject):MotionValue{
    const value=this.#parameter?(owner as Parameterized)._getAnimationParameter(this.#key):Reflect.get(owner,this.#key)
    if(!isValue(value))throw TypeError('Unsupported animation property '+this.#key)
    return value
  }
  read():MotionValue {
    const current=this.#raw(this.#traverse(this.#owners))
    return this.#part===undefined?current:Reflect.get(current as object,this.#part)
  }
  write(value:MotionValue){
    if(!this.target[alive])return
    const owner=this.#traverse(this.#owners),v=this.#raw(owner),part=this.#part
    if(!isValue(value))throw TypeError('Invalid animation value')
    if(part!==undefined){
      if(typeof value!=='number')throw TypeError('Numeric component required')
      if(v instanceof Vector2){
        const next=Math.fround(value)
        value=(part==='x'?next===v.x:next===v.y)?v:new Vector2(part==='x'?next:v.x,part==='y'?next:v.y)
      }else if(spatialChannels&&v instanceof Vector3){
        value=new Vector3(part==='x'?value:v.x,part==='y'?value:v.y,part==='z'?value:v.z)
      }else if(v instanceof Color){
        const next=Math.fround(value)
        const cur=part==='r'?v.r:part==='g'?v.g:part==='b'?v.b:v.a
        value=next===cur?v:new Color(part==='r'?next:v.r,part==='g'?next:v.g,part==='b'?next:v.b,part==='a'?next:v.a)
      }else throw TypeError('Unsupported animation component')
    }
    if(typeof value!==typeof v||(value instanceof Color)!==(v instanceof Color)||
       (spatialChannels&&(value instanceof Vector3)!==(v instanceof Vector3))||
       (value instanceof Vector2)!==(v instanceof Vector2))throw Error('Cannot animate '+this.#key)
    if(this.#parameter)(owner as Parameterized)._setAnimationParameter(this.#key,value)
    else if(!Reflect.set(owner,this.#key,value))throw Error('Cannot animate '+this.#key)
  }
}
