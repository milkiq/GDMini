// Godot's Object subset. Bound callables have stable identity and are disconnected
// when their receiver dies. No platform or scene dependency lives in this layer.
export const defer = Symbol('defer')
export const dispose = Symbol('dispose')
import {getIndexed,setIndexed} from './indexed-property.js'
import {declaresSignal,describeSignals,methodArgumentCount,userSignalSpec,type SignalSpec} from './member-info.js'
declare const GDMINI_DECLARED_SIGNALS:boolean
declare const GDMINI_USER_SIGNALS:boolean
declare const GDMINI_SIGNAL_LIST:boolean
declare const GDMINI_METHOD_COUNTS:boolean
const userSignals=typeof GDMINI_USER_SIGNALS==='undefined'||GDMINI_USER_SIGNALS
const customSignals=/* @__PURE__ */ new WeakMap<object,Map<string,{signal:Signal<any[]>,spec:SignalSpec}>>()
const customNames=/* @__PURE__ */ new WeakMap<object,string>()
const dropConnections=/* @__PURE__ */ Symbol('dropConnections')
declare const GDMINI_INDEXED_PROPERTY:boolean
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
declare const GDMINI_TRANSLATION:boolean
declare const GDMINI_TRANSLATION_DOMAINS:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
declare const GDMINI_SIGNAL_INFO:boolean
declare const GDMINI_CALLABLE_INFO:boolean
const incoming=/* @__PURE__ */new WeakMap<GDObject,Set<Connection>>()
const blocked=/* @__PURE__ */new WeakSet<GDObject>()
type Connection={signal:Signal<any[]>,fn:Listener,flags:number}
function info({signal,fn,flags}:Connection){
  return new Map<string,unknown>([['signal',signal],['callable',fn],['flags',flags]])
}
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
const identities= /* @__PURE__ */ new WeakMap<object,number>()
let lastIdentity=0
type ScriptDefinition=GDObject & {
  get_global_name():string
  cloneStorage(value:GDObject,map?:(value:unknown)=>unknown,remember?:(copy:object)=>void):GDObject
}
const attachedScripts= /* @__PURE__ */ new WeakMap<Function,ScriptDefinition>()
export function attachScript(target:new()=>GDObject,script:ScriptDefinition){
  if(attachedScripts.has(target))throw Error('Duplicate script definition')
  attachedScripts.set(target,script)
}

