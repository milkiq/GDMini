// GDScript's convert(value, type) dispatches through Variant::construct.
// This subset deliberately has no lookup by JS constructor or property name.
import {Vector2,Vector2i,Vector3,Vector3i,Vector4,markPacked,packedType,safeInteger} from './value.js'
import {collectionArray,collectionDictionary,collectionNumber,packedInts,packedVectors,packedStrings,packedFloats,packedColors,
        checkedInteger} from './collections.js'
import {stringToFloat,stringToInt} from './script-string.js'

function scalar(value:unknown,integer:boolean){
  if(typeof value==='string')return integer?stringToInt(value):stringToFloat(value)
  if(typeof value==='boolean')return value?1:0
  const number=collectionNumber(value)
  return integer?safeInteger(Math.trunc(number)):number
}
function vector3(value:unknown){
  if(!(value instanceof Vector3))throw TypeError('Expected a Vector3')
  return value
}
export function gdConvert(value:unknown,type:number):unknown{
  switch(checkedInteger(type)){
    case 1:
      if(typeof value==='boolean')return value
      if(typeof value==='number')return value!==0
      break
    case 2:case 3:return scalar(value,type===2)
    case 5:case 6:
      if(value instanceof Vector2||value instanceof Vector2i)
        return type===5?new Vector2(value.x,value.y):new Vector2i(value.x,value.y)
      break
    case 9:case 10:
      if(value instanceof Vector3||value instanceof Vector3i)
        return type===9?new Vector3(value.x,value.y,value.z):new Vector3i(value.x,value.y,value.z)
      break
    case 27:return collectionDictionary(value)
    case 28:{
      const items=collectionArray(value)
      return packedType(items)===28?items:items.slice()
    }
    case 29:return markPacked(collectionArray(value).map(v=>checkedInteger(v)&255),29)
    case 30:return packedInts(value)
    case 31:return markPacked(collectionArray(value).map(checkedInteger),31)
    case 32:return packedFloats(value)
    case 33:return markPacked(collectionArray(value).map(collectionNumber),33)
    case 34:return packedStrings(value)
    case 35:return packedVectors(value)
    case 36:return markPacked(collectionArray(value).map(vector3),36)
    case 37:return packedColors(value)
    case 38:return markPacked(collectionArray(value).map(v=>{
      if(!(v instanceof Vector4))throw TypeError('Expected Vector4')
      return v
    }),38)
  }
  throw TypeError('Unsupported Variant conversion to type '+type)
}
