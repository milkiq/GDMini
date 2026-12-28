import {Node} from './tree.js'
import {ResourceIndex,type ResourceInfo} from './resource-index.js'
import {ResourceUID} from './resource-uid.js'
import type {SceneState} from './scene-state.js'
declare const GDMINI_RESOURCE_INDEX:boolean
declare const GDMINI_RESOURCE_UID:boolean
import {is_instance_valid} from './object.js'
import {Rect2i,Vector2,Vector2i} from './value.js'
import type {PixelReader,Texture} from './ports.js'
import {Image} from './image.js'
declare const GDMINI_IMAGE_TEXTURE:boolean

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
export {FileAccess,UserFiles,DirAccess} from './files.js'
class ReadableTexture extends Resource {
  declare imageFormat?:number
  declare readPixels?:PixelReader
  #alpha?:Image
  get_format(){return this.imageFormat??5}
  has_alpha(){return this.get_format()===1||this.get_format()===5}
  has_mipmaps(){return false}
  get_mipmap_count(){return 0}
  get_image(this:Texture2D):Image|null{
    const tex=this as Texture2D&Texture
    const pixels=tex.runtimePixels?.()??this.readPixels?.(this.asset)
    if(!pixels)return null
    const img=Image.create_from_data(pixels.width,pixels.height,false,5,pixels.data)
    // A baked portable texture can report the original GPU compression
    // format while its linked host pixels use a decoded CPU format.
    img.convert(this.imageFormat??this.get_format())
    if(!tex.source)return img
    const [x,y,w,h]=tex.source
    return img.get_region(new Rect2i(new Vector2i(x,y),new Vector2i(w,h)))
  }
  opaqueAt(this:Texture2D,x:number,y:number){
    const img=this.#alpha??this.get_image()
    if(!img||!this.width||!this.height)return !!this.width&&!!this.height
    if(!(this as Texture).runtimePixels)this.#alpha=img
    const px=Math.max(0,Math.min(Math.floor(x*img.get_width()/this.width),img.get_width()-1))
    const py=Math.max(0,Math.min(Math.floor(y*img.get_height()/this.height),img.get_height()-1))
    return img.get_pixel(px,py).a>.1
  }
}
const TextureBase=(typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE?
  ReadableTexture:Resource) as typeof ReadableTexture
export class Texture2D extends TextureBase implements Texture {
  constructor(path='',readonly asset='',readonly width=0,readonly height=0,readonly repeat=0,
              format?:number,readPixels?:PixelReader){
    super(path)
    if(typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE){
      this.imageFormat=format;this.readPixels=readPixels
    }
  }
  get_width(){return this.width}
  get_height(){return this.height}
  get_size(){return new Vector2(this.width,this.height)}
}
export class PackedScene<T extends Node=Node> extends Resource {
  private state?:SceneState
  constructor(path='',private readonly factory?:()=>T,private readonly readState?:()=>SceneState){super(path)}
  get_state(){
    if(!this.readState)throw TypeError('SceneState not linked')
    return this.state??=this.readState()
  }
  can_instantiate(){return !!this.factory}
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
  kind:'PackedScene',create:()=>Node,readState?:()=>SceneState
}|{
  kind:'Texture2D',asset:string,width:number,height:number,repeat?:number,format?:number,readPixels?:PixelReader,create?:()=>Texture2D,type?:string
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
  #uid?:ResourceUID
  linkUIDs(index:Readonly<Record<string,string>>){
    if(typeof GDMINI_RESOURCE_UID==='undefined'||GDMINI_RESOURCE_UID)
      this.#uid=new ResourceUID([...this.#aliases,...Object.entries(index)])
  }
  get uid(){
    if(typeof GDMINI_RESOURCE_UID==='undefined'||GDMINI_RESOURCE_UID)return this.#uid??=new ResourceUID(this.#aliases)
    throw TypeError('ResourceUID not linked')
  }
  get_resource_uid(path:string){return this.uid.get_resource_uid(path)}
  #index?:ResourceIndex
  linkIndex(index:ResourceInfo){
    if(typeof GDMINI_RESOURCE_INDEX==='undefined'||GDMINI_RESOURCE_INDEX)this.#index=new ResourceIndex(index)
  }
  list_directory(path:string){return this.#index!.list(path)}
  get_resource_type(path:string){return this.#index!.getType(this.#key(path))}
  get_dependencies(path:string){return this.#index!.getDependencies(this.#key(path))}
  get_cached_ref(path:string){return this.has_cached(path)?this.#cache.get(this.#key(path))??null:null}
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
      (r.kind==='Texture2D'&&r.type===type_hint)||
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
        if(item.kind==='PackedScene')this.#cache.set(path,new PackedScene(path,item.create,item.readState))
        else if(item.kind==='Texture2D'&&!item.create)
          this.#cache.set(path,new Texture2D(path,item.asset,item.width,item.height,item.repeat,item.format,item.readPixels))
        else if(item.kind!=='GDScript'){
          if(this.#building.has(path))throw Error('Resource factory cycle at '+path)
          this.#building.add(path)
          try{
            const value=item.create!()
            if(!(value instanceof Resource)||value.resource_path!==path||
               item.kind==='Texture2D'&&!(value instanceof Texture2D))
              throw Error('Invalid resource factory '+path)
            if((typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&
                item.kind==='Texture2D'&&value instanceof Texture2D){
              value.readPixels=item.readPixels
              value.imageFormat=item.format
            }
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
