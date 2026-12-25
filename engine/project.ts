import {Node,SceneTree} from './tree.js'
import {Signal,is_instance_valid} from './object.js'
import {ResourceLoader,PackedScene} from './resources.js'
import type {Services} from './ports.js'

export type Autoload={name:string,singleton:boolean,create:()=>Node}
const prepared=new WeakMap<Node,ProjectTree>()
export function preparedTree(root:Node):ProjectTree{
  const tree=prepared.get(root)
  if(!tree)throw Error('Expected the project root created by instantiateScene()')
  return tree
}

// An optional project-level SceneTree. A project owns its resources, autoloads,
// input and pending replacement. There is no process-wide singleton registry.
export class ProjectTree extends SceneTree {
  readonly scene_changed=new Signal(this)
  #global=new Map<string,Node>()
  #current:Node|null=null
  #pending:Node|null=null
  #previous:Node|null=null
  #prepared=false
  constructor(readonly resources=new ResourceLoader(),hz=60,services:Services={}){
    super(hz,services)
  }
  get current_scene(){return this.#current}
  singleton(name:string){
    const item=this.#global.get(name)
    if(!item||!is_instance_valid(item))throw Error('Unknown singleton '+name)
    return item
  }
  prepare(entry:string,autoloads:readonly Autoload[]=[],stage:Node=new Node()){
    if(this.#prepared||this.root)throw Error('A project can only be prepared once')
    stage.name='root'
    const names=new Set<string>()
    for(const {name,singleton,create} of autoloads){
      if(!name||names.has(name))throw Error('Duplicate or empty autoload name')
      names.add(name)
      const service=create()
      service.name=name
      if(singleton)this.#global.set(name,service)
      stage.add_child(service)
    }
    // Mount only after every singleton and the current scene can be looked up.
    const main=this.resources.scene(entry).instantiate()
    stage.add_child(main)
    this.#current=main
    this.#prepared=true
    prepared.set(stage,this)
    return stage
  }
  detach(node:Node){
    super.detach(node)
    if(node===this.#current)this.#current=null
  }
  change_scene_to_file(path:string):number{
    if(!this.resources.exists(path,'PackedScene'))return 19 // ERR_CANT_OPEN
    return this.change_scene_to_packed(this.resources.scene(path))
  }
  change_scene_to_packed(scene:PackedScene):number{
    if(!(scene instanceof PackedScene))return 31 // ERR_INVALID_PARAMETER
    // Construct first. If loading or construction fails the current scene survives.
    return this.change_scene_to_node(scene.instantiate())
  }
  change_scene_to_node(next:Node):number{
    if(!(next instanceof Node)||!is_instance_valid(next))return 31
    const stage=this.root
    if(!stage||next.is_inside_tree()||next.get_parent())return 3 // ERR_UNCONFIGURED
    if(this.#pending)this.enqueue(this.#pending)
    this.#pending=null
    if(this.#current){
      this.#previous=this.#current
      stage.remove_child(this.#current)
    }
    this.#pending=next
    return 0
  }
  unload_current_scene(){
    const scene=this.#current
    if(!scene)return
    this.root!.remove_child(scene)
    this.releaseSubtree(scene)
  }
  reload_current_scene():number{
    return this.#current?this.change_scene_to_file(this.#current.scene_file_path):3
  }
  protected finishProcess(){
    if(!this.#pending)return
    if(this.#previous)this.releaseSubtree(this.#previous)
    this.#previous=null
    const next=this.#pending
    this.#pending=null
    if(!is_instance_valid(next))throw Error('Pending scene was freed')
    this.#current=next
    this.root!.add_child(next)
    this.scene_changed.emit()
  }
}
