import {Node2D} from './canvas.js'
import {PhysicsBody2D} from './character.js'
import {registerJoint,type JointSolver} from './joint-step.js'
import {postEntered,leaving} from './tree.js'
import {objectRID} from './variants.js'

export const jointState=/* @__PURE__ */Symbol('jointState')
export const buildJoint=/* @__PURE__ */Symbol('buildJoint')
const max=Math.fround(3.40282e38)

// The server retains common parameters when the RID is cleared. Scene-node
// properties are copied back to a new constraint when either path changes.
class JointState {
  type=3
  common=[0,max,max]
  params:number[]=[]
  flags:boolean[]=[]
  excluded=true
  a?:PhysicsBody2D
  b?:PhysicsBody2D
  setExclusion(value:boolean){
    this.excluded=value
    const {a,b}=this
    if(!a||!b)return
    if(value){
      a.add_collision_exception_with(b)
      b.add_collision_exception_with(a)
    }else{
      a.remove_collision_exception_with(b)
      b.remove_collision_exception_with(a)
    }
  }
}

export abstract class Joint2D extends Node2D {
  readonly [jointState]=new JointState()
  #a=''
  #b=''
  #bias=0
  #disable=true
  #release?:()=>void
  abstract [buildJoint](a:PhysicsBody2D,b:PhysicsBody2D):JointSolver
  #clear=()=>{
    const state=this[jointState]
    if(!this.#release)return
    state.a!.tree_exiting.disconnect(this.#clear)
    state.b!.tree_exiting.disconnect(this.#clear)
    if(state.excluded)state.setExclusion(false)
    this.#release()
    this.#release=undefined
    state.a=state.b=undefined
    state.type=3
  }
  #bind(){
    this.#clear()
    if(!this.is_inside_tree())return
    const a=this.get_node_or_null(this.#a),b=this.get_node_or_null(this.#b)
    if(!(a instanceof PhysicsBody2D)||!(b instanceof PhysicsBody2D)||a===b||
       !a.is_inside_tree()||!b.is_inside_tree())return
    const state=this[jointState]
    state.a=a
    state.b=b
    state.common[0]=this.#bias
    this.#release=registerJoint(this.get_tree(),a,b,this[buildJoint](a,b))
    a.tree_exiting.connect(this.#clear)
    b.tree_exiting.connect(this.#clear)
    state.setExclusion(this.#disable)
  }
  override [postEntered](){this.#bind()}
  override [leaving](){this.#clear();super[leaving]()}
  get_rid(){return objectRID(this)}
  get node_a(){return this.#a}
  set node_a(v:string){if(this.#a!==v){this.#a=v;this.#bind()}}
  get_node_a(){return this.node_a}
  set_node_a(v:string){this.node_a=v}
  get node_b(){return this.#b}
  set node_b(v:string){if(this.#b!==v){this.#b=v;this.#bind()}}
  get_node_b(){return this.node_b}
  set_node_b(v:string){this.node_b=v}
  get bias(){return this.#bias}
  set bias(v:number){this.#bias=this[jointState].common[0]=Math.fround(v)}
  get_bias(){return this.bias}
  set_bias(v:number){this.bias=v}
  get disable_collision(){return this.#disable}
  set disable_collision(v:boolean){if(this.#disable!==v){this.#disable=v;this.#bind()}}
  set_exclude_nodes_from_collision(v:boolean){this.disable_collision=v}
  get_exclude_nodes_from_collision(){return this.disable_collision}
}
