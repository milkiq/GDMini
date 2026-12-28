import {VisibleOnScreenNotifier2D,applyScreenMode} from './screen-notifier.js'
import {Node,leaving,visibilityMounted} from './tree.js'
import {weakref,type GDWeakReference} from './object.js'

export class VisibleOnScreenEnabler2D extends VisibleOnScreenNotifier2D {
  static get ENABLE_MODE_INHERIT(){return 0}
  static get ENABLE_MODE_ALWAYS(){return 1}
  static get ENABLE_MODE_WHEN_PAUSED(){return 2}
  #mode=0
  #path='..'
  #target?:GDWeakReference
  get enable_mode(){return this.#mode}
  set enable_mode(value:number){
    this.#mode=value
    if(this.is_inside_tree())this[applyScreenMode](this.is_on_screen())
  }
  set_enable_mode(value:number){this.enable_mode=value}
  get_enable_mode(){return this.enable_mode}
  get enable_node_path(){return this.#path}
  set enable_node_path(value:string){
    if(this.#path===value)return
    this.#path=value
    if(this.is_inside_tree())this.#resolve()
  }
  set_enable_node_path(value:string){this.enable_node_path=value}
  get_enable_node_path(){return this.enable_node_path}
  #resolve(){
    const node=this.#path&&this.get_node_or_null(this.#path)
    this.#target=node?weakref(node):undefined
    this[applyScreenMode](this.is_on_screen())
  }
  override [visibilityMounted](){
    super[visibilityMounted]()
    this.#resolve()
  }
  override [applyScreenMode](enabled:boolean){
    const node=this.#target?.get_ref()
    if(!(node instanceof Node))return
    if(!enabled)node.process_mode=4
    else if(this.#mode===0)node.process_mode=0
    else if(this.#mode===1)node.process_mode=3
    else if(this.#mode===2)node.process_mode=2
  }
  override [leaving](){
    this.#target=undefined
    super[leaving]()
  }
}
