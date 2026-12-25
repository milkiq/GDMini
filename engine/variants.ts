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
export function arrayAt<T>(a:readonly T[],index:number):T {
  const i=index<0?a.length+index:index
  if(!Array.isArray(a)||!Number.isSafeInteger(index)||i<0||i>=a.length)throw RangeError('Array index out of bounds')
  return a[i]
}
export function clamp(value:number,low:number,high:number){
  return value<low?low:value>high?high:value
}
