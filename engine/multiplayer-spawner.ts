import {Node,entered,leaving} from './tree.js'
import {Signal,alive,callableValid,emptyCallable,CONNECT_ONE_SHOT} from './object.js'
import type {DictionaryFactory} from './variant-binary.js'
import {encodeValues} from './rpc-data.js'
import {mountSpawner,unmountSpawner,announceSpawn,spawnParent,spawnFactory,spawnLocal,spawnDictionary,validSpawnName,
  type LocalSpawn} from './scene-spawn.js'

type SceneLookup=(path:string)=>Node|null
type Project={resources?:{exists(path:string,kind:string):boolean,scene(path:string):{instantiate():Node}}}

// A remote peer can select a local scene index or provide a data-only value to
// the game's factory. It never chooses a resource path, class or method name.
export class MultiplayerSpawner extends Node {
  readonly $kind='MultiplayerSpawner'
  readonly spawned=new Signal<[Node]>(this)
  readonly despawned=new Signal<[Node]>(this)
  readonly [spawnLocal]=new Map<Node,LocalSpawn>()
  readonly [spawnDictionary]?:DictionaryFactory
  #path=''
  #parent:Node|null=null
  #scenes:string[]=[]
  #limit=0
  #factory:(data:unknown)=>unknown=emptyCallable
  constructor(private readonly lookup?:SceneLookup,wrap?:DictionaryFactory){
    super()
    this.name='MultiplayerSpawner'
    this[spawnDictionary]=wrap
  }
  get spawn_path(){return this.#path}
  set spawn_path(value:string){
    if(typeof value!=='string')return
    this.#path=value
    this.#bind(this.is_inside_tree())
  }
  set_spawn_path(value:string){this.spawn_path=value}
  get_spawn_path(){return this.spawn_path}
  get spawn_limit(){return this.#limit}
  set spawn_limit(value:number){if(Number.isInteger(value))this.#limit=value>>>0}
  set_spawn_limit(value:number){this.spawn_limit=value}
  get_spawn_limit(){return this.spawn_limit}
  get spawn_function(){return this.#factory}
  set spawn_function(value:(data:unknown)=>unknown){this.#factory=typeof value==='function'?value:emptyCallable}
  set_spawn_function(fn:(data:unknown)=>unknown){this.spawn_function=fn}
  get_spawn_function(){return this.spawn_function}
  get gdmini_spawnables(){return this.#scenes.slice()}
  set gdmini_spawnables(scenes:(string|{resource_path:string})[]){
    this.clear_spawnable_scenes()
    for(const scene of scenes)this.add_spawnable_scene(typeof scene==='string'?scene:scene.resource_path)
  }
  get_spawnable_scene_count(){return this.#scenes.length}
  get_spawnable_scene(index:number){return this.#scenes[index]??''}
  add_spawnable_scene(path:string){
    if(this.#scenes.length>=255||typeof path!=='string'||!path)return
    this.#scenes.push(path)
    if(this.#scenes.length===1)this.#bind(this.is_inside_tree())
  }
  clear_spawnable_scenes(){
    this.#scenes=[]
    this.#bind(this.is_inside_tree())
  }
  [entered](){super[entered]();mountSpawner(this);this.#bind(true)}
  [leaving](){
    this.#bind(false)
    unmountSpawner(this)
    for(const [node,entry] of this[spawnLocal]){
      node.tree_exiting.disconnect(entry.release)
      entry.release()
    }
    super[leaving]()
  }
  [spawnParent](){
    return this.is_inside_tree()&&this.#path?this.get_node_or_null(this.#path):null
  }
  #bind(active:boolean){
    this.#parent?.child_entered_tree.disconnect(this.#child)
    this.#parent=active&&this.#scenes.length?this[spawnParent]():null
    this.#parent?.child_entered_tree.connect(this.#child)
  }
  #child=(node:Node)=>{
    if(!this.get_multiplayer()?.has_multiplayer_peer()||!this.is_multiplayer_authority()||
       this[spawnLocal].has(node)||node.get_parent()!==this.#parent||!validSpawnName(node.name))return
    const index=this.#scenes.indexOf(node.scene_file_path)
    if(index!==-1)this.#track(node,index,[])
  }
  #track(node:Node,index:number,data:number[]){
    const start=()=>{
      entry.ready=true
      announceSpawn(this,node,entry)
    }
    const release=()=>{
      node.ready.disconnect(start)
      this[spawnLocal].delete(node)
      if(entry.ready)announceSpawn(this,node)
    }
    const entry={index,data,ready:false,release}
    this[spawnLocal].set(node,entry)
    node.ready.connect(start,CONNECT_ONE_SHOT)
    node.tree_exiting.connect(release,CONNECT_ONE_SHOT)
  }
  [spawnFactory](index:number,data:unknown){
    let node:unknown
    if(index===255){
      if(!callableValid(this.#factory))return null
      node=this.#factory(data)
    }else{
      const path=this.#scenes[index]
      if(!path)return null
      if(this.lookup)node=this.lookup(path)
      else{
        const resources=(this.get_tree() as Project).resources
        if(resources?.exists(path,'PackedScene'))node=resources.scene(path).instantiate()
      }
    }
    if(!(node instanceof Node)||!node[alive]||node.get_parent()||node.is_inside_tree()||node.is_queued_for_deletion())return null
    return node
  }
  spawn(data:unknown=null):Node|null{
    if(!this.is_inside_tree()||!this.get_multiplayer()?.has_multiplayer_peer()||!this.is_multiplayer_authority()||
       (this.#limit&&this[spawnLocal].size>=this.#limit))return null
    const parent=this[spawnParent]()
    if(!parent)return null
    const encoded=encodeValues([data],['Variant'])
    if(!encoded)return null
    const node=this[spawnFactory](255,data)
    if(!node||parent!==this[spawnParent]()||!this.is_multiplayer_authority())return null
    this.#track(node,255,encoded.bytes)
    try{parent.add_child(node,true)}
    catch(error){
      const entry=this[spawnLocal].get(node)
      if(entry&&!node.is_inside_tree()){
        node.tree_exiting.disconnect(entry.release)
        entry.release()
      }
      throw error
    }
    return node
  }
}
