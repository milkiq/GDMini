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
export function arrayFindCustom(items:List,fn:Fn,from=0){
  if(from<0)return -1
  for(let i=from;i<items.length;i++)if(variantTruth(invoke(items,fn,items[i])))return i
  return -1
}
export function arrayRFindCustom(items:List,fn:Fn,from=-1){
  if(from< -items.length)from=-1
  for(let i=Math.min(items.length-1,from<0?items.length+from:from);i>=0;i--)
    if(variantTruth(invoke(items,fn,items[i])))return i
  return -1
}
export function arrayBSearchCustom(items:List,value:unknown,fn:Fn,before=true){
  let low=0,high=items.length
  while(low<high){
    const mid=low+Math.floor((high-low)/2)
    const test=before?invoke(items,fn,items[mid],value):invoke(items,fn,value,items[mid])
    if(variantTruth(test)===before)low=mid+1
    else high=mid
  }
  return low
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
