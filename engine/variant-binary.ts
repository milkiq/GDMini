import {markPacked,packedType,safeInteger} from './value.js'
import {byteWidths,readBinary,writeBinary,utf8Bytes,utf8String,type BinaryFormat} from './bytes.js'
import {vectorInfo,dataValue,checkDataElements} from './variant-text.js'
import {collectionTag,tagCollection,variantNames as names} from './collection-tags.js'

// Godot 4.8 Variant wire format. Only primitive data types and containers
// enter this codec. An input packet can never request an object constructor.
export type DictionaryFactory=(entries:Map<unknown,unknown>)=>unknown
const sizes:Record<number,number>={5:2,6:2,7:4,8:4,9:3,10:3,11:6,12:4,13:4,14:4,15:4,16:6,17:9,18:12,19:16,20:4}
const numeric:Record<number,BinaryFormat>={30:'s32',31:'s64',32:'float',33:'double'}
const vector:Record<number,number>={35:5,36:9,37:20,38:12}
const large=65536
const maxDepth=64
function invalid():never{throw TypeError('Invalid or unsupported binary Variant')}
function scalar(type:number,wide=false):BinaryFormat{
  if(type===6||type===8||type===10||type===13)return 's32'
  return wide&&type!==20?'double':'float'
}
function containerTypes(hint:string){
  const bracket=hint.indexOf('[')
  if(bracket<0||!hint.endsWith(']'))return []
  return hint.slice(bracket+1,-1).split(',').map(t=>{
    const index=names.indexOf(t.trim())
    return index>0&&index!==24&&index!==25&&index!==26?index:0
  })
}

export function var_to_bytes(value:unknown,kind=''){
  const out=markPacked<number>([],29)
  const seen=new Set<object>()
  function num(v:number,format:BinaryFormat='u32'){
    const start=out.length
    out.length+=byteWidths[format]
    writeBinary(out,start,v,format)
  }
  function align(){while(out.length%4)out.push(0)}
  function text(s:string,terminated=false){
    const bytes=utf8Bytes(s)
    num(bytes.length+Number(terminated))
    for(const b of bytes)out.push(b)
    if(terminated)out.push(0)
    align()
  }
  function write(v:unknown,hint:string,depth:number):void{
    if(depth>maxDepth)invalid()
    if(v==null){num(0);return}
    if(typeof v==='boolean'){num(1);num(Number(v));return}
    if(typeof v==='number'){
      if(hint!=='float'&&Number.isInteger(v)){
        const largeInt=v< -2147483648||v>2147483647
        num(2+(largeInt?large:0));num(safeInteger(v),largeInt?'s64':'s32')
      }else{
        const precise=Math.fround(v)!==v
        num(3+(precise?large:0));num(v,precise?'double':'float')
      }
      return
    }
    if(typeof v==='string'){
      if(hint==='NodePath'){
        const [path,...sub]=v.split(':'),parts=path.split('/').filter(Boolean)
        num(22);num(parts.length+0x80000000);num(sub.length);num(Number(path.startsWith('/')))
        for(const part of [...parts,...sub])text(part)
      }else{num(hint==='StringName'?21:4);text(v)}
      return
    }
    if(typeof v!=='object'||seen.has(v))invalid()
    const info=vectorInfo(v)
    if(info){
      const tag=names.indexOf(info[0])
      num(tag)
      for(const n of info[1])num(n,scalar(tag))
      return
    }
    seen.add(v)
    const types=containerTypes(collectionTag(v)??hint)
    if(types.length)checkDataElements(v,types.map(t=>t?names[t]:'Variant'))
    const [key=0,element=0]=types
    if(Array.isArray(v)){
      const tag=packedType(v)
      num(tag+(tag===28&&key?large:0))
      if(tag===28&&key)num(key)
      num(v.length)
      if(tag===28)for(const item of v)write(item,names[key],depth+1)
      else if(tag===29){for(const b of v)out.push(b);align()}
      else if(tag===34)for(const s of v)text(s,true)
      else if(numeric[tag])for(const n of v)num(n,numeric[tag])
      else if(vector[tag])for(const item of v){
        const vec=vectorInfo(item)
        if(!vec||vec[0]!==names[vector[tag]])invalid()
        for(const n of vec[1])num(n,'float')
      }
      else invalid()
    }else{
      const map=v instanceof Map?v:(v as {entries?:unknown}).entries
      if(!(map instanceof Map))invalid()
      num(27+(key?large:0)+(element?4*large:0))
      if(key)num(key)
      if(element)num(element)
      num(map.size)
      for(const [k,item] of map){write(k,names[key],depth+1);write(item,names[element],depth+1)}
    }
    seen.delete(v)
  }
  write(value,kind,0)
  return out
}

