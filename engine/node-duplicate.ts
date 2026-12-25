import {Node,duplicateFactory,retainDuplicates} from './tree.js'
import {GDObject,duplicateSignals} from './object.js'
import {variantDuplicate} from './collections.js'

declare const GDMINI_PACKAGES:boolean

export type DuplicateTemplates={
  native:Readonly<Record<string,readonly string[]>>
  scenes:Readonly<Record<string,()=>Node>>
}
type Template={
  ctor:new()=>Node
  native:string
  file?:string
  recreate?:()=>Node
  fields?:readonly string[]
  storage?:readonly string[]
  nodeArrays?:readonly string[]
}
const templates=/* @__PURE__ */new WeakMap<Node,Template>()

export function linkTemplate(node:Node,ctor:new()=>Node,library:DuplicateTemplates,native:string,
                             file?:string,storage?:readonly string[],viewportTexture=false,nodeArrays?:readonly string[]){
  // Keep the constructor, not the original node, its siblings or its parent.
  templates.set(node,{ctor,native,file,storage,nodeArrays,recreate:file?library.scenes[file]:undefined,
    fields:viewportTexture?undefined:library.native[native]})
  duplicateFactory.set(node,duplicate)
}

function template(node:Node){
  const spec=templates.get(node)
  if(!spec?.fields)throw Error('NODE_DUPLICATE_TEMPLATE: unsupported '+(spec?.native??'runtime node')+' '+node.name)
  return spec as Template&{fields:readonly string[]}
}

function stored(value:unknown,copies:ReadonlyMap<Node,Node>){
  if(value instanceof Node)return copies.get(value)??value
  // Typed arrays of nodes need element type metadata. Reject the ambiguous
  // case instead of leaving a pointer into the old hierarchy.
  if(Array.isArray(value)&&value.some(v=>v instanceof Node))throw Error('NODE_DUPLICATE_ARRAY: unlinked node element type')
  if(Array.isArray(value)||value instanceof Map)return variantDuplicate(value,true)
  // Scalar values, immutable math instances and Resource identities survive.
  return value
}

function copyField(source:Node,dest:Node,name:string,copies:ReadonlyMap<Node,Node>,nodes=false){
  if(name==='prototype'||name in Object.prototype||name.startsWith('__'))
    throw Error('NODE_DUPLICATE_PROPERTY: '+name)
  const value=Reflect.get(source,name)
  if(nodes){
    if(!Array.isArray(value)||!value.every(v=>v===null||v instanceof Node)||
       !Reflect.set(dest,name,value.map(v=>v===null?null:copies.get(v)??v)))
      throw Error('NODE_DUPLICATE_ARRAY: '+name)
    return
  }
  if(typeof value==='function'||typeof Reflect.get(dest,name)==='function'||
      !Reflect.set(dest,name,stored(value,copies)))
    throw Error('NODE_DUPLICATE_PROPERTY: '+name)
}

function root(node:Node){
  let top=node,parent=top.get_parent()
  while(parent){top=parent;parent=top.get_parent()}
  return top
}

function duplicate(original:Node,flags:number):Node{
  // First establish the entire topology. Re-instantiating a PackedScene
  // restores its authored owners, groups and connections. A plain subtree
  // has no owner until user code explicitly assigns one.
  const copies=new Map<Node,Node>()
  function build(source:Node,existing?:Node):Node{
    const spec=template(source)
    let dest=existing
    if(!dest){
      if((flags&8)&&source.scene_file_path){
        if(!spec.recreate||source.scene_file_path!==spec.file)
          throw Error('NODE_DUPLICATE_SCENE: unlinked '+source.scene_file_path)
        dest=spec.recreate()
      }else{
        dest=new spec.ctor()
        templates.set(dest,spec)
        duplicateFactory.set(dest,duplicate)
        dest.scene_file_path=source.scene_file_path
      }
      dest.name=source.name
      for(const group of source.get_groups())dest.add_to_group(group)
    }
    if(spec.ctor!==template(dest).ctor)throw Error('NODE_DUPLICATE_SCRIPT: changed constructor '+source.name)
    copies.set(source,dest)
    const restored=new Map(dest.get_children().map(n=>[n.name,n]))
    for(const [index,child] of source.get_children().entries()){
      const match=restored.get(child.name)
      const sub=build(child,match)
      if(match)restored.delete(child.name)
      else {
        dest.add_child(sub)
        if(index<dest.get_child_count()-1)dest.move_child(sub,index)
      }
    }
    if(restored.size)throw Error('NODE_DUPLICATE_SCENE: removed or renamed child of '+source.name)
    return dest
  }
  const result=build(original)
  // Properties can refer to later siblings or to the root. Never copy live
  // JS fields, readiness, queued work, caches, transient signals or listeners.
  for(const [source,dest] of copies){
    const spec=template(source)
    for(const key of spec.fields)if(key in source)copyField(source,dest,key,copies)
    if(spec.storage)for(const key of spec.storage)copyField(source,dest,key,copies,spec.nodeArrays?.includes(key))
    for(const key of source.get_meta_list())dest.set_meta(key,stored(source.get_meta(key),copies))
  }
  const top=root(original),commit:(()=>void)[]=[]
  function resolve(receiver:GDObject){
    if(!(receiver instanceof Node))return
    return copies.get(receiver)??(root(receiver)===top?receiver:undefined)
  }
  for(const [source,dest] of copies)duplicateSignals(source,dest,resolve,commit)
  // Registration is the last phase. A failed structural or callable check
  // must not leave a receiver or an unloaded package holding a partial tree.
  if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES){
    const leases=new Map<(nodes:Node[])=>void,Node[]>()
    for(const [source,dest] of copies){
      const hold=retainDuplicates.get(source)
      if(!hold)continue
      const nodes=leases.get(hold)
      if(nodes)nodes.push(dest)
      else leases.set(hold,[dest])
    }
    for(const [hold,nodes] of leases)hold(nodes)
  }
  for(const connect of commit)connect()
  return result
}
