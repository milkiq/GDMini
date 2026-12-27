// DeepDuplicateMode applies to resources nested in a collection. Repeated
// references to one Resource share its new identity. Arrays and dictionaries
// are recursively copied every time they occur, including dictionary keys.
import {markPacked,packedType} from './value.js'
import {copyDeclaration} from './collection-tags.js'

export const copyResource=/* @__PURE__ */ Symbol('copyResource')
export const copyDictionary=/* @__PURE__ */ Symbol('copyDictionary')
export type Mapper=(value:unknown)=>unknown
export type Remember=(copy:object)=>void
interface DeepResource {
  resource_path?:string
  [copyResource](map:Mapper,remember:Remember):object
}
interface DeepDictionary {
  [copyDictionary](map:Mapper):object
}
function duplicate(source:unknown,mode:number,root:boolean){
  if(!Number.isInteger(mode)||mode<0||mode>2)throw RangeError('Invalid deep subresource mode')
  const refs=new Map<object,object>(),active=new Set<object>()
  function visit(value:unknown,depth=0):unknown{
    if(value==null||typeof value!=='object')return value
    if(depth>=100)throw RangeError('Deep duplicate nesting limit')
    const map=(child:unknown)=>visit(child,depth+1)
    if(copyResource in value){
      const resource=value as DeepResource,path=resource.resource_path
      if(!(root&&depth===0)&&(!mode||mode===1&&path&&!path.includes('::')&&!path.startsWith('local://')))return value
      if(refs.has(value))return refs.get(value)
      const copy=resource[copyResource](map,created=>refs.set(value,created))
      refs.set(value,copy)
      return copy
    }
    if(active.has(value))throw RangeError('Cyclic collection during deep duplicate')
    active.add(value)
    try{
      if(Array.isArray(value)){
        const type=packedType(value)
        if(type!==28)return markPacked(value.slice(),type as Parameters<typeof markPacked>[1])
        return copyDeclaration(value,value.map(map))
      }
      if(value instanceof Map){
        const result=copyDeclaration(value,new Map())
        for(const [k,v] of value)result.set(map(k),map(v))
        return result
      }
      if(copyDictionary in value)return (value as DeepDictionary)[copyDictionary](map)
      return value
    }finally{active.delete(value)}
  }
  return visit(source)
}
export function duplicateDeep(value:unknown,mode=1){return duplicate(value,mode,false)}
export function duplicateRoot<T extends object>(value:T,mode=1):T{return duplicate(value,mode,true) as T}
