import {Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Rect2,Rect2i,Color,Quaternion,
        markPacked,packedType,safeInteger} from './value.js'
import {base64Decode} from './bytes.js'
import {Transform2D} from './affine.js'
import {spaceData,spaceInfo} from './space-data.js'
declare const GDMINI_SPACE_VALUES:boolean
import {collectionTag,tagCollection,typeNames,variantNames} from './collection-tags.js'

// ConfigFile and str_to_var accept data only. Never resolve a type through the
// script registry or construct a scene, Resource, Object or Callable from input.
type Wrap=(entries:Map<unknown,unknown>)=>unknown
const packed=['PackedByteArray','PackedInt32Array','PackedInt64Array','PackedFloat32Array','PackedFloat64Array',
              'PackedStringArray','PackedVector2Array','PackedVector3Array','PackedColorArray','PackedVector4Array']
function invalid():never{throw SyntaxError('Invalid or unsupported Variant data')}
function numeric(n:unknown){return typeof n==='number'?n:invalid()}
function component(n:number){
  if(!Number.isFinite(n))return n!==n?'nan':n<0?'-inf':'inf'
  if(Math.fround(n)===n){
    for(let i=1;i<=9;i++){
      const value=Number(n.toPrecision(i))
      if(Math.fround(value)===n)return String(value)
    }
  }
  return String(n)
}
export function vectorInfo(value:unknown):[string,number[]]|undefined{
  if(value instanceof Transform2D)return ['Transform2D',[...value.affine]]
  if(value instanceof Vector2)return ['Vector2',[value.x,value.y]]
  if(value instanceof Vector2i)return ['Vector2i',[value.x,value.y]]
  if(value instanceof Vector3)return ['Vector3',[value.x,value.y,value.z]]
  if(value instanceof Vector3i)return ['Vector3i',[value.x,value.y,value.z]]
  if(value instanceof Vector4)return ['Vector4',[value.x,value.y,value.z,value.w]]
  if(value instanceof Vector4i)return ['Vector4i',[value.x,value.y,value.z,value.w]]
  if(value instanceof Color)return ['Color',[value.r,value.g,value.b,value.a]]
  if(value instanceof Quaternion)return ['Quaternion',[value.x,value.y,value.z,value.w]]
  if(value instanceof Rect2||value instanceof Rect2i)
    return [value instanceof Rect2?'Rect2':'Rect2i',[value.position.x,value.position.y,value.size.x,value.size.y]]
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES)return spaceInfo(value)
}

// Typed container declarations on untrusted input must agree with the
// decoded values. No script name or object-class lookup is performed.
export function checkDataElements(value:unknown,types:string[]){
  function check(v:unknown,type:string){
    if(type==='Variant')return
    if(type==='int'&&Number.isSafeInteger(v))return
    if(type==='float'&&typeof v==='number')return
    if(type==='bool'&&typeof v==='boolean')return
    if((type==='String'||type==='StringName'||type==='NodePath')&&typeof v==='string')return
    if(type==='Dictionary'&&(v instanceof Map||v&&typeof v==='object'&&'entries' in v&&v.entries instanceof Map))return
    if(Array.isArray(v)&&variantNames[packedType(v)]===type)return
    if(vectorInfo(v)?.[0]===type)return
    invalid()
  }
  if(Array.isArray(value)){
    if(types.length!==1||packedType(value)!==28)invalid()
    for(const v of value)check(v,types[0])
  }else{
    const items=value instanceof Map?value:value&&typeof value==='object'&&'entries' in value?value.entries:null
    if(types.length!==2||!(items instanceof Map))invalid()
    for(const [k,v] of items){check(k,types[0]);check(v,types[1])}
  }
}
export function var_to_str(input:unknown,kind=''){
  const visiting=new Set<object>()
  function write(value:unknown,depth:number,hint=''):string{
    if(depth>64)invalid()
    if(value==null)return 'null'
    if(typeof value==='string'){
      const quoted=JSON.stringify(value)
      return hint==='StringName'?'&'+quoted:hint==='NodePath'?'NodePath('+quoted+')':quoted
    }
    if(typeof value==='boolean')return String(value)
    if(typeof value==='number'){
      if(hint==='float'&&Number.isInteger(value)&&Math.abs(value)<1e21)return value+'.0'
      return Number.isFinite(value)?String(value):component(value)
    }
    if(typeof value!=='object'||visiting.has(value))invalid()
    const vec=vectorInfo(value)
    if(vec)return vec[0]+'('+vec[1].map(vec[0].endsWith('i')?String:component).join(', ')+')'
    visiting.add(value)
    const item=(v:unknown)=>write(v,depth+1)
    const types=typeNames(collectionTag(value)??hint)
    let text:string
    if(Array.isArray(value)){
      const tag=packedType(value),name=packed[tag-29]
      if(name){
        const values=tag>=35?value.flatMap(v=>vectorInfo(v)?.[1]??invalid()):value
        text=name+'('+values.map(v=>typeof v==='number'&&(tag===32||tag>=35)?component(v):item(v)).join(', ')+')'
      }else{
        text='['+value.map(v=>write(v,depth+1,types[0])).join(', ')+']'
        if(types.length===1)text='Array['+types[0]+']('+text+')'
      }
    }else{
      const map=value instanceof Map?value:(value as {entries?:unknown}).entries
      if(!(map instanceof Map))invalid()
      const entries=[...map.entries()].sort(([a],[b])=>a===b?0:a<b?-1:1)
      text=entries.length?'{\n'+entries.map(([k,v])=>
        write(k,depth+1,types[0])+': '+write(v,depth+1,types[1])).join(',\n')+'\n}':'{}'
      if(types.length===2)text='Dictionary['+types.join(', ')+']('+text+')'
    }
    visiting.delete(value)
    return text
  }
  return write(input,0,kind)
}

