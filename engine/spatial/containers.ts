import {Vector2,Vector3,Vector4,Color} from '../value.js'
import {axes,parts,same,truth} from './values.js'
import {RandomStream} from '../random.js'

// Variant dictionary keys compare vectors and packed data by value. Retain the
// original key for enumeration while keeping string keys separate from hashes.
export class Dictionary {
  readonly entries=new Map<any,any>()
  private keysByValue?:Map<string,any>
  constructor(items:any[]=[]){
    for(let i=0;i<items.length;i+=2)this.set(items[i],items[i+1])
  }
  private key(k:any,store=false){
    const fields=axes(k)
    if(!fields&&!Array.isArray(k))return k
    const token=fields?fields+':'+parts(k).join(',')+':'+k.constructor.name:
      arrayType(k)+':'+JSON.stringify(k)
    const old=this.keysByValue?.get(token)
    if(old!==undefined)return old
    if(store)(this.keysByValue??=new Map()).set(token,k)
    return k
  }
  has(k:any){return this.entries.has(this.key(k))}
  get(k:any,fallback:any=null){
    const key=this.key(k)
    return this.entries.has(key)?this.entries.get(key):fallback
  }
  get_or_add(k:any,fallback:any=null){
    if(!this.has(k))this.set(k,fallback)
    return this.get(k)
  }
  set(k:any,v:any){this.entries.set(this.key(k,true),v)}
  keys(){return [...this.entries.keys()]}
  values(){return [...this.entries.values()]}
  size(){return this.entries.size}
  is_empty(){return !this.size()}
  erase(k:any){
    const key=this.key(k)
    if(this.keysByValue&&typeof key==='object')for(const [s,v] of this.keysByValue)if(v===key)this.keysByValue.delete(s)
    return this.entries.delete(key)
  }
  clear(){this.entries.clear();this.keysByValue?.clear()}
  duplicate(deep=false){
    const out=new Dictionary()
    for(const [k,v] of this.entries)out.set(k,deep?copyContainer(v):v)
    return out
  }
  [Symbol.iterator](){return this.entries.keys()}
  toJSON(){
    const out:Record<string,any>=Object.create(null)
    for(const [key,value] of this.entries)out[key]=value
    return out
  }
}
export function copyContainer(v:any):any{
  return v instanceof Dictionary?v.duplicate(true):Array.isArray(v)?array(arrayType(v),v.map(copyContainer)):v
}
export function fromJSON(v:any):any{
  if(Array.isArray(v))return v.map(fromJSON)
  if(v&&typeof v==='object'){
    const out=new Dictionary()
    for(const [key,value] of Object.entries(v))out.set(key,fromJSON(value))
    return out
  }
  return v
}
const tags=new WeakMap<any[],string>()
export function arrayType(a:any[]){return tags.get(a)??'Array'}
function emptyValue(type:string):any{
  switch(type){
    case 'Array[int]':case 'Array[float]':return 0
    case 'Array[bool]':return false
    case 'Array[String]':case 'Array[StringName]':case 'PackedStringArray':return ''
    case 'Array[Vector2]':case 'PackedVector2Array':return new Vector2()
    case 'Array[Vector3]':case 'PackedVector3Array':return new Vector3()
    case 'Array[Vector4]':case 'PackedVector4Array':return new Vector4()
    case 'Array[Color]':case 'PackedColorArray':return new Color()
    case 'Array[Array]':return []
    case 'Array[Dictionary]':return new Dictionary()
    default:return type.startsWith('Packed')?0:null
  }
}
export function asElement(type:string,x:any){
  if(type==='PackedByteArray')return x&255
  if(type==='PackedFloat32Array')return Math.fround(x)
  if(type==='PackedInt32Array')return x|0
  return x
}
export function array(type:string,items:any[]){
  if(type!=='Array'){
    tags.set(items,type)
    if(type.startsWith('Packed'))for(let i=0;i<items.length;i++)items[i]=asElement(type,items[i])
  }
  return items
}
export function indexOf(a:ArrayLike<any>,i:number){
  const pos=i<0?a.length+i:i
  if(!Number.isInteger(i)||pos<0||pos>=a.length)throw RangeError('Index '+i+' outside length '+a.length)
  return pos
}
export function arrayCall(a:any[],name:string,args:any[],random:RandomStream):any{
  const [x,y,z,w]=args,type=arrayType(a)
  const sameAs=(v:any)=>same(v,x)
  switch(name){
    case 'size':return a.length
    case 'is_empty':return a.length===0
    case 'has':return a.some(sameAs)
    case 'find':return a.findIndex((v,i)=>i>=(y??0)&&sameAs(v))
    case 'find_custom':return a.findIndex((v,i)=>i>=(y??0)&&truth(x(v)))
    case 'rfind':
      for(let i=y==null||y<0?a.length+(y??-1):y;i>=0;i--)if(sameAs(a[i]))return i
      return -1
    case 'count':return a.filter(sameAs).length
    case 'append':case 'push_back':a.push(asElement(type,x));break
    case 'append_array':for(const v of x===a?a.slice():x)a.push(asElement(type,v));break
    case 'assign':if(x!==a){a.length=0;for(const v of x)a.push(asElement(type,v))}break
    case 'clear':a.length=0;break
    case 'duplicate':return x?copyContainer(a):array(type,a.slice())
    case 'back':return a[a.length-1]??null
    case 'front':return a[0]??null
    case 'pop_back':return a.pop()??null
    case 'pop_front':return a.shift()??null
    case 'push_front':a.unshift(asElement(type,x));break
    case 'pop_at':return a.splice(x,1)[0]??null
    case 'insert':a.splice(x,0,asElement(type,y));return 0
    case 'remove_at':a.splice(indexOf(a,x),1);break
    case 'erase':{const i=a.findIndex(sameAs);if(i>=0)a.splice(i,1);break}
    case 'reverse':a.reverse();break
    case 'resize':{
      const old=a.length
      a.length=x
      if(x>old){
        const v=emptyValue(type)
        if(v instanceof Dictionary||Array.isArray(v))for(let k=old;k<x;k++)a[k]=emptyValue(type)
        else a.fill(v,old)
      }
      return 0
    }
    case 'fill':a.fill(asElement(type,x));break
    case 'slice':{
      const stride=z??1
      if(!stride)throw RangeError('Zero slice step')
      const out:any[]=[]
      if(stride>0){const source=a.slice(x,y);for(let i=0;i<source.length;i+=stride)out.push(source[i])}
      else for(let i=x<0?a.length+x:x;i>(y<0?a.length+y:y);i+=stride)out.push(a[i])
      return array(type,w?out.map(copyContainer):out)
    }
    case 'sort':a.sort((l,r)=>l<r?-1:l>r?1:0);break
    case 'sort_custom':a.sort((l,r)=>truth(x(l,r))?-1:truth(x(r,l))?1:0);break
    case 'shuffle':for(let i=a.length-1;i>0;i--){const j=random.randi()%(i+1);[a[i],a[j]]=[a[j],a[i]]}break
    case 'pick_random':return a.length?a[random.randi()%a.length]:null
    case 'filter':return array(type,a.filter(v=>truth(x(v))))
    case 'map':return a.map(v=>x(v))
    case 'reduce':return args.length>1?a.reduce((l,r)=>x(l,r),y):a.length?a.reduce((l,r)=>x(l,r)):null
    case 'all':return a.every(v=>truth(x(v)))
    case 'any':return a.some(v=>truth(x(v)))
    default:throw TypeError('Unsupported array method '+name)
  }
  return null
}
export function stringCall(s:string,name:string,args:any[]):any{
  const [a,b,c]=args
  switch(name){
    case 'is_empty':return !s
    case 'length':return Array.from(s).length
    case 'begins_with':return s.startsWith(a)
    case 'ends_with':return s.endsWith(a)
    case 'contains':return s.includes(a)
    case 'count':return a?s.slice(b??0,c||undefined).split(a).length-1:0
    case 'get_basename':return s.replace(/\.[^./\\]*$/,'')
    case 'get_extension':return /\.([^./\\]*)$/.exec(s)?.[1]??''
    case 'is_valid_int':return /^[+-]?\d+$/.test(s)
    case 'left':return s.slice(0,a)
    case 'right':return a?s.slice(-a):''
    case 'replace':return s.split(a).join(b)
    case 'split':{
      const out=s.split(a??'')
      if(c>0&&out.length>c)out.push(out.splice(c).join(a))
      return array('PackedStringArray',b===false?out.filter(Boolean):out)
    }
    case 'strip_edges':return a===false?(b===false?s:s.replace(/\s+$/,'')):b===false?s.replace(/^\s+/,''):s.trim()
    case 'substr':return Array.from(s).slice(a,b==null||b<0?undefined:a+b).join('')
    case 'to_lower':return s.toLowerCase()
    case 'to_upper':return s.toUpperCase()
    case 'unicode_at':return Array.from(s)[a]?.codePointAt(0)??0
    case 'to_int':return parseInt(s,10)||0
    case 'to_float':return parseFloat(s)||0
    default:throw TypeError('Unsupported string method '+name)
  }
}
