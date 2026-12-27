import {Node,SceneTree} from './tree.js'
import {Signal,is_instance_valid} from './object.js'

// Both loaders construct the replacement before detaching the old scene.
// Retire the old subtree during idle processing, when its package lease can
// safely transfer to the next scene. Autoloads stay attached to the root.
export abstract class SceneChangeTree<N extends Node> extends SceneTree {
  readonly scene_changed=new Signal(this)
  #current:N|null=null
  #pending:N|null=null
  #previous:N|null=null
  get current_scene(){return this.#current}
  set current_scene(node:N|null){
    if(node&&(!this.root||node.get_parent()!==this.root))return
    this.#current=node
  }
  get_current_scene(){return this.current_scene}
  set_current_scene(node:N|null){this.current_scene=node}
  protected setInitialScene(node:N){this.#current=node}
  abstract change_scene_to_file(path:string):number
  detach(node:Node){
    super.detach(node)
    if(node===this.#current)this.#current=null
  }
  change_scene_to_node(next:N):number{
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
