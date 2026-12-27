// Godot's element declarations survive untyped aliases, duplication and save
// round-trips. Store them out of band to keep JS iteration and key order intact.
let declarations:WeakMap<object,string>|undefined
export function collectionTag(value:object){return declarations?.get(value)}
export function tagCollection<T>(value:T,type:string):T{
  if(!value||typeof value!=='object'||!type.includes('['))return value
  declarations??=new WeakMap()
  declarations.set(value,type)
  return value
}
export function typedArray<T>(items:T[],element:string){
  return tagCollection(items,'Array['+element+']')
}
export function copyDeclaration<T>(source:object,target:T):T{
  const text=collectionTag(source)
  return text?tagCollection(target,text):target
}
export function typeNames(text?:string){
  if(!text?.endsWith(']'))return []
  const pos=text.indexOf('[')
  return pos<0?[]:text.slice(pos+1,-1).split(',').map(s=>s.trim())
}
export function elementName(value:object){
  const tag=collectionTag(value)
  return tag?.startsWith('Array[')?tag.slice(6,-1):undefined
}
export const variantNames=['Nil','bool','int','float','String','Vector2','Vector2i','Rect2','Rect2i','Vector3','Vector3i',
  'Transform2D','Vector4','Vector4i','Plane','Quaternion','AABB','Basis','Transform3D','Projection','Color',
  'StringName','NodePath','RID','Object','Callable','Signal','Dictionary','Array','PackedByteArray','PackedInt32Array',
  'PackedInt64Array','PackedFloat32Array','PackedFloat64Array','PackedStringArray','PackedVector2Array',
  'PackedVector3Array','PackedColorArray','PackedVector4Array']
function builtin(type?:string){
  if(!type||type==='Variant')return 0
  const code=variantNames.indexOf(type)
  return code===-1?24:code
}
function className(type?:string){return builtin(type)===24?type!:''}
function key(v:object){return typeNames(collectionTag(v))[0]}
function element(v:object){return typeNames(collectionTag(v))[1]}
export function collectionIsTyped(v:object){return typeNames(collectionTag(v)).some(t=>builtin(t)!==0)}
export function collectionSameType(a:object,b:object){
  const x=typeNames(collectionTag(a)),y=typeNames(collectionTag(b))
  return x.length===y.length&&x.every((t,i)=>t===y[i])
}
export function keyBuiltin(v:object){return builtin(key(v))}
interface TypeScriptRef {
  get_global_name():string
  get_instance_base_type():string
  readonly resource_path?:string
}
type Scripts=Record<string,TypeScriptRef>|readonly TypeScriptRef[]
function scriptFor(type?:string,scripts?:Scripts):TypeScriptRef|null{
  if(!scripts||!type)return null
  return Object.values(scripts).find(s=>s.get_global_name()===type||s.resource_path===type||
    type==='script:'+s.resource_path)??null
}
export function keyScript(value:object,scripts?:Scripts){return scriptFor(key(value),scripts)}
export function valueScript(value:object,scripts?:Scripts){return scriptFor(element(value),scripts)}
export function keyClassName(v:object,scripts?:Scripts){
  return keyScript(v,scripts)?.get_instance_base_type()??className(key(v))
}
export function valueBuiltin(v:object){return builtin(element(v))}
export function valueClassName(v:object,scripts?:Scripts){
  return valueScript(v,scripts)?.get_instance_base_type()??className(element(v))
}
export function isTypedKey(v:object){return keyBuiltin(v)!==0}
export function isTypedValue(v:object){return valueBuiltin(v)!==0}
export function sameTypedKey(v:object,b:object){return key(v)===key(b)}
export function sameTypedValue(v:object,b:object){return element(v)===element(b)}
export function collectionReadOnly(v:object){return Object.isFrozen(v)}
export function freezeCollection(v:object){
  if(Object.isFrozen(v))return
  if('entries' in v&&v.entries instanceof Map)freezeCollection(v.entries)
  if(v instanceof Map){
    const reject=()=>{throw TypeError('Cannot modify a read-only Dictionary')}
    Object.defineProperties(v,{set:{value:reject},delete:{value:reject},clear:{value:reject}})
  }
  Object.freeze(v)
}
