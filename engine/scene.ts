import {Node,nodeGroups} from './tree.js'
import {Signal,methodCallable,isMethodSlot} from './object.js'
import {linkTemplate,type DuplicateTemplates} from './node-duplicate.js'
declare const GDMINI_NODE_DUPLICATE:boolean
declare const GDMINI_SCENE_BINDINGS:boolean
const lateBindings=typeof GDMINI_SCENE_BINDINGS==='undefined'||GDMINI_SCENE_BINDINGS
export type Factory=new()=>Node
export type SceneData={
  nodes:{name:string;path:string;type:string;script?:string;file?:string;props:readonly [string,unknown][]
    groups?:readonly string[];owner?:string;unique_name_in_owner?:boolean;storage?:readonly string[];nodeArrays?:readonly string[]
    refs?:readonly [string,string|readonly (string|null)[],string?][];metadata?:readonly [string,unknown][]}[]
  connections:{from:string;signal:string;to:string;method:string;flags?:number}[]
}
export function instantiate(data:SceneData,native:Record<string,Factory>,scripts:Record<string,Factory>,templates?:DuplicateTemplates){
  let root:Node|undefined
  const byPath=new Map<string,Node>()
  for(const spec of data.nodes){
    const ctor=spec.script?scripts[spec.script]:native[spec.type]
    if(typeof ctor!=='function'||!native[spec.type])throw Error('Missing constructor '+spec.path)
    const n=new ctor()
    if(!(n instanceof native[spec.type]))throw Error('Class mismatch '+spec.path)
    if((typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)&&templates)
      linkTemplate(n,ctor,templates,spec.type,spec.file,spec.storage,spec.refs?.some(ref=>!!ref[2]),spec.nodeArrays)
    n.name=spec.name
    if(spec.file)n.scene_file_path=spec.file
    for(const [key,val] of spec.props){
      if(key in Object.prototype||key==='prototype'||isMethodSlot(n,key))throw Error('Unsafe property '+key)
      if(!Reflect.set(n,key,val))throw Error('Cannot set '+key)
    }
    if(lateBindings&&spec.metadata)for(const [key,val] of spec.metadata)n.set_meta(key,val)
    if(byPath.has(spec.path))throw Error('Duplicate path '+spec.path)
    if(spec.path==='.')root=n
    else {
      const parent=byPath.get(spec.path.slice(0,spec.path.lastIndexOf('/')))
      if(!parent)throw Error('Missing parent '+spec.path)
      parent.add_child(n)
    }
    byPath.set(spec.path,n)
    if(nodeGroups){
      if(spec.owner){
        const owner=byPath.get(spec.owner)
        if(!owner)throw Error('Missing scene owner '+spec.owner)
        n.owner=owner
      }
      if(spec.unique_name_in_owner)n.unique_name_in_owner=true
      if(spec.groups)for(const group of spec.groups)n.add_to_group(group,true)
    }
  }
  if(!root)throw Error('No root')
  // Serialized node references may point forward or into nested instances.
  // Resolve once per instance before connections and _enter_tree / _ready.
  if(lateBindings)for(const spec of data.nodes)if(spec.refs){
    const owner=byPath.get(spec.path)!
    for(const [key,path,viewport] of spec.refs){
      const target=typeof path==='string'?byPath.get(path):path.map(item=>{
        if(item===null)return null
        const node=byPath.get(item)
        if(!node)throw Error('Invalid node array target '+item)
        return node
      })
      const value=viewport&&target?(target as Node&{get_texture(path:string):unknown}).get_texture(viewport):target
      if(!target||key.startsWith('__')||key in Object.prototype||key==='prototype'||
         isMethodSlot(owner,key)||!Reflect.set(owner,key,value))
        throw Error('Invalid exported node reference '+spec.path+'.'+key+' to '+path)
    }
  }
  for(const c of data.connections){
    const src=root.get_node(c.from), dst=root.get_node(c.to)
    const signal=Reflect.get(src,c.signal),method=Reflect.get(dst,c.method)
    if(!(signal instanceof Signal)||typeof method!=='function')throw Error('Invalid scene connection')
    signal.connect(methodCallable(dst,c.method),c.flags??2)
  }
  return root
}
