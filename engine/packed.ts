import {Vector2,Vector3,Vector4,Color,markPacked,packedType,safeInteger} from './value.js'
import {bytesToFloats,floatsToBytes,utf8Bytes} from './bytes.js'

type Tag=Parameters<typeof markPacked>[1]
type Items=unknown[]
function tag(a:Items){
  const type=packedType(a)
  if(type<29||type>38)throw TypeError('Expected a packed array')
  return type as Tag
}
function element(type:Tag,v:unknown):unknown{
  if(type<=33&&typeof v==='number'){
    if(type===29)return safeInteger(v)&255
    if(type===30)return safeInteger(v)|0
    if(type===31)return safeInteger(v)
    return type===32?Math.fround(v):v
  }
  if(type===34&&typeof v==='string'||type===35&&v instanceof Vector2||type===36&&v instanceof Vector3||
      type===37&&v instanceof Color||type===38&&v instanceof Vector4)return v
  throw TypeError('Invalid packed array element')
}
function create(input:unknown,type:Tag){
  if(!Array.isArray(input))throw TypeError('Expected an Array')
  return markPacked(input.map(v=>element(type,v)),type)
}
export function packedLongs(v:unknown){return create(v,31) as number[]}
export function packedDoubles(v:unknown){return create(v,33) as number[]}
export function packedVectors3(v:unknown){return create(v,36) as Vector3[]}
export function packedVectors4(v:unknown){return create(v,38) as Vector4[]}
function initial(type:Tag){
  switch(type){
    case 34:return ''
    case 35:return new Vector2()
    case 36:return new Vector3()
    case 37:return new Color()
    case 38:return new Vector4()
    default:return 0
  }
}
function index(a:Items,i:number){
  if(i<0)i+=a.length
  if(!Number.isInteger(i)||i<0||i>=a.length)throw RangeError('Invalid packed array index')
  return i
}
export function packedGet(a:Items,i:number){return a[index(a,i)]}
export function packedSet(a:Items,i:number,v:unknown){a[index(a,i)]=element(tag(a),v)}
export function packedPush(a:Items,v:unknown){a.push(element(tag(a),v));return true}
export function packedExtend(a:Items,b:Items){
  const t=tag(a)
  for(let i=0,n=b.length;i<n;i++)a.push(element(t,b[i]))
}
export function packedInsert(a:Items,i:number,v:unknown){
  if(!Number.isInteger(i)||i<0||i>a.length)return 31
  a.splice(i,0,element(tag(a),v));return 0
}
export function packedResize(a:Items,n:number){
  if(!Number.isSafeInteger(n)||n<0||n>0x7fffffff)return 31
  const old=a.length
  a.length=n
  if(n>old)a.fill(initial(tag(a)),old)
  return 0
}
export function packedFill(a:Items,v:unknown){a.fill(element(tag(a),v))}
export function packedSlice(a:Items,from:number,to=2147483647){return markPacked(a.slice(from,to),tag(a))}
function components(v:unknown){
  if(v instanceof Vector2)return [v.x,v.y]
  if(v instanceof Vector3)return [v.x,v.y,v.z]
  if(v instanceof Vector4)return [v.x,v.y,v.z,v.w]
  if(v instanceof Color)return [v.r,v.g,v.b,v.a]
  throw TypeError('Expected a packed vector or color')
}
function compare(a:unknown,b:unknown){
  if(a===b)return 0
  if(typeof a==='number'&&typeof b==='number')return a<b?-1:1
  if(typeof a==='string'&&typeof b==='string'){
    for(let i=0;i<Math.min(a.length,b.length);i++)if(a.codePointAt(i)!==b.codePointAt(i))
      return a.codePointAt(i)!-b.codePointAt(i)!
    return a.length-b.length
  }
  const x=components(a),y=components(b)
  for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]<y[i]?-1:1
  return 0
}
export function packedSort(a:Items){a.sort(compare)}
export function packedBsearch(a:Items,v:unknown,before=true){
  v=element(tag(a),v)
  let left=0,right=a.length
  while(left<right){
    const i=(left+right)>>>1,d=compare(a[i],v)
    if(d<0||d===0&&!before)left=i+1
    else right=i
  }
  return left
}
export function packedFind(a:Items,v:unknown,start=0){
  v=element(tag(a),v)
  if(start<0)start+=a.length
  for(let i=Math.max(0,start);i<a.length;i++)if(!compare(a[i],v))return i
  return -1
}
export function packedLast(a:Items,v:unknown,start=-1){
  v=element(tag(a),v)
  if(start<0)start+=a.length
  for(let i=Math.min(a.length-1,start);i>=0;i--)if(!compare(a[i],v))return i
  return -1
}
export function packedHas(a:Items,v:unknown){return packedFind(a,v)!==-1}
export function packedCount(a:Items,v:unknown){
  v=element(tag(a),v)
  let count=0
  for(const item of a)if(!compare(item,v))count++
  return count
}
export function packedErase(a:Items,v:unknown){
  const i=packedFind(a,v)
  if(i>=0)a.splice(i,1)
}
export function packedToBytes(a:Items){
  if(tag(a)===34)return utf8Bytes(a.length?a.join('\0')+'\0':'')
  return floatsToBytes(a.flatMap(components))
}
function vectors(a:number[],n:number,type:Tag){
  const items:unknown[]=[],values=bytesToFloats(a)
  if(values.length%n===0)for(let i=0;i<values.length;i+=n){
    const x=values[i],y=values[i+1],z=values[i+2],w=values[i+3]
    items.push(type===35?new Vector2(x,y):type===36?new Vector3(x,y,z):type===37?new Color(x,y,z,w):new Vector4(x,y,z,w))
  }
  return markPacked(items,type)
}
export function bytesToVectors2(a:number[]){return vectors(a,2,35)}
export function bytesToVectors3(a:number[]){return vectors(a,3,36)}
export function bytesToColors(a:number[]){return vectors(a,4,37)}
export function bytesToVectors4(a:number[]){return vectors(a,4,38)}
