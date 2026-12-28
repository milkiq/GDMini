import {Node2D,invalidateLocalTransform} from './canvas.js'
import {beforeReady,childOrderChanged,childrenOf,entered,leaving,internalActive,internalStep,postEntered} from './tree.js'
import {Transform2D} from './affine.js'
import {Vector2} from './value.js'
import {Signal} from './object.js'
import {objectRID} from './variants.js'
import {Resource} from './resource.js'

declare const GDMINI_SKELETON_STACK:boolean
declare const GDMINI_POLYGON_SKIN2D:boolean
const register=/* @__PURE__ */Symbol('boneRegistration')
const changed=/* @__PURE__ */Symbol('boneSetupChanged')
const setup=/* @__PURE__ */Symbol('boneSetup')
const slot=/* @__PURE__ */Symbol('boneSlot')
const attach=/* @__PURE__ */Symbol('stackOwner')
const apply=/* @__PURE__ */Symbol('applyPose')
export const skinPose=/* @__PURE__ */Symbol('skinPose')

interface Binding {
  bone:Bone2D
  index:number
  inverse?:Transform2D
  pose:Transform2D
  strength:number
  persistent:boolean
}

export class Bone2D extends Node2D {
  #rig?:Skeleton2D
  #parentBone?:Bone2D
  #rest=new Transform2D(new Vector2(),new Vector2(),new Vector2())
  #angle=0
  #auto=true
  length=16
  private basePose?:Transform2D
  private applying=false
  declare [slot]?:Binding
  override [entered](){
    super[entered]()
    const parent=this.get_parent()
    this.#parentBone=parent instanceof Bone2D?parent:undefined
    this.#rig=parent instanceof Skeleton2D?parent:parent instanceof Bone2D?parent.#rig:undefined
    this.#rig?.[register](this,true)
    if(typeof GDMINI_SKELETON_STACK==='undefined'||GDMINI_SKELETON_STACK)this.basePose=this.transform
  }
  override [leaving](){
    this.#rig?.[register](this,false)
    this.#rig=undefined
    this.#parentBone=undefined
    if((typeof GDMINI_SKELETON_STACK==='undefined'||GDMINI_SKELETON_STACK)&&this.basePose){this.transform=this.basePose;this.basePose=undefined}
    super[leaving]()
  }
  override [beforeReady](){
    super[beforeReady]()
    if(this.#auto)this.#measure()
  }
  override [childOrderChanged](){
    if(this.#rig&&childrenOf(this).some(n=>n instanceof Bone2D&&n[slot]))this.#rig[changed]()
  }
  override [invalidateLocalTransform](notify=true){
    super[invalidateLocalTransform](notify)
    if((typeof GDMINI_SKELETON_STACK==='undefined'||GDMINI_SKELETON_STACK)&&notify&&!this.applying&&this.basePose)this.basePose=this.transform
  }
  [apply](binding:Binding){
    if(!this.basePose)return
    this.applying=true
    try{
      this.transform=binding.strength>0?this.basePose.interpolate_with(binding.pose,binding.strength):this.basePose
    }finally{this.applying=false}
  }
  #measure(){
    const child=childrenOf(this).find(n=>n instanceof Bone2D)
    if(child instanceof Bone2D){
      const v=this.to_local(child.global_position)
      this.length=v.length()
      this.#angle=Math.atan2(v.y,v.x)
    }else this.#angle=this.transform.get_rotation()
  }
  get rest(){return this.#rest}
  set rest(value:Transform2D){this.#rest=value;this.#rig?.[changed]()}
  get_rest(){return this.rest}
  set_rest(value:Transform2D){this.rest=value}
  apply_rest(){this.transform=this.rest}
  get_skeleton_rest():Transform2D{return this.#parentBone?this.#parentBone.get_skeleton_rest().times(this.rest):this.rest}
  get_index_in_skeleton(){this.#rig?.[setup]();return this[slot]?.index??-1}
  get auto_calculate_length_and_angle(){return this.#auto}
  set auto_calculate_length_and_angle(v:boolean){this.#auto=v;if(v)this.#measure()}
  get_autocalculate_length_and_angle(){return this.#auto}
  set_autocalculate_length_and_angle(v:boolean){this.auto_calculate_length_and_angle=v}
  get_length(){return this.length}
  set_length(v:number){this.length=v}
  get default_length(){return this.length}
  set default_length(v:number){this.length=v}
  // The dynamic Inspector field uses degrees. The public methods use radians.
  get bone_angle(){return this.#angle*180/Math.PI}
  set bone_angle(v:number){this.#angle=v*Math.PI/180}
  get_bone_angle(){return this.#angle}
  set_bone_angle(v:number){this.#angle=v}
}

// Empty stacks drive Skeleton2D's manual pose overrides. Stack modifiers
// (IK, jiggle, physics, etc.) are rejected at extraction, not approximated.
export class SkeletonModificationStack2D extends Resource {
  #rig:Skeleton2D|null=null
  #strength=1
  enabled=false
  get strength(){return this.#strength}
  set strength(v:number){if(v>=0&&v<=1)this.#strength=v}
  get_strength(){return this.strength}
  set_strength(v:number){this.strength=v}
  get_enabled(){return this.enabled}
  set_enabled(v:boolean){this.enabled=v}
  get_is_setup(){return !!this.#rig}
  get_skeleton(){return this.#rig}
  [attach](rig:Skeleton2D|null){this.#rig=rig}
}

export class Skeleton2D extends Node2D {
  readonly bone_setup_changed=new Signal(this)
  #bones:Binding[]=[]
  #dirty=true
  #stack:SkeletonModificationStack2D|null=null;
  [register](bone:Bone2D,enter:boolean){
    if(enter){
      const binding={bone,index:-1,pose:new Transform2D(),strength:0,persistent:false}
      this.#bones.push(binding)
      bone[slot]=binding
    }else{
      const i=this.#bones.indexOf(bone[slot]!)
      if(i>=0)this.#bones.splice(i,1)
      bone[slot]=undefined
    }
    this[changed]()
  }
  override [childOrderChanged](){
    if(childrenOf(this).some(n=>n instanceof Bone2D&&n[slot]))this[changed]()
  }
  [changed](){
    if(this.#dirty)return
    this.#dirty=true
    if(this.is_inside_tree())this.get_tree().defer(()=>this[setup]())
  }
  [setup](){
    if(!this.#dirty||!this.is_inside_tree())return
    this.#dirty=false
    const ordered:Binding[]=[]
    const visit=(parent:Node2D,rest:Transform2D)=>{
      for(const node of childrenOf(parent)){
        if(!(node instanceof Bone2D))continue
        const binding=node[slot]
        if(!binding)continue
        const bind=rest.times(node.rest)
        binding.index=ordered.length
        binding.pose=bind
        binding.inverse=bind.determinant()?bind.affine_inverse():undefined
        ordered.push(binding)
        visit(node,bind)
      }
    }
    visit(this,new Transform2D())
    this.#bones=ordered
    this.bone_setup_changed.emit()
  }
  override [beforeReady](){
    super[beforeReady]()
    this[setup]()
    this.request_ready()
  }
  get_bone_count(){this[setup]();return this.is_inside_tree()?this.#bones.length:0}
  get_bone(index:number){return this.is_inside_tree()?this.#bones[index]?.bone??null:null}
  get_skeleton(){return objectRID(this)}
  set_bone_local_pose_override(index:number,pose:Transform2D,strength:number,persistent=true){
    const binding=this.#bones[index]
    if(binding){binding.pose=pose;binding.strength=strength;binding.persistent=persistent}
  }
  get_bone_local_pose_override(index:number){return this.#bones[index]?.pose??new Transform2D()}
  get modification_stack(){return this.#stack}
  set modification_stack(v:SkeletonModificationStack2D|null){
    this.#stack?.[attach](null)
    this.#stack=v
    if(this.is_inside_tree())v?.[attach](this)
  }
  set_modification_stack(v:SkeletonModificationStack2D|null){this.modification_stack=v}
  get_modification_stack(){return this.modification_stack}
  override [postEntered](){if(typeof GDMINI_SKELETON_STACK==='undefined'||GDMINI_SKELETON_STACK)this.#stack?.[attach](this)}
  override [internalActive](physics:boolean){return (typeof GDMINI_SKELETON_STACK==='undefined'||GDMINI_SKELETON_STACK)&&!physics&&!!this.#stack}
  override [internalStep](_physics:boolean,delta:number){this.execute_modifications(delta,0)}
  execute_modifications(_delta:number,mode:number){
    if((typeof GDMINI_SKELETON_STACK!=='undefined'&&!GDMINI_SKELETON_STACK)||!this.#stack||mode!==0)return
    this.#stack[attach](this)
    for(const binding of this.#bones){
      binding.bone[apply](binding)
      // Godot 4.8 clears the amount when this flag is true.
      if(binding.strength>0&&binding.persistent)binding.strength=0
    }
  }
  [skinPose](){
    if(typeof GDMINI_POLYGON_SKIN2D!=='undefined'&&!GDMINI_POLYGON_SKIN2D)throw Error('Polygon skinning is disabled')
    this[setup]()
    const pose=new Map<Bone2D,Transform2D|null>()
    for(const {bone} of this.#bones){
      const parent=bone.get_parent()
      const local=bone.transform
      pose.set(bone,parent instanceof Bone2D?pose.get(parent)!.times(local):local)
    }
    for(const {bone,inverse} of this.#bones){
      if(inverse)pose.set(bone,pose.get(bone)!.times(inverse))
      else pose.set(bone,null)
    }
    return pose
  }
}