export function readPacket(input:ArrayLike<number>,start:number,wrap:DictionaryFactory=map=>map){
  if(!Number.isSafeInteger(start)||start<0||start>input.length-4)return
  let pos=start
  function take(bytes:number){
    if(bytes<0||bytes>input.length-pos)invalid()
    pos+=bytes
    return pos-bytes
  }
  function num(format:BinaryFormat='u32'){return readBinary(input,take(byteWidths[format]),format)}
  function raw(n:number){
    const offset=take(n)
    take((4-n%4)%4)
    const data=markPacked<number>([],29)
    for(let i=offset;i<offset+n;i++)data.push(input[i])
    return data
  }
  function text(terminated=false){
    const data=raw(num())
    if(terminated&&data[data.length-1]===0)data.pop()
    return utf8String(data,true)
  }
  function count(stride:number){
    const n=num()
    if(n>Math.floor((input.length-pos)/stride))invalid()
    return n
  }
  function typeInfo(field:number){
    if(!field)return 'Variant'
    if(field!==1)invalid()
    const tag=num()
    if(tag===0||tag>=names.length||tag>=23&&tag<=26)invalid()
    return names[tag]
  }
  function read(depth:number):unknown{
    if(depth>maxDepth)invalid()
    const header=num(),tag=header&255,flags=header>>>16
    if((header&0xff00)!==0)invalid()
    if(tag===28||tag===27){
      if(flags>(tag===28?1:5))invalid()
      const key=typeInfo(flags&3),element=tag===27?typeInfo(flags>>>2):''
      const n=count(tag===28?4:8)
      if(tag===28){
        const out:unknown[]=[]
        for(let i=0;i<n;i++)out.push(read(depth+1))
        if(flags)checkDataElements(out,[key])
        return flags?tagCollection(out,'Array['+key+']'):out
      }
      const entries=new Map()
      for(let i=0;i<n;i++)entries.set(read(depth+1),read(depth+1))
      if(flags)checkDataElements(entries,[key,element])
      const result=wrap(entries)
      return flags?tagCollection(result,'Dictionary['+key+','+element+']'):result
    }
    if(flags>1||flags&&![2,3,5,7,9,11,12,14,15,16,17,18,19,35,36,38].includes(tag))invalid()
    switch(tag){
      case 0:return null
      case 1:return !!num()
      case 2:return num(flags?'s64':'s32')
      case 3:return num(flags?'double':'float')
      case 4:case 21:return text()
      case 22:{
        const rawCount=num(),sub=num(),options=num(),parts=rawCount&0x7fffffff
        if(rawCount<0x80000000||options>1||parts+sub>Math.floor((input.length-pos)/4))invalid()
        const path=[],fields=[]
        for(let i=0;i<parts;i++)path.push(text())
        for(let i=0;i<sub;i++)fields.push(text())
        return (options?'/':'')+[path.join('/'),...fields].join(':')
      }
      case 29:return raw(num())
    }
    const type=vector[tag]??tag
    if(sizes[type]){
      const format=scalar(type,!!flags)
      const one=()=>dataValue(names[type],Array.from({length:sizes[type]},()=>num(format)))
      if(tag===type)return one()
      const n=count(byteWidths[format]*sizes[type])
      return markPacked(Array.from({length:n},one),tag as 35|36|37|38)
    }
    if(numeric[tag]){
      const format=numeric[tag],n=count(byteWidths[format])
      return markPacked(Array.from({length:n},()=>num(format)),tag as 30|31|32|33)
    }
    if(tag===34){
      const n=count(4)
      return markPacked(Array.from({length:n},()=>text(true)),34)
    }
    return invalid()
  }
  try{
    const value=read(0)
    return {value,size:pos-start}
  }catch{return undefined}
}

export function bytes_to_var(bytes:ArrayLike<number>,wrap?:DictionaryFactory){
  return readPacket(bytes,0,wrap)?.value??null
}
export function byteEncodeVar(bytes:number[],offset:number,value:unknown,objects=false,kind=''){
  if(objects||!Number.isSafeInteger(offset)||offset<0||offset>bytes.length-4)return -1
  const result=var_to_bytes(value,kind)
  if(result.length>bytes.length-offset)return -1
  for(let i=0;i<result.length;i++)bytes[offset+i]=result[i]
  return result.length
}
export function byteDecodeVar(bytes:number[],offset:number,objects=false,wrap?:DictionaryFactory){
  return objects?null:readPacket(bytes,offset,wrap)?.value??null
}
export function byteDecodeVarSize(bytes:number[],offset:number,objects=false){
  return objects?0:readPacket(bytes,offset)?.size??0
}
export function byteHasVar(bytes:number[],offset:number,objects=false){
  return !objects&&!!readPacket(bytes,offset)
}
