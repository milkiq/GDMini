import {Vector2,Vector3,Vector4,Quaternion,Color,packedType,markPacked} from '../value.js'
import {spaceDefault,spaceKey} from '../space-data.js'
import {axes,binary,parts,same,truth,dictionaryEqual} from './values.js'
import {RandomStream} from '../random.js'
import {collectionTag,tagCollection,copyDeclaration,typeNames} from '../collection-tags.js'
import * as bytes from '../bytes.js'
import {copyDictionary,type Mapper} from '../deep-copy.js'
import {byteCompress,byteDecompress,byteDecompressDynamic} from '../compression.js'
declare const GDMINI_COMPRESSION:boolean
import * as packed from '../packed.js'
import {byteDecodeVar,byteDecodeVarSize,byteHasVar,byteEncodeVar} from '../variant-binary.js'
declare const GDMINI_VARIANT_BINARY:boolean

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
    const token=fields?fields+':'+parts(k).join(',')+':'+k.constructor.name:
      Array.isArray(k)?arrayType(k)+':'+JSON.stringify(k):spaceKey(k)
    if(token===undefined)return k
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
  set(k:any,v:any){this.entries.set(this.key(k,true),v);return true}
  assign(other:Dictionary){
    if(this===other)return
    this.clear()
    for(const [key,value] of other.entries)this.set(key,value)
  }
  merge(other:Dictionary,overwrite=false){
    for(const [key,value] of other.entries)if(overwrite||!this.has(key))this.set(key,value)
  }
  merged(other:Dictionary,overwrite=false){const out=this.duplicate();out.merge(other,overwrite);return out}
  find_key(value:any){for(const [key,v] of this.entries)if(same(v,value))return key;return null}
  has_all(keys:any[]){return keys.every(k=>this.has(k))}
  sort(){
    const items=[...this.entries.entries()].sort(([x],[y])=>binary('<',x,y)?-1:binary('>',x,y)?1:0)
    this.clear()
    for(const [key,value] of items)this.set(key,value)
  }
  [dictionaryEqual](other:Dictionary,depth:number):boolean{return this.recursive_equal(other,depth)}
  recursive_equal(other:Dictionary,depth:number):boolean{
    if(this===other)return true
    if(!(other instanceof Dictionary)||this.size()!==other.size()||depth>100)return false
    for(const [key,v] of this.entries){
      if(!other.has(key))return false
      const item=other.get(key)
      if(!same(v,item,depth+1))return false
    }
    return true
  }
  keys(){
    const key=typeNames(collectionTag(this))[0]
    return array(key&&key!=='Variant'?'Array['+key+']':'Array',[...this.entries.keys()])
  }
  values(){
    const value=typeNames(collectionTag(this))[1]
    return array(value&&value!=='Variant'?'Array['+value+']':'Array',[...this.entries.values()])
  }
  size(){return this.entries.size}
  is_empty(){return !this.size()}
  erase(k:any){
    const key=this.key(k)
    if(this.keysByValue&&typeof key==='object')for(const [s,v] of this.keysByValue)if(v===key)this.keysByValue.delete(s)
    return this.entries.delete(key)
  }
  clear(){this.entries.clear();this.keysByValue?.clear()}
  [copyDictionary](map:Mapper){
    const out=copyDeclaration(this,new Dictionary())
    for(const [key,value] of this.entries)out.set(map(key),map(value))
    return out
  }
  duplicate(deep=false){
    const out=copyDeclaration(this,new Dictionary())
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
const packedNames=['PackedByteArray','PackedInt32Array','PackedInt64Array','PackedFloat32Array','PackedFloat64Array',
  'PackedStringArray','PackedVector2Array','PackedVector3Array','PackedColorArray','PackedVector4Array']
export function arrayType(a:any[]){return collectionTag(a)??packedNames[packedType(a)-29]??'Array'}
function emptyValue(type:string):any{
  switch(type){
    case 'Array[int]':case 'Array[float]':return 0
    case 'Array[bool]':return false
    case 'Array[String]':case 'Array[StringName]':case 'PackedStringArray':return ''
    case 'Array[Vector2]':case 'PackedVector2Array':return new Vector2()
    case 'Array[Vector3]':case 'PackedVector3Array':return new Vector3()
    case 'Array[Vector4]':case 'PackedVector4Array':return new Vector4()
    case 'Array[Color]':case 'PackedColorArray':return new Color()
    case 'Array[Quaternion]':return new Quaternion()
    case 'Array[Plane]':case 'Array[AABB]':case 'Array[Basis]':case 'Array[Transform3D]':case 'Array[Projection]':
      return spaceDefault(type.slice(6,-1))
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
    tagCollection(items,type)
    const index=packedNames.indexOf(type)
    if(index!==-1)markPacked(items,(29+index) as Parameters<typeof markPacked>[1])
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
  if(type==='PackedByteArray'){
    if(typeof GDMINI_COMPRESSION==='undefined'||GDMINI_COMPRESSION)switch(name){
      case 'compress':return byteCompress(a,x)
      case 'decompress':return byteDecompress(a,x,y)
      case 'decompress_dynamic':return byteDecompressDynamic(a,x,y)
    }
    if(typeof GDMINI_VARIANT_BINARY==='undefined'||GDMINI_VARIANT_BINARY)switch(name){
      case 'encode_var':return byteEncodeVar(a,x,y,z,w)
      case 'decode_var':return byteDecodeVar(a,x,y,map=>new Dictionary([...map].flat()))
      case 'decode_var_size':return byteDecodeVarSize(a,x,y)
      case 'has_encoded_var':return byteHasVar(a,x,y)
    }
    if(name.startsWith('encode_')||name.startsWith('decode_')){
      const format=name.slice(7) as bytes.BinaryFormat
      if(Object.prototype.hasOwnProperty.call(bytes.byteWidths,format)){
        if(name.startsWith('decode_'))return bytes.readBinary(a,x,format)
        bytes.writeBinary(a,x,y,format);return null
      }
    }
    switch(name){
      case 'get_string_from_utf8':return bytes.utf8String(a)
      case 'get_string_from_utf16':return bytes.utf16String(a)
      case 'get_string_from_utf32':return bytes.utf32String(a)
      case 'get_string_from_ascii':return bytes.asciiString(a)
      case 'hex_encode':return bytes.hexEncode(a)
      case 'bswap16':bytes.byteSwap16(a,x,y);return null
      case 'bswap32':bytes.byteSwap32(a,x,y);return null
      case 'bswap64':bytes.byteSwap64(a,x,y);return null
      case 'to_vector2_array':return packed.bytesToVectors2(a)
      case 'to_vector3_array':return packed.bytesToVectors3(a)
      case 'to_vector4_array':return packed.bytesToVectors4(a)
      case 'to_color_array':return packed.bytesToColors(a)
      case 'to_int32_array':return bytes.bytesToInts(a)
      case 'to_int64_array':return bytes.bytesToLongs(a)
      case 'to_float32_array':return bytes.bytesToFloats(a)
      case 'to_float64_array':return bytes.bytesToDoubles(a)
      case 'insert':return bytes.byteInsert(a,x,y)
      case 'erase':return bytes.byteErase(a,x)
      case 'bsearch':return bytes.byteBsearch(a,x,y)
    }
  }
  if(name==='to_byte_array')switch(type){
    case 'PackedInt32Array':return bytes.intsToBytes(a)
    case 'PackedInt64Array':return bytes.longsToBytes(a)
    case 'PackedFloat32Array':return bytes.floatsToBytes(a)
    case 'PackedFloat64Array':return bytes.doublesToBytes(a)
    default:if(type.startsWith('Packed'))return packed.packedToBytes(a)
  }
  if(type.startsWith('Packed'))switch(name){
    case 'sort':return packed.packedSort(a)
    case 'bsearch':return packed.packedBsearch(a,x,y)
    case 'find':return packed.packedFind(a,x,y)
    case 'rfind':return packed.packedLast(a,x,y)
    case 'has':return packed.packedHas(a,x)
    case 'count':return packed.packedCount(a,x)
    case 'erase':return packed.packedErase(a,x)
    case 'insert':return packed.packedInsert(a,x,y)
    case 'resize':return packed.packedResize(a,x)
  }
  const sameAs=(v:any)=>same(v,x)
  switch(name){
    case 'size':return a.length
    case 'is_empty':return a.length===0
    case 'has':return a.some(sameAs)
    case 'find':return a.findIndex((v,i)=>i>=(y??0)&&sameAs(v))
    case 'find_custom':return a.findIndex((v,i)=>i>=(y??0)&&truth(x(v)))
    case 'rfind':
      for(let i=y==null||y< -a.length||y>=a.length?a.length-1:y<0?a.length+y:y;i>=0;i--)if(sameAs(a[i]))return i
      return -1
    case 'count':return a.filter(sameAs).length
    case 'get':return a[indexOf(a,x)]
    case 'set':a[indexOf(a,x)]=asElement(type,y);break
    case 'append':case 'push_back':a.push(asElement(type,x));return type.startsWith('Packed')?true:null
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
    case 'to_ascii_buffer':return bytes.asciiBytes(s)
    case 'to_utf8_buffer':return bytes.utf8Bytes(s)
    case 'to_utf16_buffer':return bytes.utf16Bytes(s)
    case 'to_utf32_buffer':return bytes.utf32Bytes(s)
    case 'hex_decode':return bytes.hexDecode(s)
    case 'uri_encode':return bytes.uriEncode(s)
    case 'uri_decode':return bytes.uriDecode(s)
    case 'uri_file_decode':return bytes.uriFileDecode(s)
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
