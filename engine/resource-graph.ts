import {collectionTag,tagCollection,typeNames,variantNames} from './collection-tags.js'
import {checkDataElements,vectorInfo} from './variant-text.js'
import {packedType} from './value.js'

// Script keys and field names come exclusively from the linked program.
// Inert records are checked in full before any project class is constructed.
export type Instance=Record<string,unknown>&{get_script():unknown,resource_name:string,resource_path:string}
type Script={resource_path:string,get_global_name():string,instance_has?(item:unknown):boolean,'new'():Instance}
type Fields=readonly (readonly [string,string])[]
export type ResourceSlot=readonly [string,string,Fields,(readonly (readonly [string,Fields])[])?]
export type Wrap=(map:Map<unknown,unknown>)=>unknown
export type Definition={path:string,script:Script,fields:Map<string,string>}
export type Schema={root:Definition,types:Map<string,Definition>}
export type Stored={id:string,type:Definition,fields:Map<string,unknown>}
export type Graph={nodes:Stored[],scripts:Definition[]}
export const maxSaveBytes=8*1024*1024,maxNodes=1024,maxValues=262144
export function requireSave(ok:unknown):asserts ok{
  if(!ok)throw TypeError('Invalid or unsupported Resource save')
}
export function schemaFor([,root,fields,children=[]]:ResourceSlot,resolve:(path:string)=>unknown):Schema{
  const types=new Map<string,Definition>()
  for(const [path,props] of [[root,fields] as const,...children]){
    const script=resolve(path) as Script
    requireSave(script?.resource_path===path)
    types.set(path,{path,script,fields:new Map(props)})
  }
  return {types,root:types.get(root)!}
}

export function fieldType(definition:Definition|undefined,key:string){
  if(key==='resource_name')return 'String'
  const type=definition?.fields.get(key)
  requireSave(type)
  return type
}
export function entries(value:unknown):Map<unknown,unknown>{
  const items=value instanceof Map?value:(value as {entries?:unknown})?.entries
  requireSave(items instanceof Map)
  return items
}
export function childType(type:string){
  const types=typeNames(type),last=types[types.length-1]??type
  return last.startsWith('script:')?last.slice(7):''
}

// Only declared Resource fields (including typed container values) can
// contain links. Untyped collections always use the data-only Variant codec.
function mapped(value:unknown,type:string,visit:(v:unknown,path:string)=>unknown,wrap:Wrap=m=>m):unknown{
  const types=typeNames(type),child=childType(type)
  if(!types.length&&child)return value==null?null:visit(value,child)
  checkDataElements([value],[type.split('[')[0]])
  if(!types.length)return value
  const tag=collectionTag(value as object)
  if(!child){
    requireSave(!tag||tag===type)
    checkDataElements(value,types)
    return tagCollection(value,type)
  }
  const link=(v:unknown)=>v==null?null:visit(v,child)
  if(Array.isArray(value))return tagCollection(value.map(link),type)
  const values=new Map()
  for(const [k,v] of entries(value)){
    checkDataElements([k],[types[0]])
    values.set(k,link(v))
  }
  return tagCollection(wrap(values),type)
}

export function capture(root:Instance,schema:Schema,binary=false):Graph{
  const nodes:Stored[]=[],scripts=new Set<Definition>()
  const known=new Map<Instance,Stored|null>()
  let remaining=maxValues,chars=maxSaveBytes
  // Account for repeated container aliases before expanding them as text.
  function budget(value:unknown,depth=0,type=''){
    requireSave(depth<=64&&--remaining>=0)
    if(typeof value==='string')requireSave((chars-=value.length)>=0&&!value.includes('\0'))
    if(!value||typeof value!=='object')return
    const vec=vectorInfo(value)
    if(vec){
      if(!binary)requireSave((remaining-=vec[1].length)>=0)
      return
    }
    const types=typeNames(collectionTag(value))
    if(types.length){
      requireSave(types.every(t=>t==='Variant'||variantNames.includes(t)&&!['Object','Callable','Signal','RID','Nil'].includes(t)))
      checkDataElements(value,types)
    }
    if(Array.isArray(value)){
      const tag=packedType(value)
      if(tag===29&&(binary||type==='PackedByteArray')){
        requireSave((chars-=value.length)>=0)
        return
      }
      for(const v of value)budget(v,depth+1)
    }else{
      requireSave(!('get_script' in value))
      for(const [k,v] of entries(value)){budget(k,depth+1);budget(v,depth+1)}
    }
  }
  function record(resource:Instance,definition:Definition,depth:number):Stored{
    requireSave(depth<=64&&resource.get_script()===definition.script&&definition.script.instance_has?.(resource)!==false)
    if(known.has(resource)){
      const node=known.get(resource)
      requireSave(node) // A back edge would need a forward reference in Godot.
      return node
    }
    requireSave(known.size<maxNodes&&(!depth||!resource.resource_path||resource.resource_path.includes('::')))
    known.set(resource,null)
    scripts.add(definition)
    const fields=new Map<string,unknown>()
    if(resource.resource_name){
      requireSave(typeof resource.resource_name==='string')
      budget(resource.resource_name)
      fields.set('resource_name',resource.resource_name)
    }
    for(const [key,type] of definition.fields){
      const value=resource[key]
      const child=childType(type)
      if(!child)budget(value,0,type)
      else if(type.includes('[')){
        scripts.add(schema.types.get(child)!)
        if(!Array.isArray(value))for(const k of entries(value).keys())budget(k)
        requireSave((remaining-=1+(Array.isArray(value)?value.length:entries(value).size))>=0)
      }
      fields.set(key,mapped(value,type,(v,path)=>record(v as Instance,schema.types.get(path)!,depth+1)))
    }
    const node={id:'Resource_'+(nodes.length+1),type:definition,fields}
    nodes.push(node)
    known.set(resource,node)
    return node
  }
  record(root,schema.root,0)
  return validate({nodes,scripts:[...scripts]},schema)
}

export function validate(graph:Graph,schema:Schema){
  const heights=new Map<Stored,number>(),referenced=new Set<Stored>(),used=new Set<Definition>()
  for(const node of graph.nodes){
    let height=0
    used.add(node.type)
    for(const [key,value] of node.fields){
      const type=fieldType(node.type,key)
      const child=childType(type)
      if(child&&type.includes('['))used.add(schema.types.get(child)!)
      mapped(value,type,(v,path)=>{
        const target=v as Stored
        requireSave(heights.has(target)&&target.type===schema.types.get(path))
        referenced.add(target)
        height=Math.max(height,heights.get(target)!+1)
        return v
      })
    }
    requireSave(height<=64)
    heights.set(node,height)
  }
  requireSave(graph.nodes.length&&graph.nodes[graph.nodes.length-1].type===schema.root&&
    referenced.size===graph.nodes.length-1&&graph.scripts.every(s=>used.has(s)))
  return graph
}

export function restore(graph:Graph,path:string,wrap?:Wrap){
  const instances=new Map<Stored,Instance>()
  const root=graph.nodes[graph.nodes.length-1]
  for(const node of graph.nodes){
    const instance=node.type.script.new()
    for(const [key,value] of node.fields)
      instance[key]=mapped(value,fieldType(node.type,key),v=>instances.get(v as Stored),wrap)
    instance.resource_path=node===root?path:path+'::'+node.id
    instances.set(node,instance)
  }
  return instances.get(root)!
}
