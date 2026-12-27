// GDScript 4.8 resumes a suspended call inside Signal.emit, in connection
// order. A Promise/async function would defer even an immediate result.
import {GDObject,Signal,emptyCallable,alive,defer,CONNECT_ONE_SHOT,trackCallable,callableReceiver,callableValid,methodCallable,signalOwner,recordWrapper,nameCallable} from './object.js'
declare const GDMINI_NODE_DUPLICATE:boolean
declare const GDMINI_CALLABLE_INFO:boolean

class Pending {
  readonly completed:Signal<[unknown]>
  constructor(owner:GDObject|null){this.completed=new Signal(owner??undefined)}
}

export function gdStart(owner:GDObject|null,iterator:Generator<unknown,unknown,unknown>):unknown {
  let pending:Pending|undefined
  function advance(value:unknown):unknown {
    for(;;){
      const step=iterator.next(value)
      if(step.done){
        const result=step.value===undefined?null:step.value
        pending?.completed.emit(result)
        return result
      }
      value=step.value
      if(value instanceof GDObject&&!value[alive])throw Error('Await on a freed object')
      const signal=value instanceof Pending?value.completed:value
      if(!(signal instanceof Signal))continue
      pending??=new Pending(owner)
      // The sender and the receiving script both own this one-shot connection.
      // Disposing either before delivery must not re-enter the generator.
      signal.connect(trackCallable((...args:unknown[])=>{
        advance(args.length===0?null:args.length===1?args[0]:args)
      },owner),CONNECT_ONE_SHOT)
      return pending
    }
  }
  return advance(undefined)
}

type Fn=(...args:any[])=>unknown
const counts=new WeakMap<Fn,number>()
const minimums=new WeakMap<Fn,number>()
// Keep callable identity stable for signal disconnects. Generated methods
// contain the default-argument prologue, so their JS length is the maximum.
export function callableSignature(fn:Fn,total:number,minimum=total){
  if(!Number.isInteger(minimum)||minimum<0||minimum>total)throw TypeError('Invalid Callable arity')
  counts.set(fn,total)
  minimums.set(fn,minimum)
  return fn
}
const emitters= /* @__PURE__ */ new WeakMap<Signal<any[]>,Fn>()
export function signalEmitter(signal:Signal<any[]>,arity:number){
  let fn=emitters.get(signal)
  if(!fn){
    fn=trackCallable((...args:unknown[])=>signal.emit(...args),signal[signalOwner]())
    counts.set(fn,arity)
    emitters.set(signal,fn)
  }
  if(counts.get(fn)!==arity)throw TypeError('Signal arity mismatch')
  return fn
}

// The compiler supplies capture slots before ordinary parameters. Binding a
// snapshot copies value types and retains shared object/array identities.
export function gdLambda(owner:GDObject|null,fn:Fn,...captures:unknown[]):Fn {
  const bound=trackCallable(fn.bind(owner,...captures),owner)
  counts.set(bound,bound.length)
  return bound
}

export function checkedCallable(value:unknown):Fn|null {
  if(value===null||value===emptyCallable)return emptyCallable
  if(typeof value!=='function')throw TypeError('Expected a Callable')
  const fn=value as Fn
  if(!counts.has(fn)&&!callableReceiver(fn))throw TypeError('Unlinked Callable')
  return fn
}
export function gdCount(fn:Fn|null):number {
  if(fn==null||fn===emptyCallable)return 0
  if(!callableValid(fn))throw TypeError('Invalid Callable')
  const count=counts.get(fn)
  if(count!==undefined)return count
  if(!callableReceiver(fn))throw TypeError('Unlinked Callable')
  return fn.length
}

function checkArgs(fn:Fn,args:unknown[]){
  const total=gdCount(fn)
  if(args.length>total||args.length<(minimums.get(fn)??total))throw TypeError('Callable argument count')
}

export function gdCall(fn:Fn,...args:unknown[]):unknown {
  checkArgs(fn,args)
  const result=fn(...args)
  return result===undefined?null:result
}

export function gdCallv(fn:Fn,args:unknown[]):unknown {
  if(!Array.isArray(args))throw TypeError('Callable.callv requires an Array')
  return gdCall(fn,...args)
}

// A Callable field may have been rebound after it was compiled. Never let
// a suspended result escape as a regular Variant and corrupt the caller.
export function immediateCallResult(value:unknown){
  if(value instanceof Pending)throw TypeError('A suspended Callable result must be awaited')
  return value
}

export function gdCallDeferred(owner:GDObject|null,fn:Fn,...args:unknown[]):null {
  checkArgs(fn,args)
  const queue=callableReceiver(fn)??owner
  if(!queue)throw Error('No message queue for Callable')
  queue[defer](()=>{if(callableValid(fn))fn(...args)})
  return null
}

