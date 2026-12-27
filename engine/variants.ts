// Operations whose JS representation has a different prototype from the Godot value.
export function stringLower(input:string){
  // Godot maps one code point at a time, without locale or contextual sigma.
  let result=''
  for(const ch of input)result+=String.fromCodePoint(ch.toLowerCase().codePointAt(0)!)
  return result
}
export function arraySize(a:readonly unknown[]){return a.length}
export function arrayEmpty(a:readonly unknown[]){return a.length===0}
// The null RID is the only empty handle. Issued handles are opaque objects.
export function ridValid(rid:object|null){return rid!=null}
const handles=/* @__PURE__ */ new WeakMap<object,object>()
const owners=/* @__PURE__ */ new WeakMap<object,object>()
const ids=/* @__PURE__ */ new WeakMap<object,number>()
const issued=/* @__PURE__ */ new WeakSet<object>()
let lastRID=0
export function issueRID(){
  const rid=Object.freeze({})
  issued.add(rid)
  return rid
}
export function isRID(value:unknown):value is object{
  return typeof value==='object'&&value!==null&&issued.has(value)
}
export function checkedRID(value:unknown){
  if(value===null||isRID(value))return value
  throw TypeError('Expected a RID')
}
export function objectRID(owner:object){
  let rid=handles.get(owner)
  if(!rid){
    rid=issueRID()
    handles.set(owner,rid)
    owners.set(rid,owner)
  }
  return rid
}
export function ridOwner(rid:object|null){return rid?owners.get(rid):undefined}
export function ridId(rid:object|null){
  if(!rid)return 0
  let id=ids.get(rid)
  if(!id){id=++lastRID;ids.set(rid,id)}
  return id
}
export function arrayAt<T>(a:readonly T[],index:number):T {
  const i=index<0?a.length+index:index
  if(!Array.isArray(a)||!Number.isSafeInteger(index)||i<0||i>=a.length)throw RangeError('Array index out of bounds')
  return a[i]
}
export function clamp(value:number,low:number,high:number){
  return value<low?low:value>high?high:value
}
