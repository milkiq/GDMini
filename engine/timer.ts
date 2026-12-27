import {Node,beforeReady,internalStep,internalActive} from './tree.js'
import {Signal} from './object.js'
export class Timer extends Node {
  wait_time=1
  one_shot=false
  autostart=false
  process_callback=1
  paused=false
  ignore_time_scale=false
  readonly timeout=new Signal(this)
  #remaining=0
  #active=false
  get time_left(){return Math.max(0,this.#remaining)}
  set_wait_time(seconds:number){
    if(!(seconds>0&&Number.isFinite(seconds)))throw RangeError('Invalid timer period')
    this.wait_time=seconds
  }
  get_wait_time(){return this.wait_time}
  set_one_shot(value:boolean){this.one_shot=value}
  is_one_shot(){return this.one_shot}
  set_autostart(value:boolean){this.autostart=value}
  has_autostart(){return this.autostart}
  set_paused(value:boolean){this.paused=value}
  is_paused(){return this.paused}
  set_ignore_time_scale(value:boolean){this.ignore_time_scale=value}
  is_ignoring_time_scale(){return this.ignore_time_scale}
  get_time_left(){return this.time_left}
  set_timer_process_callback(mode:number){
    if(mode!==0&&mode!==1)throw RangeError('Invalid timer callback')
    this.process_callback=mode
  }
  get_timer_process_callback(){return this.process_callback}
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
  [internalStep](physics:boolean,dt:number,unscaled=dt){
    if(this.paused||!this.#active||physics!==(this.process_callback===0))return
    this.#remaining-=this.ignore_time_scale?unscaled:dt
    if(this.#remaining<0){
      if(this.one_shot)this.stop();else this.#remaining+=this.wait_time
      this.timeout.emit()
    }
  }
}
