import {StaticBody2D} from './character.js'
import {entered,leaving} from './tree.js'
import type {Transform2D} from './affine.js'
import type {Vector2} from './value.js'
import type {BodyQuery2D} from './physics-hit.js'

export const platformSync=Symbol('platformSync')

export class AnimatableBody2D extends StaticBody2D {
  #pending?:Transform2D
  #changing=false
  #sync=true
  get sync_to_physics(){return this.#sync}
  set sync_to_physics(value:boolean){
    this.#sync=value
    if(!value)this[platformSync]()
  }
  set_sync_to_physics(v:boolean){this.sync_to_physics=v}
  is_sync_to_physics_enabled(){return this.sync_to_physics}
  override [entered](){
    super[entered]()
    const provider=this.get_tree().services.motion as BodyQuery2D|undefined
    provider?.watchCharacter?.(this)
  }
  override [leaving](){this.#pending=undefined;super[leaving]()}
  // Synchronized writes update the server's desired pose. The scene keeps
  // reporting the prior pose until the following physics synchronization.
  private $writePose(change:()=>void){
    if(this.#changing||!this.#sync||!this.is_inside_tree()){change();return}
    this.#changing=true
    const old=super.transform
    try{
      change()
      this.#pending=super.transform
      super.transform=old
    }finally{this.#changing=false}
  }
  [platformSync](){
    if(!this.#pending)return
    this.#changing=true
    try{super.transform=this.#pending;this.#pending=undefined}
    finally{this.#changing=false}
  }
  override get position(){return super.position}
  override set position(v:Vector2){this.$writePose(()=>{super.position=v})}
  override get rotation(){return super.rotation}
  override set rotation(v:number){this.$writePose(()=>{super.rotation=v})}
  override get scale(){return super.scale}
  override set scale(v:Vector2){this.$writePose(()=>{super.scale=v})}
  override get skew(){return super.skew}
  override set skew(v:number){this.$writePose(()=>{super.skew=v})}
  override get transform(){return super.transform}
  override set transform(v:Transform2D){this.$writePose(()=>{super.transform=v})}
}
