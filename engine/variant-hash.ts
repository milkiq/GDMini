// Godot's Variant hash is a process-local lookup value. Keep 64-bit
// integer operations split into two words on hosts without BigInt.
import {stringHash} from './string-search.js'
import {pathNames,pathSubnames} from './node-path.js'
import {packedType,Vector2,Vector3,Vector4,Color} from './value.js'
import {collectionTag,typeNames} from './collection-tags.js'
import {vectorInfo} from './variant-text.js'
import {dataMap} from './text-values.js'

const base=0x100000000
const seed=0x7f07c65
function integerHash(low:number,high:number){
  let n=(low>>>0)*262143-1
  let hi=(Math.imul(high,262143)+Math.floor(n/base))>>>0
  let lo=n>>>0
  lo=(lo^(lo>>>31)^(hi<<1))>>>0
  hi=(hi^(hi>>>31))>>>0
  n=lo*21
  hi=(Math.imul(hi,21)+Math.floor(n/base))>>>0
  lo=n>>>0
  lo=(lo^(lo>>>11)^(hi<<21))>>>0
  hi=(hi^(hi>>>11))>>>0
  n=lo*65
  hi=(Math.imul(hi,65)+Math.floor(n/base))>>>0
  lo=n>>>0
  return (lo^(lo>>>22)^(hi<<10))>>>0
}
export function nodePathHash(path:string){
  if(!path)return 0
  const h=integerHash(stringHash(pathSubnames(path)),stringHash(pathNames(path)))
  return path.startsWith('/')?h:(~h)>>>0
}
function key(n:number){
  n=Math.imul(n,0xcc9e2d51)
  return Math.imul((n<<15)|(n>>>17),0x1b873593)
}
function word(n:number,h=seed){
  h^=key(n)
  return (Math.imul((h<<13)|(h>>>19),5)+0xe6546b64)>>>0
}
function finish(h:number){
  h=Math.imul(h^(h>>>16),0x85ebca6b)
  h=Math.imul(h^(h>>>13),0xc2b2ae35)
  return (h^(h>>>16))>>>0
}
let temp:DataView|undefined
function real(n:number,h:number,double=false){
  const view=temp??=new DataView(new ArrayBuffer(8))
  if(double){
    view.setFloat64(0,n===0?0:n,true)
    return word(view.getUint32(4,true),word(view.getUint32(0,true),h))
  }
  view.setFloat32(0,n===0?0:n,true)
  return word(view.getUint32(0,true),h)
}
function packed(array:unknown[],type:number){
  let h=seed
  if(type<=31){
    if(!array.length)return word(0,word(0))
    const values=array as number[]
    if(type===29){
      let i=0
      for(;i+3<values.length;i+=4)h=word(values[i]|(values[i+1]<<8)|(values[i+2]<<16)|(values[i+3]<<24),h)
      let tail=0
      for(let j=0;i+j<values.length;j++)tail|=values[i+j]<<(8*j)
      if(i<values.length)h^=key(tail)
    }else for(const n of values){
      h=word(n,h)
      if(type===31)h=word(Math.floor(n/base),h)
    }
    return finish(h^(array.length*(type===29?1:type===30?4:8)))
  }
  if(!array.length)return type===32||type===33?real(0,h,type===33):h
  for(const item of array){
    if(typeof item==='number')h=real(item,h,type===33)
    else if(typeof item==='string')h=word(stringHash(item),h)
    else if(item instanceof Vector2||item instanceof Vector3||item instanceof Vector4||item instanceof Color){
      for(const n of vectorInfo(item)![1])h=real(n,h)
    }else throw TypeError('Invalid packed hash input')
  }
  return finish(h)
}
let id=0
const identities=/* @__PURE__ */ new WeakMap<object,number>()
function identity(value:object){
  let next=identities.get(value)
  if(next===undefined)identities.set(value,next=++id)
  return integerHash(next,0)
}
function recursive(value:unknown,hint:string,depth:number,stack:Set<object>):number{
  if(value==null)return 0
  if(typeof value==='boolean')return value?1:0
  if(typeof value==='number')return hint==='float'||!Number.isSafeInteger(value)?
    real(value,seed,true):integerHash(value,Math.floor(value/base))
  if(typeof value==='string')return hint==='NodePath'?nodePathHash(value):stringHash(value)
  if(typeof value==='function')return identity(value)
  if(typeof value!=='object')throw TypeError('Unsupported Variant hash')
  const vector=vectorInfo(value)
  if(vector){
    let h=seed
    const integer=vector[0].endsWith('i')
    for(const n of vector[1])h=integer?word(n,h):real(n,h)
    return finish(h)
  }
  const list=Array.isArray(value),dict=list?undefined:dataMap(value)
  if(!list&&!dict)return identity(value)
  if(list){
    const type=packedType(value)
    if(type>=29)return packed(value,type)
  }
  if(depth>=100||stack.has(value))throw RangeError('Cyclic or deeply nested Variant hash')
  stack.add(value)
  const types=typeNames(collectionTag(value)??hint)
  let h=word(list?28:27)
  if(list)for(const item of value)h=word(recursive(item,types[0],depth+1,stack),h)
  else for(const [k,v] of dict!){
    h=word(recursive(k,types[0],depth+1,stack),h)
    h=word(recursive(v,types[1],depth+1,stack),h)
  }
  stack.delete(value)
  return finish(h)
}
export function hash(value:unknown,hint=''){return recursive(value,hint,0,new Set())}
