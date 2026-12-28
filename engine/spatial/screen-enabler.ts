import {Node,entered,leaving} from '../tree.js'
import {weakref,type GDWeakReference} from '../object.js'
import {VisibleOnScreenNotifier3D,applyScreenMode} from './screen-notifier.js'

export interface VisibleOnScreenEnabler3D extends VisibleOnScreenNotifier3D {
  enable_mode:number
  enable_node_path:string
  set_enable_node_path(path:string):void
  get_enable_node_path():string
  set_enable_mode(mode:number):void
  get_enable_mode():number
}
export const VisibleOnScreenEnabler3D:{
  new(...args:ConstructorParameters<typeof VisibleOnScreenNotifier3D>):VisibleOnScreenEnabler3D
  readonly ENABLE_MODE_INHERIT:number
  readonly ENABLE_MODE_ALWAYS:number
  readonly ENABLE_MODE_WHEN_PAUSED:number
}=/* @__PURE__ */(()=>class VisibleOnScreenEnabler3D extends VisibleOnScreenNotifier3D {
  static get ENABLE_MODE_INHERIT(){return 0}
  static get ENABLE_MODE_ALWAYS(){return 1}
  static get ENABLE_MODE_WHEN_PAUSED(){return 2}
  #mode=0
  #path='..'
  #target?:GDWeakReference
  get enable_node_path(){return this.#path}
  set enable_node_path(path:string){
    if(this.#path===path)return
    this.#path=path
    if(this.is_inside_tree())this.#bind()
  }
  set_enable_node_path(path:string){this.enable_node_path=path}
  get_enable_node_path(){return this.enable_node_path}
  get enable_mode(){return this.#mode}
  set enable_mode(value:number){
    this.#mode=value
    if(this.is_inside_tree())this[applyScreenMode](this.is_on_screen())
  }
  set_enable_mode(value:number){this.enable_mode=value}
  get_enable_mode(){return this.enable_mode}
  #bind(){
    const target=this.#path&&this.get_node_or_null(this.#path)
    this.#target=target?weakref(target):undefined
    this[applyScreenMode](this.is_on_screen())
  }
  override [applyScreenMode](enabled:boolean){
    const target=this.#target?.get_ref()
    if(!(target instanceof Node))return
    if(!enabled)target.process_mode=4
    else if(this.#mode===0)target.process_mode=0
    else if(this.#mode===1)target.process_mode=3
    else if(this.#mode===2)target.process_mode=2
  }
  override [entered](){
    super[entered]()
    this.#bind()
  }
  override [leaving](){
    this.#target=undefined
    super[leaving]()
  }
})()
