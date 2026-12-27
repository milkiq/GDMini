import {alive,GDObject} from './object.js'
import {rememberFields} from './indexed-property.js'
declare const GDMINI_INDEXED_PROPERTY:boolean

// Group names may come from gameplay data. The target surface is the union
// of intentionally enabled native operations and each linked script's own
// declarations. Never look arbitrary member names up on a host object.
interface LocalMembers {methods:Set<string>;fields:Set<string>}
const members=/* @__PURE__ */ new WeakMap<object,LocalMembers>()
export function registerGroupMembers(prototype:object,methods:string[],fields:string[]){
  const known=new Set(fields)
  members.set(prototype,{methods:new Set(methods),fields:known})
  if(typeof GDMINI_INDEXED_PROPERTY==='undefined'||GDMINI_INDEXED_PROPERTY)rememberFields(prototype,known)
}
function declared(object:GDObject,name:string,field:boolean){
  for(let p=Object.getPrototypeOf(object);p;p=Object.getPrototypeOf(p)){
    const spec=members.get(p)
    if(spec&&(field?spec.fields:spec.methods).has(name))return true
  }
  return false
}

const nativeMethods=/* @__PURE__ */ new Set([
  'queue_free','request_ready','set_name','add_to_group','remove_from_group',
  'set_process','set_process_mode','set_physics_process','set_process_input','set_process_unhandled_input',
  'set_process_priority','set_physics_process_priority','show','hide','set_visible','queue_redraw',
  'set_position','set_global_position','set_rotation','set_scale','set_modulate',
  'play','stop','pause','set_paused','set_disabled','set_pressed','grab_focus','release_focus'
])
const nativeProperties=/* @__PURE__ */ new Set([
  'name','process_mode','process_priority','process_physics_priority','visible','modulate',
  'self_modulate','position','global_position','rotation','rotation_degrees','scale','z_index',
  'disabled','button_pressed','text','value','paused','speed_scale','volume_db','pitch_scale'
])
export function invokeGroupMember(node:GDObject,field:boolean,key:string,args:unknown[]){
  if(!node[alive]||typeof key!=='string'||key in Object.prototype||key==='prototype'||key.startsWith('@'))return
  if(!declared(node,key,field)&&!(field?nativeProperties:nativeMethods).has(key))return
  if(field){
    if(key in node)Reflect.set(node,key,args[0])
  }else{
    const method=Reflect.get(node,key)
    if(typeof method==='function')method.apply(node,args)
  }
}
