import {Node} from './tree.js'
import {is_instance_valid} from './object.js'
import {Vector2} from './value.js'
import type {Texture,SaveStorage} from './ports.js'

import {Resource} from './resource.js'
export {Resource} from './resource.js'
export function checkedResourcePath(value:unknown,...allowed:string[]){
  if(typeof value!=='string'||!allowed.includes(value))throw TypeError('Resource path outside linked settings')
  return value
}
// The scope is a link-time allowlist. It can never open a file or mount a
// package. Normal ResourceLoader readiness and cache checks still apply.
export class ResourceScope {
  readonly #allow:Set<string>
  readonly #includeLinked:boolean
  constructor(private readonly loader:ResourceLoader,scope:{resources:readonly string[],includeLinked:boolean}){
    this.#allow=new Set(scope.resources)
    this.#includeLinked=scope.includeLinked
  }
  exists(value:unknown):value is string{
    if(typeof value!=='string'||!(value.startsWith('res://')||value.startsWith('uid://'))||
       value.slice(6).includes(':')||value.includes('\\')||value.slice(6).split('/').some(part=>!part||part==='.'||part==='..'))
      throw TypeError('Resource path outside declared scope')
    return (this.#includeLinked||this.#allow.has(value))&&this.loader.exists(value)
  }
  require(value:unknown):string{
    if(!this.exists(value))throw TypeError('Resource path outside declared scope')
    return value
  }
}
type DataFile=Readonly<{text:string,bytes:number,declared?:boolean}>
type DataFiles=Readonly<Record<string,DataFile|string>>
function utf8Length(text:string){
  let bytes=0
  for(const ch of text){
    const cp=ch.codePointAt(0)!
    bytes+=cp<0x80?1:cp<0x800?2:cp<0x10000?3:4
  }
  return bytes
}
export class FileAccess {
  static readonly READ=1
  static readonly WRITE=2
  #content:string
  #length:number
  #commit?: (text:string)=>void
  #closed=false
  constructor(content:DataFile|string='',commit?:(text:string)=>void){
    this.#commit=commit
    if(typeof content==='string'){
      // Existing JS callers can supply raw strings. Exported files carry their original byte count.
      this.#length=utf8Length(content)
      this.#content=content.replace(/^\uFEFF/,'')
    }else{
      this.#length=content.bytes
      this.#content=content.text
    }
  }
  get_as_text(skip_cr=false){return this.#closed||this.#commit?'':skip_cr?this.#content.replace(/\r/g,''):this.#content}
  get_length(){return this.#closed?0:this.#length}
  store_string(text:string){
    if(this.#closed||!this.#commit||typeof text!=='string')return false
    this.#content+=text
    this.#length+=utf8Length(text)
    return true
  }
  close(){
    if(this.#closed)return
    this.#closed=true
    this.#commit?.(this.#content)
    this.#commit=undefined
  }
  static file_exists(path:string,scope:ResourceScope,files?:DataFiles){
    const file=FileAccess.#lookup(path,files)
    return (typeof file==='object'&&file.declared===true)||scope.exists(path)
  }
  static #lookup(path:string,files?:DataFiles){
    if(typeof path==='string'&&files&&Object.prototype.hasOwnProperty.call(files,path))return files[path]
  }
  static open(path:string,flags:number,files?:DataFiles,dynamic=false):FileAccess|null{
    if(flags!==FileAccess.READ)throw Error('Only FileAccess.READ is supported for project files')
    const file=FileAccess.#lookup(path,files)
    if(dynamic&&(typeof file!=='object'||file.declared!==true))throw TypeError('FileAccess path outside declared dataFiles')
    return file===undefined?null:new FileAccess(file)
  }
  static get_file_as_string(path:string,files?:DataFiles,dynamic=false):string{
    return FileAccess.open(path,FileAccess.READ,files,dynamic)?.get_as_text()??''
  }
}
// A per-game key/value store, separate from the immutable res:// inventory.
// Never hand a script-supplied path to a filesystem or use it as a host key.
export class UserFiles {
  readonly #prefix:string
  readonly #storage:SaveStorage
  constructor(storage?:SaveStorage,namespace='default'){
    this.#prefix='gdmini:user:'+encodeURIComponent(namespace)+':'
    const session=new Map<string,string>()
    this.#storage=storage??{getItem:key=>session.get(key)??null,setItem:(key,value)=>session.set(key,value)}
  }
  #key(path:string){
    if(typeof path!=='string'||!path.startsWith('user://')||path.length>103||
      !/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(path.slice(7)))throw TypeError('Invalid user save name')
    return this.#prefix+path.slice(7)
  }
  file_exists(path:string){return this.#storage.getItem(this.#key(path))!=null}
  open(path:string,flags:number):FileAccess|null{
    const key=this.#key(path)
    if(flags===FileAccess.WRITE)return new FileAccess('',text=>this.#storage.setItem(key,text))
    if(flags!==FileAccess.READ)throw TypeError('Expected FileAccess.READ or FileAccess.WRITE')
    const text=this.#storage.getItem(key)
    return typeof text==='string'?new FileAccess(text):null
  }
  get_file_as_string(path:string){return this.open(path,FileAccess.READ)?.get_as_text()??''}
}
export class Translation extends Resource{
  readonly #messages:Map<string,string>
  constructor(path='',readonly locale='en',pairs:readonly (readonly [string,string,string])[]=[]){
    super(path)
    this.#messages=new Map(pairs.map(([context,key,value])=>[context?context+'\u0004'+key:key,value]))
  }
  get_locale(){return this.locale}
  get_message_count(){return this.#messages.size}
  get_message_list(){return Array.from(this.#messages.keys())}
  get_message(key:string,context=''){return this.#messages.get(context?context+'\u0004'+key:key)??''}
}
export class Texture2D extends Resource implements Texture {
  constructor(path='',readonly asset='',readonly width=0,readonly height=0,readonly repeat=0){super(path)}
  get_width(){return this.width}
  get_height(){return this.height}
  get_size(){return new Vector2(this.width,this.height)}
}
export class PackedScene<T extends Node=Node> extends Resource {
  constructor(path='',private readonly factory?:()=>T){super(path)}
  instantiate(edit_state=0):T {
    if(edit_state!==0)throw Error('Unsupported editor edit state')
    if(!this.factory)throw Error('No scene factory')
    const node=this.factory()
    if(!(node instanceof Node)||!is_instance_valid(node)||node.is_inside_tree()||node.get_parent())
      throw Error('Scene factory must return a detached root')
    node.scene_file_path=this.resource_path
    return node
  }
}

export type ResourceSpec=({
  kind:'PackedScene',create:()=>Node
}|{
  kind:'Texture2D',asset:string,width:number,height:number,repeat?:number,create?:()=>Texture2D
}|{
  kind:'RectangleShape2D',create:()=>Resource
}|{
  kind:'Resource',type:string,bases?:readonly string[],create:()=>Resource
}|{kind:'GDScript'}) & {
  dependencies?:readonly string[]
  preloads?:readonly string[]
}
export type ResourceTable=Readonly<Record<string,ResourceSpec>>
export type LoadImage=(asset:string)=>Promise<void>
export class ResourceNotReady extends Error {
  constructor(readonly resource:string,readonly asset:string){
    super('Resource '+resource+' requires preload: '+asset)
    this.name='ResourceNotReady'
  }
}

export class ResourceLoader {
  #defs=new Map<string,ResourceSpec>()
  #aliases=new Map<string,string>()
  #cache=new Map<string,Resource>()
  #building=new Set<string>()
  #ready:Set<string>
  #pending=new Map<string,Promise<void>>()
  #assets=new Map<string,readonly string[]>()
  constructor(entries:ResourceTable={},aliases:Readonly<Record<string,string>>={},
              private readonly readImage?:LoadImage,ready:readonly string[]=[]){
    this.#ready=new Set(ready)
    for(const [key,spec] of Object.entries(entries)){
      if(!key||!['PackedScene','Texture2D','RectangleShape2D','Resource','GDScript'].includes(spec.kind))throw Error('Invalid resource '+key)
      if(spec.kind==='Resource'&&!spec.type)throw Error('Invalid resource type '+key)
      if((spec.kind==='PackedScene'||spec.kind==='RectangleShape2D'||spec.kind==='Resource')&&typeof spec.create!=='function')throw Error('Invalid factory '+key)
      if(spec.kind==='Texture2D'&&(!spec.asset||!(spec.width>0&&spec.height>0)))throw Error('Invalid texture '+key)
      this.#defs.set(key,{...spec,dependencies:[...spec.dependencies??[]],preloads:[...spec.preloads??[]]})
    }
    for(const [alias,key] of Object.entries(aliases)){
      if(!alias||this.#defs.has(alias)||!this.#defs.has(key))throw Error('Invalid resource alias '+alias)
      this.#aliases.set(alias,key)
    }
    for(const [key,spec] of this.#defs){
      for(const dep of [...spec.dependencies??[],...spec.preloads??[]]){
        if(!this.#defs.has(dep))throw Error('Invalid dependency '+key+' -> '+dep)
      }
    }
  }
  #key(path:string){return this.#aliases.get(path)??path}
  #entry(key:string){
    const item=this.#defs.get(key)
    if(!item||item.kind==='GDScript')throw Error('Unknown resource '+key)
    return item
  }
  // File changes can be cyclic. Discovery follows references without instantiating scenes.
  #images(key:string){
    const prior=this.#assets.get(key)
    if(prior)return prior
    const seen=new Set<string>(),images=new Set<string>(),todo=[key]
    while(todo.length){
      const current=todo.pop()!
      if(seen.has(current))continue
      seen.add(current)
      const item=this.#defs.get(current)!
      if(item.kind==='Texture2D')images.add(item.asset)
      for(const dep of item.dependencies??[])todo.push(dep)
      for(const dep of item.preloads??[])todo.push(dep)
    }
    const result=[...images]
    this.#assets.set(key,result)
    return result
  }
  exists(path:string,type_hint=''){
    const r=this.#defs.get(this.#key(path))
    return !!r&&r.kind!=='GDScript'&&(!type_hint||type_hint==='Resource'||r.kind===type_hint||
      (r.kind==='Resource'&&(r.type===type_hint||!!r.bases?.includes(type_hint))))
  }
  has_cached(path:string){return this.#cache.has(this.#key(path))}
  protected discard(paths:readonly string[]){
    for(const path of paths)this.#cache.delete(path)
  }
  load(path:string,type_hint='',cache_mode=1):Resource{
    if(cache_mode!==1)throw Error('Only CACHE_MODE_REUSE is supported')
    const key=this.#key(path)
    this.#entry(key)
    if(!this.exists(key,type_hint))throw TypeError('Unexpected resource type '+type_hint+' for '+key)
    const prior=this.#cache.get(key)
    if(prior)return prior
    for(const image of this.#images(key)){
      if(!this.#ready.has(image))throw new ResourceNotReady(key,image)
    }
    // Loading a scene materializes its serialized subresources, not every
    // scene it might transition to. Cache identity and byte readiness differ.
    const todo=[key],visited=new Set<string>()
    try{
      while(todo.length){
        const path=todo.pop()!
        if(visited.has(path)||this.#cache.has(path))continue
        visited.add(path)
        const item=this.#defs.get(path)!
        if(item.kind==='PackedScene')this.#cache.set(path,new PackedScene(path,item.create))
        else if(item.kind==='Texture2D'&&!item.create)
          this.#cache.set(path,new Texture2D(path,item.asset,item.width,item.height,item.repeat))
        else if(item.kind!=='GDScript'){
          if(this.#building.has(path))throw Error('Resource factory cycle at '+path)
          this.#building.add(path)
          try{
            const value=item.create!()
            if(!(value instanceof Resource)||value.resource_path!==path||
               item.kind==='Texture2D'&&!(value instanceof Texture2D))
              throw Error('Invalid resource factory '+path)
            this.#cache.set(path,value)
          }finally{this.#building.delete(path)}
        }
        for(const child of item.preloads??[])todo.push(child)
      }
    }catch(error){
      // A partially materialized scene must not satisfy a later retry via
      // the fast cache path. Keep entries that predated this load intact.
      for(const path of visited)this.#cache.delete(path)
      throw error
    }
    return this.#cache.get(key)!
  }
  scene(path:string):PackedScene{return this.load(path,'PackedScene') as PackedScene}
  #fetch(asset:string):Promise<void>{
    if(this.#ready.has(asset))return Promise.resolve()
    const current=this.#pending.get(asset)
    if(current)return current
    const io=this.readImage
    if(!io)return Promise.reject(new ResourceNotReady('host',asset))
    const pending=Promise.resolve().then(()=>io(asset)).then(()=>{this.#ready.add(asset)})
      .finally(()=>{this.#pending.delete(asset)})
    this.#pending.set(asset,pending)
    return pending
  }
  async preload(path:string){
    const key=this.#key(path)
    this.#entry(key)
    await Promise.all(this.#images(key).map(asset=>this.#fetch(asset)))
    return this.load(key)
  }
}