// Constructor names disappear during minification. Bind only prototypes the
// exporter actually references, with the complete Godot base-class chain.
const nativeTypes=/* @__PURE__ */ new WeakMap<object,readonly string[]>()
export function registerNativeTypes(entries:readonly (readonly [Function,readonly string[]])[]){
  for(const [ctor,types] of entries)if(ctor.prototype)nativeTypes.set(ctor.prototype,types)
}
function nativeTypesOf(object:object){
  for(let proto=Object.getPrototypeOf(object);proto;proto=Object.getPrototypeOf(proto)){
    const types=nativeTypes.get(proto)
    if(types)return types
  }
  return undefined
}
export const matchesClass=/* @__PURE__ */ Symbol('matchesClass')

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
export const translator=/* @__PURE__ */Symbol('translator')
export interface TranslationSource {
  get_or_add_domain?(name:string):TranslationSource
  translate(message:string,context?:string):string
  translate_plural(message:string,plural:string,n:number,context?:string):string
  onChanged?:()=>void
}
class DomainObject extends ScriptBase {
  #domainName=''
  set_translation_domain(name:string){this.#domainName=name}
  get_translation_domain():string{return this.#domainName}
}
const DomainBase=(typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS?
  DomainObject:ScriptBase) as typeof DomainObject
class LocalizedObject extends DomainBase {
  declare [translator]?:TranslationSource
  #enabled=true
  set_message_translation(enabled:boolean){this.#enabled=enabled}
  can_translate_messages(){return this.#enabled}
  tr(message:string,context='',service=this[translator]){
    if(!this.#enabled||!service)return message
    if(typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS)
      service=service.get_or_add_domain?.(this.get_translation_domain())??service
    return service.translate(message,context)
  }
  tr_n(message:string,plural:string,n:number,context='',service=this[translator]){
    if(!this.#enabled||!service)return n===1?message:plural
    if(typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS)
      service=service.get_or_add_domain?.(this.get_translation_domain())??service
    return service.translate_plural(message,plural,n,context)
  }
}
const LocaleBase=(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION?LocalizedObject:ScriptBase) as typeof LocalizedObject
// A computed symbol key otherwise keeps this class in service-free bundles.
const ServiceObject=/* @__PURE__ */ (()=>class ServiceObject extends LocaleBase {
  get_class(){return nativeTypesOf(this)?.[0]??this.constructor.name}
  notification(what:number,reversed=false){
    const stack:((what:number)=>void)[]=[]
    for(let p=Object.getPrototypeOf(this);p;p=Object.getPrototypeOf(p)){
      const fn=Object.getOwnPropertyDescriptor(p,'_notification')?.value
      if(typeof fn==='function')stack.push(fn)
    }
    if(!reversed)stack.reverse()
    for(const fn of stack)fn.call(this,what)
  }
  [matchesClass](name:string):boolean{
    if(nativeTypesOf(this)?.includes(name)||this.get_class()===name)return true
    for(let proto=Object.getPrototypeOf(this);proto;proto=Object.getPrototypeOf(proto)){
      const script=attachedScripts.get(proto.constructor) as (ScriptDefinition&{resource_path?:string})|undefined
      if(script&&(script.get_global_name()===name||script.resource_path===name))return true
    }
    return false
  }
  readonly property_list_changed=new Signal(this as unknown as GDObject)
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
    return connectNamed(byName(this as unknown as GDObject,name),fn,flags)
  }
  emit_signal(name:string,...args:unknown[]){
    const signal=byName(this as unknown as GDObject,name)
    if(!signal)return 2
    if((typeof GDMINI_SIGNAL_INFO==='undefined'||GDMINI_SIGNAL_INFO)&&blocked.has(this as unknown as GDObject))return 28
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
})()
const ServiceBase=(typeof GDMINI_SCRIPT_SERVICES==='undefined'||GDMINI_SCRIPT_SERVICES?
  ServiceObject:LocaleBase) as typeof ServiceObject
function byName(owner:GDObject,name:string){
  if(typeof name!=='string')return null
  const custom=userSignals&&customSignals.get(owner)?.get(name)
  if(custom)return custom.signal
  const signal=Object.getOwnPropertyDescriptor(owner,name)?.value
  return signal instanceof Signal&&signal[signalOwner]()===owner?signal:null
}
function connectNamed(signal:Signal<any[]>|null|undefined,fn:Listener,flags=0){
  if(!signal||typeof fn!=='function'||(!(flags&CONNECT_REFERENCE_COUNTED)&&signal.is_connected(fn)))return 31
  return signal.connect(fn,flags)
}
function isLinkedObject(value:unknown):value is object{return value instanceof GDObject}
class IndexedObject extends ServiceBase {
  get_indexed(path:string){return getIndexed(this,path,isLinkedObject)}
  set_indexed(path:string,value:unknown){setIndexed(this,path,value,isLinkedObject)}
}
const IndexedBase=(typeof GDMINI_INDEXED_PROPERTY==='undefined'||GDMINI_INDEXED_PROPERTY?
  IndexedObject:ServiceBase) as typeof IndexedObject
class CountObject extends IndexedBase {
  get_method_argument_count(name:string){return methodArgumentCount(this,name)}
}
const CountBase=(typeof GDMINI_METHOD_COUNTS==='undefined'||GDMINI_METHOD_COUNTS?CountObject:IndexedBase) as typeof CountObject

class DeclaredObject extends CountBase {
  has_signal(name:string){
    if(typeof name!=='string')return false
    if(userSignals&&customSignals.get(this)?.has(name))return true
    const own=Object.getOwnPropertyDescriptor(this,name)?.value
    return own instanceof Signal&&own[signalOwner]()===(this as object)||declaresSignal(this,name)
  }
}
const DeclaredBase=(typeof GDMINI_DECLARED_SIGNALS==='undefined'||GDMINI_DECLARED_SIGNALS?
  DeclaredObject:CountBase) as typeof DeclaredObject

class ListedObject extends DeclaredBase {
  get_signal_list(wrap?:(entries:Map<string,unknown>)=>unknown){
    const signals=userSignals?customSignals.get(this):undefined
    return describeSignals(this,signals?[...signals.values()].map(row=>row.spec):[],wrap)
  }
}
const ListedBase=(typeof GDMINI_SIGNAL_LIST==='undefined'||GDMINI_SIGNAL_LIST?ListedObject:DeclaredBase) as typeof ListedObject

// Runtime declarations live in a separate namespace. They never install a
// field on a game object or perform a computed lookup on a host prototype.
class CustomSignalObject extends ListedBase {
  add_user_signal(name:string,args:unknown[]=[]){
    if(typeof name!=='string'||!name||this.has_signal(name)||!Array.isArray(args))return
    const table=customSignals.get(this)??new Map()
    const signal=new Signal<any[]>(this as unknown as GDObject)
    table.set(name,{signal,spec:userSignalSpec(name,args)})
    customNames.set(signal,name)
    customSignals.set(this,table)
  }
  has_user_signal(name:string){return customSignals.get(this)?.has(name)??false}
  remove_user_signal(name:string){
    const table=customSignals.get(this)
    const entry=table?.get(name)
    if(!entry)return
    entry.signal[dropConnections]()
    table!.delete(name)
  }
}
const CustomSignalBase=(typeof GDMINI_USER_SIGNALS==='undefined'||GDMINI_USER_SIGNALS?
  CustomSignalObject:ListedBase) as typeof CustomSignalObject
class SignalServices extends CustomSignalBase {
  disconnect(name:string,fn:Listener){byName(this,name)?.disconnect(fn)}
  is_connected(name:string,fn:Listener){return byName(this,name)?.is_connected(fn)??false}
  has_connections(name:string){return signalHasConnections(byName(this,name))}
  get_signal_connection_list(name:string){return signalConnectionsList(byName(this,name))}
  get_incoming_connections(){return Array.from(incoming.get(this)??[],info)}
  set_block_signals(enable:boolean){if(enable)blocked.add(this);else blocked.delete(this)}
  is_blocking_signals(){return blocked.has(this)}
}
const ObjectBase=(typeof GDMINI_SIGNAL_INFO==='undefined'||GDMINI_SIGNAL_INFO?
  SignalServices:CustomSignalBase) as typeof SignalServices
export class GDObject extends ObjectBase {}

// JS reachability owns the lifetime. No synthetic reference count is exposed.
export class RefCounted extends GDObject {}

export function is_instance_valid(value:unknown):value is GDObject {
  return value instanceof GDObject && value[alive]
}

// WeakRef is optional on older mini-game engines. In those engines a
// retained target is still invalidated immediately by explicit disposal.
declare const WeakRef: undefined | (new(target:GDObject)=>{deref():GDObject|undefined})
function reference(value:GDObject):()=>GDObject|undefined {
  if(typeof WeakRef==='undefined')return ()=>value
  const ref=new WeakRef(value)
  return ref.deref.bind(ref)
}
export class GDWeakReference extends RefCounted {
  readonly #read?:()=>GDObject|undefined
  constructor(value?:GDObject|null){super();if(value)this.#read=reference(value)}
  get_ref(){
    const value=this.#read?.()
    return is_instance_valid(value)?value:null
  }
}
export {GDWeakReference as WeakRef}
export function weakref(value:GDObject|null){
  if(value!=null&&!(value instanceof GDObject))throw TypeError('Expected an Object')
  return new GDWeakReference(value)
}

// One ID table per exported game. An ID from a sibling instance must never
// be usable to obtain an object, even when the two share an engine bundle.
export class InstanceScope {
  readonly #objects=new Map<number,()=>GDObject|undefined>()
  remember(value:GDObject){
    const id=value.get_instance_id()
    this.set(id,value)
    return id
  }
  set(id:number,value:GDObject){
    if(!value[alive]||this.#objects.has(id))return
    this.#objects.set(id,reference(value))
    watchDispose(value,()=>this.delete(id))
  }
  delete(id:number){return this.#objects.delete(id)}
  get(id:number){
    const value=this.#objects.get(id)?.()
    if(value?.[alive])return value
    this.#objects.delete(id)
    return undefined
  }
  instance_from_id(id:number){return this.get(id)??null}
  is_instance_id_valid(id:number){return !!this.get(id)}
}

// Internal lifetime observer. The existing subscription set is also cleared by
// dispose(), including for detached nodes, without polling or patching free().
export function watchDispose(owner:GDObject,fn:()=>void){
  if(owner[alive])owner[subscriptions].add(fn)
  else fn()
}

// An empty Callable and Signal are falsy values of their own Variant
// types. Using null here loses equality and typeof inside untyped arrays.
export function emptyCallable():never{throw TypeError('Invalid Callable')}
export function callableValid(fn:Listener){
  if(typeof fn!=='function'||fn===emptyCallable)return false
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
const methodNames=/* @__PURE__ */new WeakMap<Listener,string>()
export function nameCallable<T extends Listener>(fn:T,name:string){
  if(typeof GDMINI_CALLABLE_INFO==='undefined'||GDMINI_CALLABLE_INFO)methodNames.set(fn,name)
  return fn
}
export function callableName(fn:Listener|null){return fn&&fn!==emptyCallable?(methodNames.get(fn)??methodNames.get(base.get(fn)??fn)??'<anonymous lambda>'):''}
export function callableIsStandard(fn:Listener|null){return !!fn&&!!receiver.get(fn)&&!base.has(fn)&&
  methods.get(receiver.get(fn)!)?.get(callableName(fn))===fn}
export function callableMethodName(fn:Listener){
  const method=base.get(fn)??fn
  return callableIsStandard(method)?callableName(method):''
}
export function callableIsCustom(fn:Listener|null){return !!fn&&fn!==emptyCallable&&!callableIsStandard(fn)}
export function callableIsNull(fn:Listener|null){return fn==null||fn===emptyCallable}
export function callableObject(fn:Listener|null){
  const target=fn?receiver.get(fn):null
  return target?.[alive]?target:null
}
export function callableObjectId(fn:Listener|null,scope?:InstanceScope){
  const obj=fn?receiver.get(fn):null
  return obj?(scope?scope.remember(obj):obj.get_instance_id()):0
}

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
  nameCallable(bound,name);receiver.set(bound,object);cache.set(name,bound)
  return bound
}

// Node.replace_by transfers only persistent connections whose target is a
// named method on the old node. Ordinary script connections remain intact.
export function replaceSignalTarget(before:GDObject,after:GDObject){
  const old=methods.get(before)
  if(!old)return
  for(const {signal,fn,flags} of Array.from(incoming.get(before)??[])){
    if(!(flags&CONNECT_PERSIST))continue
    const entry=Array.from(old).find(([,method])=>method===(base.get(fn)??fn))
    if(!entry)continue
    signal.disconnect(fn)
    if(!after.has_method(entry[0]))continue
    const method=methodCallable(after,entry[0])
    if(!signal.is_connected(method))signal.connect(wrappers.get(fn)?.(method)??method,flags)
  }
}

export const CONNECT_DEFERRED=1
export const CONNECT_PERSIST=2
export const CONNECT_ONE_SHOT=4
export const CONNECT_REFERENCE_COUNTED=8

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
  #listeners = new Map<Listener,{fn:(...args:A)=>void,flags:number,refs:number,remove:()=>void}>()
  constructor(private readonly owner?:GDObject){}
  [signalOwner](){return this.owner??null}
  [dropConnections](){for(const entry of this.#listeners.values())entry.remove()}
  connect(fn:(...args:A)=>void,flags=0){
    if(typeof fn!=='function')throw Error('Invalid or duplicate connection')
    if(!Number.isInteger(flags)||flags<0||flags>15)throw Error('Unsupported connection flags')
    if((flags&CONNECT_DEFERRED)&&!this.owner)throw Error('Deferred signal needs an owner')
    const target=receiver.get(fn)
    if((this.owner&&!this.owner[alive])||(target&&!target[alive]))throw Error('Disposed receiver or sender')
    const key=base.get(fn)??fn
    const current=this.#listeners.get(key)
    if(current){
      if(!(flags&CONNECT_REFERENCE_COUNTED))throw Error('Invalid or duplicate connection')
      current.refs++
      return 0
    }
    let link:Connection|undefined
    if((typeof GDMINI_SIGNAL_INFO==='undefined'||GDMINI_SIGNAL_INFO)&&target){
      const links=incoming.get(target)??new Set<Connection>()
      links.add(link={signal:this,fn,flags})
      incoming.set(target,links)
    }
    const remove=()=>{
      this.#listeners.delete(key)
      if((typeof GDMINI_SIGNAL_INFO==='undefined'||GDMINI_SIGNAL_INFO)&&link)incoming.get(target!)?.delete(link)
      this.owner?.[subscriptions].delete(remove)
      target?.[subscriptions].delete(remove)
    }
    this.#listeners.set(key,{fn,flags,refs:flags&CONNECT_REFERENCE_COUNTED?1:0,remove})
    if((typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)&&flags&CONNECT_PERSIST)
      liveSlots.set(this,this.#listeners)
    this.owner?.[subscriptions].add(remove)
    target?.[subscriptions].add(remove)
    return 0
  }
  disconnect(fn:(...args:A)=>void){
    const entry=this.#listeners.get(base.get(fn)??fn)
    if(entry&&--entry.refs<=0)entry.remove()
  }
  is_connected(fn:(...args:A)=>void){return this.#listeners.has(base.get(fn)??fn)}
  [signalConnections](){return Array.from(this.#listeners.values(),({fn,flags})=>({fn,flags}))}
  emit(...args:A){
    if((typeof GDMINI_SIGNAL_INFO==='undefined'||GDMINI_SIGNAL_INFO)&&this.owner&&blocked.has(this.owner))return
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

export const emptySignal=/* @__PURE__ */ new Signal()
export function signalObject(signal:Signal<any[]>|null){
  const owner=signal?.[signalOwner]()
  return owner?.[alive]?owner:null
}
export function signalObjectId(signal:Signal<any[]>|null,scope?:InstanceScope){
  const obj=signal?.[signalOwner]()
  return obj?(scope?scope.remember(obj):obj.get_instance_id()):0
}
export function signalIsNull(signal:Signal<any[]>|null){return !signal?.[signalOwner]()}
export function signalName(signal:Signal<any[]>|null){
  if(userSignals&&signal&&customNames.has(signal))return customNames.get(signal)!
  const target=signal?.[signalOwner]()
  if(target)for(const key of Object.keys(target)){
    if(Object.getOwnPropertyDescriptor(target,key)?.value===signal)return key
  }
  return ''
}
export function signalConnectionsList(signal:Signal<any[]>|null){
  if(!signal)return []
  return signal[signalConnections]().map(({fn,flags})=>info({signal,fn,flags}))
}
// Nonliteral operations may address only the signal table created by this
// game. Keep this separate from statically validated native signal paths.
export function userSignalCall(owner:GDObject,operation:string,name:string,...args:any[]){
  const signal=customSignals.get(owner)?.get(name)?.signal
  switch(operation){
    case 'emit_signal':
      if(!signal)return 2
      if(blocked.has(owner))return 28
      signal.emit(...args)
      return 0
    case 'connect':return connectNamed(signal,args[0],args[1])
    case 'disconnect':signal?.disconnect(args[0]);return null
    case 'is_connected':return signal?.is_connected(args[0])??false
    case 'has_connections':return signalHasConnections(signal??null)
    case 'get_signal_connection_list':return signalConnectionsList(signal??null)
    default:throw Error('Unknown signal operation')
  }
}
export function signalHasConnections(signal:Signal<any[]>|null){return !!signal?.[signalConnections]().length}

// Only class identities selected at link time can receive cross-script accesses.
// A missing field must fail before JS can silently create it on a different node.
export function scriptReceiver(value:unknown,classes:readonly (new()=>GDObject)[],member:string){
  if(!is_instance_valid(value)||!classes.some(cls=>value instanceof cls))
    throw TypeError('Missing script member '+member)
  return value
}