export function dataValue(type:string,values:unknown[]){
  const index=packed.indexOf(type)
  if(index>=0){
    if(index===0&&values.length===1&&typeof values[0]==='string')return base64Decode(values[0])
    let result:unknown[]=[]
    if(index<5)result=values.map(v=>{
      const n=numeric(v)
      if(index===0)return safeInteger(n)&255
      if(index===1)return safeInteger(n)|0
      if(index===2)return safeInteger(n)
      return index===3?Math.fround(n):n
    })
    else if(index===5)result=values.map(v=>typeof v==='string'?v:invalid())
    else{
      const step=index===6?2:index===7?3:4
      if(values.length%step!==0)invalid()
      const vectorType=['Vector2','Vector3','Color','Vector4'][index-6]
      for(let i=0;i<values.length;i+=step)result.push(dataValue(vectorType,values.slice(i,i+step)))
    }
    return markPacked(result,(29+index) as Parameters<typeof markPacked>[1])
  }
  if(type==='NodePath'&&values.length===1&&typeof values[0]==='string')return values[0]
  const args=values.map(numeric)
  const [x,y,z,w]=args
  if(args.length===6&&type==='Transform2D')
    return new Transform2D(new Vector2(x,y),new Vector2(z,w),new Vector2(args[4],args[5]))
  if(args.length===2){
    if(type==='Vector2')return new Vector2(x,y)
    if(type==='Vector2i')return new Vector2i(x,y)
  }
  if(args.length===3){
    if(type==='Vector3')return new Vector3(x,y,z)
    if(type==='Vector3i')return new Vector3i(x,y,z)
  }
  if(args.length===4){
    if(type==='Color')return new Color(x,y,z,w)
    if(type==='Vector4')return new Vector4(x,y,z,w)
    if(type==='Vector4i')return new Vector4i(x,y,z,w)
    if(type==='Quaternion')return new Quaternion(x,y,z,w)
    if(type==='Rect2')return new Rect2(new Vector2(x,y),new Vector2(z,w))
    if(type==='Rect2i')return new Rect2i(new Vector2i(x,y),new Vector2i(z,w))
  }
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
    const value=spaceData(type,args)
    if(value)return value
  }
  return invalid()
}