// A bind after an unbind first fills the arguments that would have been
// discarded. Any remaining arguments precede the previous bound values.
const bindings=/* @__PURE__ */new WeakMap<Fn,{tail:unknown[],skip:number}>()
export function recordBound(fn:Fn,source:Fn,added:unknown[],skip=0){
  if(typeof GDMINI_CALLABLE_INFO==='undefined'||GDMINI_CALLABLE_INFO){
    const prev=bindings.get(source)
    const remaining=(prev?.skip??0)-added.length
    bindings.set(fn,{tail:[...added.slice(0,Math.max(0,-remaining)),...prev?.tail??[]],
      skip:Math.max(0,remaining)+skip})
  }
  return fn
}
export function gdBound(fn:Fn){return bindings.get(fn)?.tail.slice()??[]}
export function gdBoundCount(fn:Fn){return bindings.get(fn)?.tail.length??0}
export function gdUnboundCount(fn:Fn){return bindings.get(fn)?.skip??0}
export function gdBindv(fn:Fn,args:unknown[]){
  if(!Array.isArray(args))throw TypeError('Callable.bindv requires an Array')
  return gdBind(fn,...args)
}
export function gdBind(fn:Fn,...tail:unknown[]):Fn {
  const count=gdCount(fn)-tail.length
  if(count<0)throw TypeError('Too many bound arguments')
  const bound=trackCallable((...args:unknown[])=>gdCall(fn,...args,...tail),null,fn)
  if(typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)
    recordWrapper(bound,fn,replacement=>gdBind(replacement,...tail))
  counts.set(bound,count)
  if(minimums.has(fn))minimums.set(bound,Math.max(0,minimums.get(fn)!-tail.length))
  return recordBound(bound,fn,tail)
}

export function gdUnbind(fn:Fn,skip:number):Fn {
  const count=gdCount(fn)+skip
  if(!Number.isSafeInteger(skip)||skip<0)throw TypeError('Invalid unbind count')
  if(!skip)return fn
  const bound=trackCallable((...args:unknown[])=>gdCall(fn,...args.slice(0,args.length-skip)),null,fn)
  if(typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)
    recordWrapper(bound,fn,replacement=>gdUnbind(replacement,skip))
  counts.set(bound,count)
  if(minimums.has(fn))minimums.set(bound,minimums.get(fn)!+skip)
  return recordBound(bound,fn,[],skip)
}

type ScriptClass=abstract new(...args:never[])=>GDObject
type Argument=ScriptClass|string
type Target=readonly [ScriptClass,number,readonly Argument[]]
function accepts(type:Argument,value:unknown){
  if(typeof type==='function')return value===null||value instanceof type
  switch(type){
    case 'Variant':return true
    case 'int':return Number.isSafeInteger(value)
    case 'float':return typeof value==='number'
    case 'String':case 'StringName':return typeof value==='string'
    case 'bool':return typeof value==='boolean'
    case 'Array':return Array.isArray(value)
    case 'Dictionary':return value instanceof Map
    default:return false
  }
}

// Only explicitly declared names and compiled script constructors enter this
// table. No method scanning, JS prototype enumeration or dynamic code loading.
export class MethodScope{
  readonly #entries:Map<string,readonly Target[]>
  readonly #cache=new WeakMap<GDObject,Map<string,Fn>>()
  constructor(entries:readonly (readonly [string,readonly Target[]])[]){
    this.#entries=new Map(entries)
  }
  #resolve(receiver:GDObject,name:string){
    const entries=this.#entries.get(name)
    if(!entries)throw TypeError('Method outside declared scope')
    if(!(receiver instanceof GDObject)||!receiver[alive])throw TypeError('Expected a live Object')
    return entries.find(([type])=>receiver instanceof type)
  }
  has(receiver:GDObject,name:string){return !!this.#resolve(receiver,name)}
  callable(receiver:GDObject,name:string):Fn{
    const target=this.#resolve(receiver,name)
    if(!target)throw TypeError('Method on an incompatible object')
    let methods=this.#cache.get(receiver)
    if(!methods){methods=new Map();this.#cache.set(receiver,methods)}
    const cached=methods.get(name)
    if(cached)return cached
    const original=methodCallable(receiver,name)
    const [,minimum,params]=target
    const checked=trackCallable((...args:unknown[])=>{
      if(!receiver[alive]||args.length<minimum||args.length>params.length||
         args.some((arg,i)=>!accepts(params[i],arg)))throw TypeError('Invalid dynamic method arguments')
      return original(...args)
    },receiver)
    nameCallable(checked,name)
    counts.set(checked,params.length)
    minimums.set(checked,minimum)
    methods.set(name,checked)
    return checked
  }
  invoke(receiver:GDObject,name:string,...args:unknown[]){return gdCall(this.callable(receiver,name),...args)}
  invokeArray(receiver:GDObject,name:string,args:unknown[]){return gdCallv(this.callable(receiver,name),args)}
  deferCall(receiver:GDObject,name:string,...args:unknown[]){return gdCallDeferred(receiver,this.callable(receiver,name),...args)}
}
