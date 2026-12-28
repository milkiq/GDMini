import {colorField,colorUpdate} from './color-math.js'
import {collectionTag,typeNames} from './collection-tags.js'
import {Color,Quaternion,Rect2,Rect2i,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i} from './value.js'

// Only native game properties and fields recorded by the compiler participate.
// A path must never expose callbacks, JavaScript internals or host services.
export const missingField=/* @__PURE__ */ Symbol('missingField')
const scripts=/* @__PURE__ */ new WeakMap<object,ReadonlySet<string>>()
export function rememberFields(prototype:object,fields:ReadonlySet<string>){scripts.set(prototype,fields)}
function linked(owner:object,key:string){
  for(let p=Object.getPrototypeOf(owner);p&&p!==Object.prototype;p=Object.getPrototypeOf(p))
    if(scripts.get(p)?.has(key))return true
  return false
}
const native=/* @__PURE__ */ new Set([
  'name','process_mode','process_priority','process_physics_priority','visible','position','global_position',
  'rotation','rotation_degrees','global_rotation','scale','skew','transform','global_transform',
  'modulate','self_modulate','z_index','visibility_layer','z_as_relative','light_mask','texture_filter','texture_repeat','canvas_item_default_texture_repeat',
  'material','texture','texture_normal','texture_pressed','texture_hover','texture_disabled','texture_focused',
  'region_rect','region_enabled','flip_h','flip_v','offset','centered','hframes','vframes','frame','frame_coords',
  'sprite_frames','animation','speed_scale','autoplay','shape','size','radius','height','width','points','polygon',
  'color','default_color','default_width','fill','fill_mode','gradient','curve','font','font_size','label_settings',
  'theme','theme_type_variation','custom_minimum_size','pivot_offset','mouse_filter','disabled','text','value',
  'min_value','max_value','step','button_pressed','min_size','max_size','paused','wait_time','one_shot',
  'stream','volume_db','pitch_scale','bus','mix_rate','velocity','linear_velocity','angular_velocity','gravity_scale',
  'collision_layer','collision_mask','monitoring','monitorable','mass','friction','bounce','physics_material_override',
  'zoom','enabled','blend_mode','light_mode','shader','albedo_color','albedo_texture','mesh','material_override',
  'resource_name','resource_path','scene_file_path','unique_name_in_owner','position_smoothing_enabled'
])
function safe(key:string){return !!key&&!key.startsWith('$')&&key!=='prototype'&&!(key in Object.prototype)}
export function readField(owner:object,key:string):unknown{
  if(!safe(key))return missingField
  if(key==='script'){
    const target=owner as {get_script?:()=>unknown}
    return target.get_script?.()??null
  }
  if(!(native.has(key)||linked(owner,key))||!(key in owner))return missingField
  const v=Reflect.get(owner,key)
  return typeof v==='function'?missingField:v??null
}

type ObjectTest=(value:unknown)=>value is object
type Value=Vector2|Vector2i|Vector3|Vector3i|Vector4|Vector4i|Quaternion|Color
function components(v:unknown){
  if(v instanceof Color)return 'rgba'
  if(v instanceof Vector2||v instanceof Vector2i)return 'xy'
  if(v instanceof Vector3||v instanceof Vector3i)return 'xyz'
  if(v instanceof Vector4||v instanceof Vector4i||v instanceof Quaternion)return 'xyzw'
  return ''
}
function dictionary(v:unknown){
  if(v instanceof Map)return v
  if(v&&typeof v==='object'&&'entries' in v&&v.entries instanceof Map)return v.entries
}
function colorChannel(key:string):key is Parameters<typeof colorField>[1]{
  return key==='h'||key==='s'||key==='v'||key==='r8'||key==='g8'||key==='b8'||key==='a8'
}
function read(owner:unknown,key:string,object:ObjectTest):unknown{
  if(!key)return missingField
  if(owner instanceof Color&&colorChannel(key))return colorField(owner,key)
  if(object(owner))return readField(owner,key)
  if(owner instanceof Rect2||owner instanceof Rect2i){
    if(key==='position'||key==='size'||key==='end')return owner[key]
  }
  if(key.length===1&&components(owner).includes(key))return Reflect.get(owner as object,key)
  const entries=dictionary(owner)
  return entries?.has(key)?entries.get(key):missingField
}
function names(path:string){
  if(!path||path.includes('::'))return ['']
  return path.slice(path.startsWith(':')?1:0,path.endsWith(':')?-1:undefined).split(':')
}
export function getIndexed(owner:object,path:string,object:ObjectTest){
  let current:unknown=owner
  for(const key of names(path)){
    current=read(current,key,object)
    if(current===missingField)return null
  }
  return current
}
function component(v:Value,key:string,value:number){
  const a=components(v).split('').map(k=>k===key?value:Reflect.get(v,k))
  if(v instanceof Color)return new Color(...a)
  if(v instanceof Vector2)return new Vector2(...a)
  if(v instanceof Vector2i)return new Vector2i(...a)
  if(v instanceof Vector3)return new Vector3(...a)
  if(v instanceof Vector3i)return new Vector3i(...a)
  if(v instanceof Vector4)return new Vector4(...a)
  if(v instanceof Vector4i)return new Vector4i(...a)
  return new Quaternion(...a)
}

export function setIndexed(target:object,path:string,value:unknown,object:ObjectTest){
  const parts=names(path)
  if(parts.length>64)return
  function replace(owner:unknown,i:number):unknown{
    const key=parts[i]
    if(object(owner)&&(key==='resource_path'||key==='script'))return missingField
    const old=read(owner,key,object)
    if(old===missingField){
      // set_named inserts the final StringName into a dictionary. It never
      // synthesizes an intermediate object or bypasses a typed key contract.
      if(!key||i+1!==parts.length||object(owner))return missingField
      const map=dictionary(owner)
      if(!map)return missingField
      const [keyType,valueType]=typeNames(collectionTag(owner as object))
      if(keyType&&keyType!=='Variant'&&keyType!=='String'&&keyType!=='StringName')return missingField
      if(valueType&&valueType!=='Variant')return missingField
      map.set(key,value)
      return owner
    }
    const next=i+1===parts.length?value:replace(old,i+1)
    if(next===missingField)return missingField
    if(object(owner)){
      if(old!=null&&typeof old!=='object'&&typeof next!==typeof old)return missingField
      if(!Reflect.set(owner,key,next))return missingField
      return owner
    }
    const map=dictionary(owner)
    if(map){map.set(key,next);return owner}
    if(owner instanceof Rect2&&next instanceof Vector2){
      if(key==='position')return new Rect2(next,owner.size)
      return new Rect2(owner.position,key==='end'?next.minus(owner.position):next)
    }
    if(owner instanceof Rect2i&&next instanceof Vector2i){
      if(key==='position')return new Rect2i(next,owner.size)
      const size=key==='end'?new Vector2i(next.x-owner.position.x,next.y-owner.position.y):next
      return new Rect2i(owner.position,size)
    }
    if(owner instanceof Color&&colorChannel(key)&&typeof next==='number')return colorUpdate(owner,key,next)
    if(components(owner)&&typeof next==='number')return component(owner as Value,key,next)
    return missingField
  }
  replace(target,0)
}
