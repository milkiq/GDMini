// A Script is a linked class descriptor, never a source string or dynamic importer.
import {GDObject,attachScript} from './object.js'
import {Resource} from './resource.js'

export class Script extends Resource{
  constructor(path='',private readonly globalName=''){super(path)}
  get_global_name(){return this.globalName}
}

export class GDScript extends Script{
  constructor(path='',name='',private readonly ctor?:new(...args:unknown[])=>GDObject,
              private readonly storage:readonly string[]=[],private readonly maxInitArgs=0,
              private readonly minInitArgs=0){
    super(path,name)
    if(ctor)attachScript(ctor,this)
  }
  new(...args:unknown[]){
    if(!this.ctor||args.length<this.minInitArgs||args.length>this.maxInitArgs)throw TypeError('Expected a linked script initializer')
    return new this.ctor(...args)
  }
  cloneStorage(source:GDObject){
    if(source.get_script()!==this)throw TypeError('Script identity mismatch')
    const copy=this.new()
    for(const name of this.storage){
      if(name in Object.prototype||name==='prototype'||name.startsWith('__'))
        throw Error('Invalid storage field')
      if(!Reflect.set(copy,name,Reflect.get(source,name)))throw TypeError('Read-only storage field '+name)
    }
    return copy
  }
}
