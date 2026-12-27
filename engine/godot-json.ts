import {Resource} from './resource.js'
import {packedType} from './value.js'
import {JSONReader,type JSONMap} from './json-reader.js'
import {dataMap,numberHint,str} from './text-values.js'
import {fromNative,toNative} from './json-native.js'

declare const GDMINI_JSON_NATIVE:boolean
const unwrap:JSONMap=entries=>entries

function jsonKeyKind(v:unknown){
  return v==null?0:typeof v==='boolean'?1:typeof v==='number'?2:typeof v==='string'?4:v instanceof Map?27:28
}
function jsonKeyOrder(a:unknown,b:unknown,depth=0):number{
  if(a===b)return 0
  if(depth>100)throw RangeError('Recursive JSON key')
  // Dictionary keys are sorted as Variants, before conversion to strings.
  const order=jsonKeyKind(a)-jsonKeyKind(b)
  if(order)return order
  if(typeof a==='number'&&typeof b==='number')return a-b
  if(typeof a==='boolean')return a?1:-1
  if(typeof a==='string'&&typeof b==='string'){
    for(let i=0;i<Math.min(a.length,b.length);){
      const x=a.codePointAt(i)!,y=b.codePointAt(i)!
      if(x!==y)return x-y
      i+=x>0xffff?2:1
    }
    return a.length-b.length
  }
  if(Array.isArray(a)&&Array.isArray(b)){
    for(let i=0;i<Math.min(a.length,b.length);i++){
      const diff=jsonKeyOrder(a[i],b[i],depth+1)
      if(diff)return diff
    }
    return a.length-b.length
  }
  return 0
}

function real(n:number,full:boolean){
  if(!Number.isFinite(n))return Number.isNaN(n)?'null':(n<0?'-':'')+'1e99999'
  if(n===0)return '0.0'
  const exponent=Math.floor(Math.log10(Math.abs(n)))
  if(full){
    if(exponent< -4||exponent>=15)return n.toExponential().replace(/e([+-])(\d)$/,'e$10$2')
    return String(n)+(Number.isInteger(n)?'.0':'')
  }
  const value=n.toFixed(Math.min(100,Math.max(1,14-exponent))).replace(/(\.\d*?)0+$/,'$1')
  return value.endsWith('.')?value+'0':value
}

export class GDJSON extends Resource {
  data:unknown=null
  #line=0
  #error=''
  #text=''
  readonly #wrap:JSONMap
  constructor(wrap:JSONMap=unwrap){super();this.#wrap=wrap}
  get_data(){return this.data}
  set_data(value:unknown){this.data=value}
  get_parsed_text(){return this.#text}
  get_error_line(){return this.#line}
  get_error_message(){return this.#error}
  parse(text:string,keep_text=false){
    if(typeof text!=='string'||typeof keep_text!=='boolean')throw TypeError('Invalid JSON.parse arguments')
    const reader=new JSONReader(text,this.#wrap)
    const data=reader.read()
    if(keep_text)this.#text=text
    // Godot keeps prior data for syntax errors while an extra root token
    // explicitly resets it. Keeping the source text is a separate option.
    if(!reader.code||reader.extra)this.data=data
    this.#line=reader.code?reader.line:0
    if(reader.code)this.#error=reader.error
    return reader.code
  }
  static parse_string(text:string,wrap?:JSONMap){
    return typeof text==='string'?new JSONReader(text,wrap).read():null
  }
  static from_native(value:unknown,full_objects=false,kind='',wrap:JSONMap=unwrap){
    if(full_objects!==false)throw TypeError('JSON object encoding is unavailable')
    if(typeof GDMINI_JSON_NATIVE==='undefined'||GDMINI_JSON_NATIVE)return fromNative(value,kind,wrap)
    return null
  }
  static to_native(value:unknown,allow_objects=false,wrap:JSONMap=unwrap){
    if(allow_objects!==false)throw TypeError('JSON object decoding is unavailable')
    if(typeof GDMINI_JSON_NATIVE==='undefined'||GDMINI_JSON_NATIVE)return toNative(value,wrap)
    return null
  }
  static stringify(data:unknown,indent='',sort_keys=true,full_precision=false,hint=''):string{
    if(typeof indent!=='string'||typeof sort_keys!=='boolean'||typeof full_precision!=='boolean')
      throw TypeError('Invalid JSON.stringify options')
    const seen=new Set<object>()
    const encode=(v:unknown,depth:number,kind=''):string=>{
      if(depth>100)throw RangeError('Recursive or deeply nested JSON')
      if(typeof v==='number')return kind==='float'||!Number.isSafeInteger(v)?real(v,full_precision):String(v)
      if(v===null||typeof v!=='object')return JSON.stringify(v)??'null'
      if(seen.has(v))throw RangeError('Recursive JSON container')
      seen.add(v)
      const before=indent?'\n'+indent.repeat(depth):'',next=before+indent
      const join=(parts:string[])=>parts.length?next+parts.join(','+next)+before:''
      const map=dataMap(v),type=numberHint(v)
      let result:string
      if(map){
        // Sorting keys before converting them to strings preserves integer
        // ordering and distinct keys such as the strings and numbers 2.
        const entries=Array.from(map.entries())
        if(sort_keys)entries.sort(([a],[b])=>jsonKeyOrder(a,b))
        result='{'+join(entries.map(([k,val])=>JSON.stringify(typeof k==='string'?k:str(k))+
          (indent?': ':':')+encode(val,depth+1,type)))+'}'
      }else if(Array.isArray(v)&&packedType(v)!==29&&packedType(v)<35)
        result='['+join(Array.from(v,item=>encode(item,depth+1,type)))+']'
      else result=JSON.stringify(str(v))
      seen.delete(v)
      return result
    }
    return encode(data,0,hint)
  }
}
