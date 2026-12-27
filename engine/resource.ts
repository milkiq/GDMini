import {RefCounted,Signal} from './object.js'
import {copyResource,duplicateRoot,type Mapper,type Remember} from './deep-copy.js'
declare const GDMINI_DEEP_COPY:boolean
declare const GDMINI_RESOURCE_CHANGED:boolean
declare const GDMINI_RESOURCE_INFO:boolean
class NamedResource extends RefCounted {
  resource_name=''
  get_name(){return this.resource_name}
  set_name(name:string){this.resource_name=name}
  get_path(){return (this as this & {resource_path:string}).resource_path}
  is_built_in(){
    const path=this.get_path()
    return !path||path.includes('::')||path.startsWith('local://')
  }
}
export const ResourceParent=(typeof GDMINI_RESOURCE_INFO==='undefined'||GDMINI_RESOURCE_INFO?
  NamedResource:RefCounted) as typeof NamedResource
export function cloneResourceInfo(from:InstanceType<typeof ResourceParent>,to:InstanceType<typeof ResourceParent>){
  if(typeof GDMINI_RESOURCE_INFO==='undefined'||GDMINI_RESOURCE_INFO)to.resource_name=from.resource_name
}
class ObservableResource extends ResourceParent {
  readonly changed=new Signal(this)
  emit_changed(){this.changed.emit()}
}
const ResourceBase=(typeof GDMINI_RESOURCE_CHANGED==='undefined'||GDMINI_RESOURCE_CHANGED?
  ObservableResource:ResourceParent) as typeof ObservableResource
// Resource identity belongs to the project. Content hashes only identify the
// bytes in the host cache, never a Godot resource or a Node instance.
export class Resource extends ResourceBase {
  constructor(readonly resource_path=''){super()}
  get_rid():object|null{return null}
  [copyResource](map:Mapper,remember:Remember):Resource{
    const script=this.get_script?.()
    if(script){
      const copy=script.cloneStorage(this,map,remember)
      if(!(copy instanceof Resource))throw TypeError('Expected a Resource copy')
      cloneResourceInfo(this,copy)
      return copy
    }
    // A native resource which provides a clone keeps control of its own
    // backing storage. Shared imported data and script descriptors are immutable.
    if(this.duplicate!==Resource.prototype.duplicate)return this.duplicate(false)
    return this
  }
  duplicate_deep(mode=1):Resource{
    if(typeof GDMINI_DEEP_COPY==='undefined'||GDMINI_DEEP_COPY)return duplicateRoot(this,mode)
    throw Error('Deep Resource duplication is not linked')
  }
  duplicate(deep=false):Resource{
    if(deep)return this.duplicate_deep()
    const script=this.get_script()
    if(!script)throw Error('Expected a scripted Resource')
    const copy=script.cloneStorage(this)
    if(!(copy instanceof Resource))throw TypeError('Expected a Resource copy')
    cloneResourceInfo(this,copy)
    return copy
  }
}
