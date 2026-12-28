import {UserFiles,saveKey} from './files.js'
import {utf8Bytes,utf8String} from './bytes.js'
import {markPacked} from './value.js'
import {capture,maxSaveBytes,requireSave,restore,schemaFor,validate,
        type Instance,type ResourceSlot,type Schema,type Wrap} from './resource-graph.js'
import {readText,writeText} from './resource-text.js'
import {readResourceBinary,writeResourceBinary} from './resource-binary.js'
export type {ResourceSlot} from './resource-graph.js'
declare const GDMINI_RESOURCE_BINARY:boolean
declare const GDMINI_RESOURCE_TEXT:boolean

function matches(pattern:string,path:string){
  const parts=pattern.split('/'),values=path.split('/')
  return parts.length===values.length&&parts.every((part,i)=>{
    const value=values[i],at=part.search(/[?*]/)
    if(at<0)return part===value
    const end=value.length-(part.length-at-1)
    return end>=at&&value.startsWith(part.slice(0,at))&&value.endsWith(part.slice(at+1))&&
      (part[at]==='*'||/^[+-]?[0-9]+$/.test(value.slice(at,end)))
  })
}

export class ResourceSaver {
  readonly #slots=new Map<string,Schema>()
  readonly #patterns=new Map<string,Schema>()
  readonly #cache=new Map<string,Instance>()
  constructor(private readonly files=new UserFiles(),slots:readonly ResourceSlot[]=[],
              resolve:(key:string)=>unknown=()=>null,private readonly wrap?:Wrap){
    for(const slot of slots){
      const path=slot[0],table=/[?*]/.test(path)?this.#patterns:this.#slots
      table.set(path,schemaFor(slot,resolve))
    }
  }
  #schema(path:string){
    if(saveKey(path)===null||!path.endsWith('.tres')&&!path.endsWith('.res'))return
    const exact=this.#slots.get(path)
    if(exact)return exact
    for(const [pattern,schema] of this.#patterns)if(matches(pattern,path))return schema
  }
  handles(path:string){return !!this.#schema(path)}
  has_cached(path:string){return this.#cache.has(path)}
  get_cached_ref(path:string){return this.#cache.get(path)??null}
  exists(path:string,hint=''){
    return (!hint||hint==='Resource')&&this.handles(path)&&(this.has_cached(path)||this.files.file_exists(path))
  }
  get_resource_type(path:string){return this.exists(path)?'Resource':''}
  #read(path:string,schema:Schema){
    const data=this.files.readArchive(path,maxSaveBytes)
    requireSave(data)
    if((typeof GDMINI_RESOURCE_BINARY==='undefined'||GDMINI_RESOURCE_BINARY)&&path.endsWith('.res'))
      return validate(readResourceBinary(data,schema,key=>this.#schema(key)?.root.script===schema.root.script,this.wrap),schema)
    if((typeof GDMINI_RESOURCE_TEXT==='undefined'||GDMINI_RESOURCE_TEXT)&&path.endsWith('.tres'))
      return validate(readText(utf8String(data,true),schema,this.wrap),schema)
    throw Error('Resource format is not linked')
  }
  get_dependencies(path:string){
    try{
      const schema=this.#schema(path)
      if(schema)return markPacked(this.#read(path,schema).scripts.map(s=>s.path),34)
    }catch{/* No dependencies from an invalid file. */}
    return markPacked<string>([],34)
  }
  save(resource:unknown,path:string,flags=0){
    const schema=this.#schema(path)
    if(!schema||!Number.isInteger(flags)||flags<0||flags>12||(flags&~12)!==0)return 31
    let data:Uint8Array
    try{
      const graph=capture(resource as Instance,schema,path.endsWith('.res'))
      if((typeof GDMINI_RESOURCE_BINARY==='undefined'||GDMINI_RESOURCE_BINARY)&&path.endsWith('.res'))
        data=writeResourceBinary(graph,schema)
      else if((typeof GDMINI_RESOURCE_TEXT==='undefined'||GDMINI_RESOURCE_TEXT)&&path.endsWith('.tres')){
        const text=writeText(graph,schema)
        requireSave(text.length<=maxSaveBytes)
        data=Uint8Array.from(utf8Bytes(text))
      }else return 31
      requireSave(data.length<=maxSaveBytes)
    }catch{return 30}
    // Validation and serialization finish before the previous save is touched.
    try{
      const file=this.files.open(path,2)
      if(!file)return this.files.get_open_error()
      if(!file.store_buffer(data))return 13
      file.close()
      return 0
    }catch{return 13}
  }
  load(path:string,hint='',mode=1){
    const schema=this.#schema(path)
    if(!schema||hint!==''&&hint!=='Resource'||![0,1,3].includes(mode))return null
    if(mode===1&&this.#cache.has(path))return this.#cache.get(path)!
    try{
      const result=restore(this.#read(path,schema),path,this.wrap)
      if(mode===1)this.#cache.set(path,result)
      return result
    }catch{return null}
  }
}
