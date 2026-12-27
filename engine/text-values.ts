import {packedType} from './value.js'
import {emptySignal,emptyCallable,Signal,signalObject,signalName,callableName,callableObject,type GDObject} from './object.js'
import {vectorInfo} from './variant-text.js'
import {collectionTag,typeNames} from './collection-tags.js'

declare const GDMINI_VALUE_TEXT:boolean
declare const GDMINI_SPACE_VALUES:boolean
declare const GDMINI_PROJECTION:boolean

export function formatReal(value:number,precision=14,forcePoint=true){
  if(Number.isNaN(value))return 'nan'
  if(value===Infinity)return 'inf'
  if(value===-Infinity)return '-inf'
  if(Number.isInteger(value)&&Math.abs(value)<1e21)return String(value)+(forcePoint?'.0':'')
  const places=precision-(Math.abs(value)>=10?Math.floor(Math.log10(Math.abs(value))):0)
  const s=value.toFixed(Math.max(0,places)).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')
  return forcePoint&&!/[.e]/.test(s)?s+'.0':s
}

// JSON numbers are parsed as floats, including 1, 2 and 3. Keep their
// provenance off the Array/Dictionary API, including through spatial wrappers.
const floats=/* @__PURE__ */new WeakSet<object>()
export function floatMembers<T extends object>(v:T){floats.add(v);return v}
export function numberHint(v:object){
  if(floats.has(v))return 'float'
  const types=typeNames(collectionTag(v))
  if(types.length)return types[types.length-1]
  if(Array.isArray(v)&&[32,33].includes(packedType(v)))return 'float'
  return ''
}
export function dataMap(value:object):Map<unknown,unknown>|undefined{
  if(value instanceof Map)return value
  const raw=Object.getOwnPropertyDescriptor(value,'entries')?.value
  if(raw instanceof Map)return raw
}
function valueText(value:unknown){
  const v=vectorInfo(value)
  if(!v)return
  const [type,fields]=v,integer=type.endsWith('i')
  const parts=fields.map(n=>integer?String(n):formatReal(n,type==='Color'?4:6,type!=='Quaternion'))
  const pair=(i:number)=>'('+parts[i]+', '+parts[i+1]+')'
  if(type.startsWith('Rect2'))return '[P: '+pair(0)+', S: '+pair(2)+']'
  if(type==='Transform2D')return '[X: '+pair(0)+', Y: '+pair(2)+', O: '+pair(4)+']'
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
    const point=(i:number,step=1)=>'('+parts[i]+', '+parts[i+step]+', '+parts[i+2*step]+')'
    if(type==='Plane')return '[N: '+point(0)+', D: '+formatReal(fields[3],6,false)+']'
    if(type==='AABB')return '[P: '+point(0)+', S: '+point(3)+']'
    if(type==='Basis'||type==='Transform3D')
      return '[X: '+point(0,3)+', Y: '+point(1,3)+', Z: '+point(2,3)+(type==='Basis'?']':', O: '+point(9)+']')
    if((typeof GDMINI_PROJECTION==='undefined'||GDMINI_PROJECTION)&&type==='Projection')
      return '['+['X','Y','Z','W'].map((key,i)=>key+': ('+parts.slice(4*i,4*i+4).join(', ')+')').join(', ')+']'
  }
  return '('+parts.join(', ')+')'
}
function handleOwner(node:GDObject|null){
  if(!node)return 'null'
  const script=node.get_script?.() as {resource_path?:string}|null
  const file=script?.resource_path?.split('/').pop()
  return node.get_class()+(file?'('+file+')':'')
}
function textOf(value:unknown,depth=0,hint=''):string{
  if(depth>100)throw RangeError('Recursive script string')
  if(value==null)return '<null>'
  if(value===emptySignal)return 'null::[signal]'
  if(value===emptyCallable)return 'null::null'
  if(typeof GDMINI_VALUE_TEXT==='undefined'||GDMINI_VALUE_TEXT){
    if(value instanceof Signal)return handleOwner(signalObject(value))+'::[signal]'+signalName(value)
    if(typeof value==='function'){
      const fn=value as (...args:unknown[])=>unknown,name=callableName(fn)
      if(name==='<anonymous lambda>'||!callableObject(fn))return name+'(lambda)'
      return handleOwner(callableObject(fn))+'::'+name
    }
  }
  if(typeof value==='string')return depth?JSON.stringify(value):value
  if(typeof value==='boolean'||(hint!=='float'&&Number.isSafeInteger(value)))return String(value)
  if(typeof value==='number')return formatReal(value)
  if(typeof value==='object'){
    const item=numberHint(value)
    if(Array.isArray(value))return '['+value.map(v=>textOf(v,depth+1,item)).join(', ')+']'
    const entries=dataMap(value)
    if(entries){
      const items=Array.from(entries,([k,v])=>textOf(k,depth+1)+': '+textOf(v,depth+1,item))
      return '{ '+items.join(', ')+' }'
    }
    if(typeof GDMINI_VALUE_TEXT==='undefined'||GDMINI_VALUE_TEXT){
      const text=valueText(value)
      if(text!==undefined)return text
    }
  }
  throw TypeError('String formatting is not linked for this Variant')
}
export function str(...values:unknown[]){return values.map(value=>textOf(value)).join('')}
