import {Node,beforeReady,internalStep,internalActive} from './tree.js'
import {Signal} from './object.js'
export class Timer extends Node {
  wait_time=1
  one_shot=false
  autostart=false
  process_callback=1
  paused=false
  readonly timeout=new Signal(this)
  #remaining=0
  #active=false
  get time_left(){return Math.max(0,this.#remaining)}
  [beforeReady](){if(this.autostart){this.start();this.autostart=false}}
  start(time_sec=-1){
    if(!this.is_inside_tree())throw Error('Timer requires a SceneTree')
    if(time_sec>0)this.wait_time=time_sec
    if(!(this.wait_time>0))throw Error('Invalid timer period')
    this.#remaining=this.wait_time;this.#active=true
  }
  stop(){this.#remaining=0;this.#active=false;this.autostart=false}
  is_stopped(){return this.time_left<=0}
  [internalActive](physics:boolean){return this.#active&&!this.paused&&physics===(this.process_callback===0)}
  [internalStep](physics:boolean,dt:number){
    if(this.paused||!this.#active||physics!==(this.process_callback===0))return
    this.#remaining-=dt
    if(this.#remaining<0){
      if(this.one_shot)this.stop();else this.#remaining+=this.wait_time
      this.timeout.emit()
    }
  }
}
