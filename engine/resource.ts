import {RefCounted} from './object.js'
// Resource identity belongs to the project. Content hashes only identify the
// bytes in the host cache, never a Godot resource or a Node instance.
export class Resource extends RefCounted {
  constructor(readonly resource_path=''){super()}
  duplicate(deep=false):Resource{
    if(deep)throw Error('Deep Resource duplication is not linked')
    const script=this.get_script()
    if(!script)throw Error('Expected a scripted Resource')
    const copy=script.cloneStorage(this)
    if(!(copy instanceof Resource))throw TypeError('Expected a Resource copy')
    return copy
  }
}
