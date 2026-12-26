// Godot's Object subset. Bound callables have stable identity and are disconnected
// when their receiver dies. No platform or scene dependency lives in this layer.
export const defer = Symbol('defer')
export const dispose = Symbol('dispose')
export const alive = Symbol('alive')
export const signalConnections = Symbol('signalConnections')
// Checking a property before a scene/deferred write must not call its getter.
// User accessors may inspect the tree or emit a signal while being read.
export function isMethodSlot(object:object,name:string){
  for(let target:object|null=object;target&&target!==Object.prototype;target=Object.getPrototypeOf(target)){
    const descriptor=Object.getOwnPropertyDescriptor(target,name)
    if(descriptor)return typeof descriptor.value==='function'
  }
  return false
}
const subscriptions = Symbol('subscriptions')
type Listener = (...args:any[])=>void
declare const GDMINI_SCRIPT_CLASSES:boolean
declare const GDMINI_SCRIPT_SERVICES:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
const receiver = new WeakMap<Listener,GDObject>()
const base = new WeakMap<Listener,Listener>()
const methods = new WeakMap<CoreObject,Map<string,Listener>>()
const metadata = /* @__PURE__ */ new WeakMap<CoreObject,Map<string,unknown>>()
// Some mini-game uploaders reject Unicode property escapes in regex literals.
// Keep ASCII keys usable even on hosts without Unicode property support.
let unicodeKey:RegExp|undefined
function validMetadataKey(name:string){
  if(/^[A-Za-z_]\w*$/.test(name))return true
  if(!unicodeKey){
    try{unicodeKey=new RegExp('^[_\\p{ID_Start}][_\\p{ID_Continue}]*$','u')}
    catch{return false}
  }
  return unicodeKey.test(name)
}
const identities= /* @__PURE__ */ new WeakMap<ServiceObject,number>()
let lastIdentity=0
type ScriptDefinition=GDObject & {
  get_global_name():string
  cloneStorage(value:GDObject):GDObject
}
const attachedScripts= /* @__PURE__ */ new WeakMap<Function,ScriptDefinition>()
export function attachScript(target:new()=>GDObject,script:ScriptDefinition){
  if(attachedScripts.has(target))throw Error('Duplicate script definition')
  attachedScripts.set(target,script)
}

class CoreObject {
  [alive] = true;
  readonly [subscriptions] = new Set<()=>void>();
  [defer](_action:()=>void):void { throw Error('No message queue') }
  [dispose](){
    if(!this[alive])return
    this[alive]=false
    for(const remove of this[subscriptions])remove()
    this[subscriptions].clear()
    methods.delete(this)
    if(typeof GDMINI_SCRIPT_CLASSES==='undefined'||GDMINI_SCRIPT_CLASSES)metadata.delete(this)
  }
  call_deferred(this:GDObject,name:string,...args:unknown[]){
    const fn=methodCallable(this,name)
    this[defer](()=>{if(this[alive])fn(...args)})
    return null
  }
}

// Emit only the class layers selected by the module plan. In an unbundled
// runtime all layers remain available to direct TS users.
class ScriptObject extends CoreObject {
  get_script(){return attachedScripts.get(this.constructor)??null}
  set_meta(name:string,value:unknown){
    if(typeof name!=='string'||!validMetadataKey(name))throw TypeError('Invalid metadata key')
    if(value==null){this.remove_meta(name);return}
    let values=metadata.get(this)
    if(!values){values=new Map();metadata.set(this,values)}
    values.set(name,value)
  }
  get_meta(name:string,fallback:unknown=null){
    const values=metadata.get(this)
    if(values?.has(name))return values.get(name)
    if(fallback==null)throw Error('Missing metadata '+name)
    return fallback
  }
  has_meta(name:string){return metadata.get(this)?.has(name)??false}
  remove_meta(name:string){metadata.get(this)?.delete(name)}
  get_meta_list(){return Array.from(metadata.get(this)?.keys()??[])}
}
const ScriptBase=(typeof GDMINI_SCRIPT_CLASSES==='undefined'||GDMINI_SCRIPT_CLASSES?
  ScriptObject:CoreObject) as typeof ScriptObject
