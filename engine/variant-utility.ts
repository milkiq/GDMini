import {GDObject,Signal,alive,emptySignal,emptyCallable} from './object.js'
import {Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Rect2,Rect2i,Quaternion,Color,
        packedType,markPacked,safeInteger} from './value.js'
import {Transform2D} from './affine.js'
import {color_from_string} from './color-static.js'
import {stringToInt,stringToFloat} from './script-string.js'
import {dataMap,str,formatReal} from './text-values.js'
import {vectorInfo} from './variant-text.js'
import {spaceConvert,spaceTruth} from './space-data.js'
declare const GDMINI_SPACE_VALUES:boolean

function atomic(value:unknown,hint:string){
  if(value==null)return hint==='Signal'||hint==='Callable'?hint:'Nil'
  if(typeof value==='string')return hint==='StringName'||hint==='NodePath'?hint:'String'
  if(typeof value==='number')return hint==='float'||!Number.isInteger(value)?'float':'int'
  return typeof value
}
export function is_same(a:unknown,b:unknown,kindA='',kindB=''){
  if(atomic(a,kindA)!==atomic(b,kindB))return false
  if(a===b||Number.isNaN(a)&&Number.isNaN(b))return true
  const x=vectorInfo(a),y=vectorInfo(b)
  return !!x&&!!y&&x[0]===y[0]&&x[1].every((n,i)=>n===y[1][i]||Number.isNaN(n)&&Number.isNaN(y[1][i]))
}

function asNumber(value:unknown,integer:boolean){
  if(typeof value==='string')return integer?stringToInt(value):stringToFloat(value)
  if(typeof value==='boolean')return Number(value)
  if(typeof value!=='number')return 0
  return integer?safeInteger(Math.trunc(value)):value
}
function asBool(v:unknown){
  if(v==null)return false
  if(v instanceof GDObject)return v[alive]
  if(Array.isArray(v))return v.length!==0
  if(typeof v==='object'){
    const dict=dataMap(v)
    if(dict)return !!dict.size
    if(v instanceof Quaternion)return !v.equals(new Quaternion())
    if(v instanceof Color)return !v.equals(new Color())
    if(v instanceof Transform2D)return !v.equals(new Transform2D())
    if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
      const result=spaceTruth(v)
      if(result!==undefined)return result
    }
    const vec=vectorInfo(v)
    if(vec)return vec[1].some(n=>n!==0)
  }
  return !!v
}

// Unlike the checked GDScript constructors, type_convert supplies default
// values for incompatible source types and pads/truncates vector dimensions.
export function type_convert(v:unknown,type:number,hint='',emptyDict:()=>unknown=()=>new Map()):unknown{
  if(typeof GDMINI_SPACE_VALUES==='undefined'||GDMINI_SPACE_VALUES){
    const value=spaceConvert(v,type)
    if(value!==undefined)return value
  }
  const coords=vectorInfo(v)
  const [x=0,y=0,z=0,w=0]=coords?.[0].startsWith('Vector')?coords[1]:[]
  switch(type){
    case 0:return null
    case 1:return asBool(v)
    case 2:case 3:return asNumber(v,type===2)
    case 4:return hint==='float'&&typeof v==='number'?formatReal(v):str(v)
    case 5:return new Vector2(x,y)
    case 6:return new Vector2i(x,y)
    case 7:return v instanceof Rect2?v:v instanceof Rect2i?
      new Rect2(new Vector2(v.position.x,v.position.y),new Vector2(v.size.x,v.size.y)):new Rect2()
    case 8:return v instanceof Rect2i?v:v instanceof Rect2?
      new Rect2i(new Vector2i(v.position.x,v.position.y),new Vector2i(v.size.x,v.size.y)):new Rect2i()
    case 9:return new Vector3(x,y,z)
    case 10:return new Vector3i(x,y,z)
    case 11:return v instanceof Transform2D?v:new Transform2D()
    case 12:return new Vector4(x,y,z,w)
    case 13:return new Vector4i(x,y,z,w)
    case 15:return v instanceof Quaternion?v:new Quaternion()
    case 20:
      if(v instanceof Color)return v
      if(typeof v==='number'&&Number.isSafeInteger(v)&&hint!=='float')
        return new Color((v>>>24)/255,((v>>>16)&255)/255,((v>>>8)&255)/255,(v&255)/255)
      return typeof v==='string'?color_from_string(v,new Color()):new Color()
    case 21:case 22:return typeof v==='string'?v:''
    case 24:return v instanceof GDObject?v:null
    case 25:return typeof v==='function'?v:emptyCallable
    case 26:return v instanceof Signal?v:emptySignal
    case 27:return v&&typeof v==='object'&&dataMap(v)?v:emptyDict()
    case 28:return Array.isArray(v)?packedType(v)===28?v:v.slice():[]
    default:
      if(type<29||type>38||!Number.isInteger(type))throw RangeError('Unsupported Variant type '+type)
      if(Array.isArray(v)&&packedType(v)===type)return v
      const dest=[2,2,2,3,3,4,5,9,20,12][type-29]
      return markPacked(Array.isArray(v)?v.map(item=>{
        if(type===29)return asNumber(item,true)&255
        if(type===30)return asNumber(item,true)|0
        if(type===32)return Math.fround(asNumber(item,false))
        return type_convert(item,dest)
      }):[],type as Parameters<typeof markPacked>[1])
  }
}
