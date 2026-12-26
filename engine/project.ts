import {Node} from './tree.js'
import {SceneChangeTree} from './scene-change.js'
import {is_instance_valid} from './object.js'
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
export class ProjectTree extends SceneChangeTree<Node> {
  #global=new Map<string,Node>()
  #prepared=false
  constructor(readonly resources=new ResourceLoader(),hz=60,services:Services={}){
    super(hz,services)
  }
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
    this.setInitialScene(main)
    this.#prepared=true
    prepared.set(stage,this)
    return stage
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
}