class ServiceObject extends ScriptBase {
  // Projects with active translation catalogs are rejected at link time.
  tr(message:string,_context=''){return message}
  readonly property_list_changed=new Signal(this as GDObject)
  notify_property_list_changed(){this.property_list_changed.emit()}
  get_instance_id(){
    let id=identities.get(this)
    if(id===undefined){id=++lastIdentity;identities.set(this,id)}
    return id
  }
  has_method(name:string):boolean {
    if(name==='constructor'||name in Object.prototype)return false
    return isMethodSlot(Object.getPrototypeOf(this),name)
  }
  connect(name:string,fn:Listener,flags=0){
    const signal=Reflect.get(this,name)
    if(!(signal instanceof Signal))throw Error('Missing signal '+name)
    return signal.connect(fn,flags)
  }
  emit_signal(name:string,...args:unknown[]){
    const signal=Reflect.get(this,name)
    if(!(signal instanceof Signal))throw Error('Missing signal '+name)
    signal.emit(...args)
    return 0
  }
  set_deferred(name:string,value:unknown){
    if(name in Object.prototype||name==='prototype'||!(name in this)||isMethodSlot(this,name))
      throw Error('Invalid deferred property '+name)
    this[defer](()=>{
      if(this[alive]&&!Reflect.set(this,name,value))throw Error('Cannot assign '+name)
    })
  }
}
const ServiceBase=(typeof GDMINI_SCRIPT_SERVICES==='undefined'||GDMINI_SCRIPT_SERVICES?
  ServiceObject:ScriptBase) as typeof ServiceObject
export class GDObject extends ServiceBase {}

// JS reachability owns the lifetime. No synthetic reference count is exposed.
export class RefCounted extends GDObject {}

export function is_instance_valid(value:unknown):value is GDObject {
  return value instanceof GDObject && value[alive]
}

// Internal lifetime observer. The existing subscription set is also cleared by
// dispose(), including for detached nodes, without polling or patching free().
export function watchDispose(owner:GDObject,fn:()=>void){
  if(owner[alive])owner[subscriptions].add(fn)
  else fn()
}

export function callableValid(fn:Listener){
  if(typeof fn!=='function')return false
  const target=receiver.get(fn)
  return !target||target[alive]
}

// A lambda may outlive the script when it captures no self. A bind/unbind
// wrapper inherits its original callable's lifetime and signal slot identity.
export function trackCallable<T extends Listener>(fn:T,owner:GDObject|null,source?:Listener):T {
  const target=source?receiver.get(source):owner
  if(target)receiver.set(fn,target)
  if(source)base.set(fn,base.get(source)??source)
  return fn
}

export function callableReceiver(fn:Listener){return receiver.get(fn)}

export function methodCallable(object:GDObject,name:string):Listener {
  if(!object[alive]||name==='constructor'||name in Object.prototype)
    throw Error('Invalid method '+name)
  let cache=methods.get(object)
  if(!cache){cache=new Map();methods.set(object,cache)}
  const existing=cache.get(name)
  if(existing)return existing
  const f=Reflect.get(object,name)
  if(typeof f!=='function')throw Error('Missing method '+name)
  const bound:Listener=f.bind(object)
  receiver.set(bound,object);cache.set(name,bound)
  return bound
}

export const CONNECT_DEFERRED=1
export const CONNECT_PERSIST=2
export const CONNECT_ONE_SHOT=4

export const signalOwner=Symbol('signalOwner')
const liveSlots=/* @__PURE__ */new WeakMap<object,ReadonlyMap<Listener,{fn:Listener,flags:number}>>()
const wrappers=/* @__PURE__ */new WeakMap<Listener,(replacement:Listener)=>Listener>()
export function recordWrapper(fn:Listener,source:Listener,wrap:(replacement:Listener)=>Listener){
  const previous=wrappers.get(source)
  wrappers.set(fn,previous?replacement=>wrap(previous(replacement)):wrap)
}

