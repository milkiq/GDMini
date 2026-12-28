import {typedArray} from './collection-tags.js'
import {word,finish} from './hash-word.js'
import {stringHash} from './string-search.js'

// Read-only Godot metadata supplied by the linker. The table never holds
// references to platform objects, accessors or executable methods.
type Argument=readonly [string,number,string?,number?,number?,string?]
export type SignalSpec=readonly [string,(readonly Argument[])?]
export type MemberInfo={methods?:Record<string,number>,signals?:readonly SignalSpec[]}
const info=/* @__PURE__ */ new WeakMap<object,MemberInfo>()
export function registerMemberInfo(owner:object,metadata:MemberInfo){info.set(owner,metadata)}

export function methodArgumentCount(owner:object,key:string){
  for(let p=owner;p&&p!==Object.prototype;p=Object.getPrototypeOf(p)){
    const methods=info.get(p)?.methods
    if(methods&&Object.prototype.hasOwnProperty.call(methods,key))return methods[key]
  }
  return 0
}
export function declaresSignal(owner:object,key:string){
  for(let p=owner;p&&p!==Object.prototype;p=Object.getPrototypeOf(p))
    if(info.get(p)?.signals?.some(item=>item[0]===key))return true
  return false
}
export function userSignalSpec(name:string,args:unknown[]):SignalSpec{
  return [name,args.map(arg=>{
    const entries=arg instanceof Map?arg:arg&&typeof arg==='object'&&'entries' in arg&&arg.entries instanceof Map?arg.entries:null
    const field=entries?.get('name'),type=entries?.get('type')
    return [typeof field==='string'?field:'',Number.isInteger(type)&&type>=0&&type<40?type:0] as const
  })]
}

type Dictionary=(entries:Map<string,unknown>)=>unknown
const identity:Dictionary=m=>m
function describe([name,args=[]]:SignalSpec,wrap:Dictionary){
  // MethodInfo::get_compatibility_hash for non-const, non-vararg signals.
  let hash=word(args.length,word(0))
  function field([label,type,cls='',usage=6,hint=0,detail='']:Argument){
    return wrap(new Map<string,unknown>([['name',label],['class_name',cls],['type',type],['hint',hint],
      ['hint_string',detail],['usage',usage]]))
  }
  for(const [,type,cls] of args){
    hash=word(type,hash)
    if(cls)hash=word(stringHash(cls),hash)
  }
  return wrap(new Map<string,unknown>([['name',name],['args',args.map(field)],['default_args',[]],['flags',1],
    ['id',0],['hash',finish(word(0,word(0,word(0,hash))))],['return',field(['',0])]]))
}

export function describeSignals(owner:object,custom:Iterable<SignalSpec>,wrap:Dictionary=identity){
  const descriptors=new Map<string,SignalSpec>()
  for(let p=owner;p&&p!==Object.prototype;p=Object.getPrototypeOf(p))
    for(const entry of info.get(p)?.signals??[])if(!descriptors.has(entry[0]))descriptors.set(entry[0],entry)
  for(const entry of custom)descriptors.set(entry[0],entry)
  return typedArray([...descriptors.values()].map(entry=>describe(entry,wrap)),'Dictionary')
}
