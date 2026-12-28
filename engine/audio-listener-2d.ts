import {Node2D} from './canvas.js'
import {entered,leaving,nodeViewport} from './tree.js'

// Godot stores "current" as a dynamic scene property. An unattached listener
// remembers a request until it enters a viewport, including after reparenting.
export class AudioListener2D extends Node2D {
  private requested=false
  get current(){return this.is_current()}
  set current(value:boolean){if(value)this.make_current();else this.clear_current()}
  is_current():boolean{return this.is_inside_tree()?nodeViewport(this)?.audioListener2D===this:this.requested}
  make_current(){
    this.requested=true
    if(!this.is_inside_tree())return
    const viewport=nodeViewport(this)
    if(!viewport||viewport.audioListener2D===this)return
    viewport.audioListener2D?.clear_current()
    viewport.audioListener2D=this
  }
  clear_current(){
    this.requested=false
    if(!this.is_inside_tree())return
    const viewport=nodeViewport(this)
    if(viewport?.audioListener2D===this)viewport.audioListener2D=undefined
  }
  override [entered](){
    super[entered]()
    if(this.requested)this.make_current()
  }
  override [leaving](){
    const active=this.is_current()
    this.clear_current()
    this.requested=active
    super[leaving]()
  }
}