// Read live slots at duplication time so a disconnected or consumed one-shot
// connection cannot be resurrected from the serialized scene descriptor.
export function duplicateSignals(source:GDObject,copy:GDObject,resolve:(o:GDObject)=>GDObject|undefined,commit:(()=>void)[]){
  for(const name of Object.keys(source)){
    const signal=Object.getOwnPropertyDescriptor(source,name)?.value
    if(!(signal instanceof Signal)||signal[signalOwner]()!==source)continue
    const slots=liveSlots.get(signal)
    if(!slots)continue
    for(const [key,{fn,flags}] of slots){
      if(!(flags&CONNECT_PERSIST))continue
      const old=receiver.get(fn)
      if(!old)continue
      const target=resolve(old)
      if(!target)continue
      const entry=Array.from(methods.get(old)??[]).find(([,method])=>method===key)
      const destination=Reflect.get(copy,name)
      const wrap=wrappers.get(fn)
      if(!entry||!(destination instanceof Signal)||fn!==key&&!wrap)
        throw Error('NODE_DUPLICATE_CALLABLE: expected a linked method for '+name)
      const method=methodCallable(target,entry[0])
      if(!destination.is_connected(method)){
        const listener=wrap?wrap(method):method
        commit.push(()=>destination.connect(listener,flags))
      }
    }
  }
}
export class Signal<A extends unknown[]=[]> {
  #listeners = new Map<Listener,{fn:(...args:A)=>void,flags:number,remove:()=>void}>()
  constructor(private readonly owner?:GDObject){}
  [signalOwner](){return this.owner??null}
  connect(fn:(...args:A)=>void,flags=0){
    if(typeof fn!=='function'||this.is_connected(fn))throw Error('Invalid or duplicate connection')
    if(!Number.isInteger(flags)||flags<0||flags>7)throw Error('Unsupported connection flags')
    if((flags&CONNECT_DEFERRED)&&!this.owner)throw Error('Deferred signal needs an owner')
    const target=receiver.get(fn)
    if((this.owner&&!this.owner[alive])||(target&&!target[alive]))throw Error('Disposed receiver or sender')
    const key=base.get(fn)??fn
    const remove=()=>{
      this.#listeners.delete(key)
      this.owner?.[subscriptions].delete(remove)
      target?.[subscriptions].delete(remove)
    }
    this.#listeners.set(key,{fn,flags,remove})
    if((typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)&&flags&CONNECT_PERSIST)
      liveSlots.set(this,this.#listeners)
    this.owner?.[subscriptions].add(remove)
    target?.[subscriptions].add(remove)
    return 0
  }
  disconnect(fn:(...args:A)=>void){this.#listeners.get(base.get(fn)??fn)?.remove()}
  is_connected(fn:(...args:A)=>void){return this.#listeners.has(base.get(fn)??fn)}
  [signalConnections](){return Array.from(this.#listeners.values(),({fn,flags})=>({fn,flags}))}
  emit(...args:A){
    // 4.8 removes every one-shot connection BEFORE the first recursive callback.
    const snapshot=Array.from(this.#listeners)
    for(const [,entry] of snapshot)if(entry.flags&CONNECT_ONE_SHOT)entry.remove()
    for(const [,entry] of snapshot){
      const fn=entry.fn
      const target=receiver.get(fn)
      if(entry.flags&CONNECT_DEFERRED){
        this.owner![defer](()=>{if(!target||target[alive])fn(...args)})
      }else if(!target||target[alive])fn(...args)
    }
  }
}

// Only class identities selected at link time can receive cross-script accesses.
// A missing field must fail before JS can silently create it on a different node.
export function scriptReceiver(value:unknown,classes:readonly (new()=>GDObject)[],member:string){
  if(!is_instance_valid(value)||!classes.some(cls=>value instanceof cls))
    throw TypeError('Missing script member '+member)
  return value
}
