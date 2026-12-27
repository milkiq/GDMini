import {gdCall,immediateCallResult} from './async.js'
import {collectionArray,copyArrayType,variantTruth} from './collections.js'

type Fn=(...args:any[])=>unknown
type List=unknown[]

function invoke(items:List,fn:Fn,...values:unknown[]){
  const size=items.length
  const result=immediateCallResult(gdCall(fn,...values))
  if(items.length!==size)throw TypeError('Array size changed during callback')
  return result
}
export function arrayAny(items:List,fn:Fn){
  for(const item of collectionArray(items))if(variantTruth(invoke(items,fn,item)))return true
  return false
}
export function arrayAll(items:List,fn:Fn){
  for(const item of collectionArray(items))if(!variantTruth(invoke(items,fn,item)))return false
  return true
}
export function arrayFilter(items:List,fn:Fn){
  const next=copyArrayType(collectionArray(items),[])
  for(let i=0;i<items.length;i++)if(variantTruth(invoke(items,fn,items[i])))next.push(items[i])
  return next
}
export function arrayMap(items:List,fn:Fn){
  const next:List=[]
  for(const item of collectionArray(items))next.push(invoke(items,fn,item))
  return next
}
export function arrayReduce(items:List,fn:Fn,initial:unknown=null){
  collectionArray(items)
  let i=0
  if(initial===null&&items.length)initial=items[i++]
  for(;i<items.length;i++)initial=invoke(items,fn,initial,items[i])
  return initial
}
