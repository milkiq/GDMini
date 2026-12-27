import {packedType,safeInteger} from './value.js'
import {collectionTag,tagCollection,typeNames,variantNames} from './collection-tags.js'
import {dataValue,vectorInfo,checkDataElements} from './variant-text.js'
import {dataMap,floatMembers,formatReal,numberHint} from './text-values.js'
import type {JSONMap} from './json-reader.js'
declare const GDMINI_SPACE_VALUES:boolean

function invalid():never{throw TypeError('Expected JSON-compatible data, no Objects or scripts')}
function typeName(name:unknown){
  if(name===undefined||name==='Variant')return 'Variant'
  if(typeof name!=='string')invalid()
  const i=variantNames.indexOf(name)
  if(i<=0||i>=23&&i<=26)invalid()
  return name
}

// JSON.from_native and to_native exchange three columns. Transposing the
// first nine components in either direction preserves a transform's origin.
function jsonOrder<T>(type:string,a:T[]){
  if(typeof GDMINI_SPACE_VALUES!=='undefined'&&!GDMINI_SPACE_VALUES)return a
  if(type==='Basis'&&a.length===9||type==='Transform3D'&&a.length===12)
    return [a[0],a[3],a[6],a[1],a[4],a[7],a[2],a[5],a[8],...a.slice(9)]
  return a
}
export function fromNative(input:unknown,kind:string,wrap:JSONMap){
  const seen=new Set<object>()
  function write(v:unknown,depth:number,hint=''):unknown{
    if(depth>64)invalid()
    if(v==null||typeof v==='boolean')return v
    if(typeof v==='string')return (hint==='StringName'?'sn:':hint==='NodePath'?'np:':'s:')+v
    if(typeof v==='number')return hint==='float'||!Number.isInteger(v)?'f:'+formatReal(v):'i:'+safeInteger(v)
    if(typeof v!=='object'||seen.has(v))invalid()
    seen.add(v)
    const out=new Map<unknown,unknown>()
    const types=typeNames(collectionTag(v)??hint)
    function putType(key:string,name?:string){
      if(typeName(name)!=='Variant')out.set(key,name)
    }
    let args:unknown[]
    const meta=vectorInfo(v)
    if(meta){
      out.set('type',meta[0])
      args=meta[0].endsWith('i')?meta[1]:floatMembers(jsonOrder(meta[0],meta[1]))
    }else if(Array.isArray(v)){
      const tag=packedType(v)
      if(tag===28){
        args=v.map(x=>write(x,depth+1,types[0]??numberHint(v)))
        if(!types.length){seen.delete(v);return args}
        out.set('type','Array')
        putType('elem_type',types[0])
      }else{
        out.set('type',variantNames[tag])
        args=tag>=35?v.flatMap(x=>vectorInfo(x)?.[1]??invalid()):v.slice()
        if(tag===32||tag===33||tag>=35)floatMembers(args)
      }
    }else{
      const dict=dataMap(v)??invalid()
      args=[]
      out.set('type','Dictionary')
      putType('key_type',types[0]);putType('value_type',types[1])
      for(const [key,value] of dict)args.push(write(key,depth+1,types[0]),write(value,depth+1,types[1]??numberHint(v)))
    }
    out.set('args',args)
    seen.delete(v)
    return wrap(out)
  }
  try{return write(input,0,kind)}catch{return null}
}

export function toNative(input:unknown,wrap:JSONMap){
  function read(v:unknown,depth:number):unknown{
    if(depth>64)invalid()
    if(v==null||typeof v==='boolean')return v
    if(typeof v==='string'){
      if(v.startsWith('s:'))return v.slice(2)
      if(v.startsWith('sn:')||v.startsWith('np:'))return v.slice(3)
      if(v.startsWith('i:')&&/^[+-]?\d+$/.test(v.slice(2)))return safeInteger(Number(v.slice(2)))
      if(v.startsWith('f:')){
        const s=v.slice(2)
        if(s==='nan')return NaN
        if(s==='inf'||s==='-inf')return s==='inf'?Infinity:-Infinity
        if(s.trim()!==''&&!Number.isNaN(Number(s)))return Number(s)
      }
      invalid()
    }
    if(Array.isArray(v))return v.map(x=>read(x,depth+1))
    if(typeof v!=='object')invalid()
    const obj=dataMap(v)??invalid()
    const type=typeName(obj.get('type')),args=obj.get('args')
    if(!Array.isArray(args))invalid()
    if(type==='Array'){
      const element=typeName(obj.get('elem_type')),result=args.map(x=>read(x,depth+1))
      if(element==='Variant')return result
      checkDataElements(result,[element])
      return tagCollection(result,'Array['+element+']')
    }
    if(type==='Dictionary'){
      const key=typeName(obj.get('key_type')),element=typeName(obj.get('value_type'))
      if(args.length%2)invalid()
      const entries=new Map<unknown,unknown>()
      for(let i=0;i<args.length;i+=2)entries.set(read(args[i],depth+1),read(args[i+1],depth+1))
      checkDataElements(entries,[key,element])
      const result=wrap(entries)
      if(key==='Variant'&&element==='Variant')return result
      return tagCollection(result,'Dictionary['+key+','+element+']')
    }
    if(type==='PackedByteArray'&&args.some(x=>typeof x!=='number'))invalid()
    return dataValue(type,jsonOrder(type,args))
  }
  try{return read(input,0)}catch{return null}
}
