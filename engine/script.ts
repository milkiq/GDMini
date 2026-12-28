// A Script is a linked class descriptor, never a source string or dynamic importer.
import {GDObject,attachScript} from './object.js'
import {Resource} from './resource.js'
import {rpcConfig} from './rpc-methods.js'
declare const GDMINI_SCENE_RPC:boolean

export class Script extends Resource{
  constructor(path='',private readonly globalName='',private readonly nativeBase=''){super(path)}
  get_instance_base_type(){return this.nativeBase}
  get_rpc_config():unknown{return null}
  get_base_script():Script|null{return null}
  can_instantiate(){return false}
  is_tool(){return false}
  is_abstract(){return false}
  has_script_method(_name:string):boolean{return false}
  has_script_signal(_name:string):boolean{return false}
  instance_has(value:unknown){
    if(!(value instanceof GDObject))return false
    let script:unknown=value.get_script()
    while(script instanceof Script){
      if(script===this)return true
      script=script.get_base_script()
    }
    return false
  }
  get_global_name(){return this.globalName}
}

export class GDScript extends Script{
  constructor(path='',name='',private readonly ctor?:new(...args:unknown[])=>GDObject,
              private readonly storage:readonly string[]=[],private readonly maxInitArgs=0,
              private readonly minInitArgs=0,base='',private readonly parent?:()=>Script,
              private readonly methods:readonly string[]=[],private readonly signals:readonly string[]=[],
              private readonly tool=false,private readonly abstractClass=false){
    super(path,name,base)
    if(ctor)attachScript(ctor,this)
  }
  override get_base_script(){return this.parent?.()??null}
  override get_rpc_config():unknown{
    return (typeof GDMINI_SCENE_RPC==='undefined'||GDMINI_SCENE_RPC)&&this.ctor?rpcConfig(this.ctor.prototype,true)??new Map():null
  }
  override has_script_method(name:string):boolean{return this.methods.includes(name)||!!this.get_base_script()?.has_script_method(name)}
  override has_script_signal(name:string):boolean{return this.signals.includes(name)||!!this.get_base_script()?.has_script_signal(name)}
  override is_tool(){return this.tool}
  override is_abstract(){return this.abstractClass}
  override can_instantiate(){return !!this.ctor&&!this.abstractClass}
  new(...args:unknown[]){
    if(!this.ctor||args.length<this.minInitArgs||args.length>this.maxInitArgs)throw TypeError('Expected a linked script initializer')
    return new this.ctor(...args)
  }
  cloneStorage(source:GDObject,map?:(value:unknown)=>unknown,remember?:(copy:object)=>void):GDObject{
    if(source.get_script()!==this)throw TypeError('Script identity mismatch')
    const copy=this.new()
    remember?.(copy)
    for(const name of this.storage){
      if(name in Object.prototype||name==='prototype'||name.startsWith('__'))
        throw Error('Invalid storage field')
      const value=Reflect.get(source,name)
      if(!Reflect.set(copy,name,map?map(value):value))throw TypeError('Read-only storage field '+name)
    }
    return copy
  }
}