export class VariantTextReader {
  #pos=0
  constructor(readonly text:string,readonly wrap:Wrap=v=>v){}
  get done(){this.space();return this.#pos>=this.text.length}
  private space(){
    while(this.#pos<this.text.length){
      const c=this.text[this.#pos]
      if(c===';'){
        const end=this.text.indexOf('\n',this.#pos)
        this.#pos=end<0?this.text.length:end+1
      }else if(/\s/.test(c))this.#pos++
      else break
    }
  }
  private take(c:string){
    this.space()
    if(this.text[this.#pos]!==c)return false
    this.#pos++
    return true
  }
  private need(c:string){if(!this.take(c))invalid()}
  private match(pattern:RegExp){
    pattern.lastIndex=this.#pos
    const m=pattern.exec(this.text)
    if(!m)return ''
    this.#pos=pattern.lastIndex
    return m[0]
  }
  private string(){
    this.need('"')
    let out=''
    while(this.#pos<this.text.length){
      let c=this.text[this.#pos++]
      if(c==='"')return out
      if(c==='\\'){
        const e=this.text[this.#pos++]
        if(e==='u'||e==='U'){
          const n=e==='u'?4:6
          const digits=this.text.slice(this.#pos,this.#pos+n)
          if(digits.length!==n||!/^[0-9a-f]+$/i.test(digits))invalid()
          c=String.fromCodePoint(parseInt(digits,16))
          this.#pos+=n
        }else{
          const i='abfnrtv'.indexOf(e)
          c=i<0?e:'\x07\b\f\n\r\t\v'[i]
        }
      }
      out+=c
    }
    return invalid()
  }
  private list(end:string,depth:number){
    const result:unknown[]=[]
    while(!this.take(end)){
      result.push(this.value(depth+1))
      if(!this.take(',')){this.need(end);break}
    }
    return result
  }
  value(depth=0):unknown{
    if(depth>64||this.done)invalid()
    if(this.take('['))return this.list(']',depth)
    if(this.take('{')){
      const map=new Map()
      while(!this.take('}')){
        const key=this.value(depth+1)
        this.need(':')
        map.set(key,this.value(depth+1))
        if(!this.take(',')){this.need('}');break}
      }
      return this.wrap(map)
    }
    if(this.take('&')||this.take('^')||this.text[this.#pos]==='"')return this.string()
    const num=this.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/iy)
    if(num)return /[.e]/i.test(num)?Number(num):safeInteger(Number(num))
    const id=this.match(/-?[A-Za-z_][A-Za-z_0-9]*/y)
    switch(id){
      case 'true':return true
      case 'false':return false
      case 'null':case 'nil':return null
      case 'inf':return Infinity
      case '-inf':return -Infinity
      case 'nan':return NaN
      case '':return invalid()
    }
    if((id==='Array'||id==='Dictionary')&&this.take('[')){
      const readType=()=>{
        this.space()
        const type=this.match(/[A-Za-z_][A-Za-z_0-9]*/y)
        const index=variantNames.indexOf(type)
        if(type!=='Variant'&&(index<=0||index>=23&&index<=26))invalid()
        return type
      }
      const types=[readType()]
      if(id==='Dictionary'){
        this.need(',')
        types.push(readType())
      }
      this.need(']');this.need('(')
      const value=this.value(depth+1)
      this.need(')')
      checkDataElements(value,types)
      return tagCollection(value,id+'['+types.join(',')+']')
    }
    this.need('(')
    return dataValue(id,this.list(')',depth))
  }
  config(set:(section:string,key:string,value:unknown)=>void,scriptId?:string){
    let section=''
    while(!this.done){
      if(this.take('[')){
        section=''
        while(this.#pos<this.text.length&&this.text[this.#pos]!==']'){
          const c=this.text[this.#pos++]
          if(c==='\n'||c==='\r')invalid()
          if(c==='\\'&&this.text[this.#pos]===']'){section+=']';this.#pos++}
          else section+=c
        }
        this.need(']')
      }else{
        const quoted=this.text[this.#pos]==='"'
        const key=quoted?this.string():this.match(/[^=\r\n;]+/y).trim()
        if(!key&&!quoted)invalid()
        this.need('=')
        if(scriptId!==undefined&&key==='script'){
          this.space()
          if(this.match(/ExtResource/y)!=='ExtResource')invalid()
          this.need('(')
          if(this.string()!==scriptId)invalid()
          this.need(')')
          set(section,key,scriptId)
        }else set(section,key,this.value())
      }
    }
  }
}

export function str_to_var(text:string,wrap?:Wrap){
  try{
    const reader=new VariantTextReader(text,wrap)
    const value=reader.value()
    return reader.done?value:null
  }catch{return null}
}
