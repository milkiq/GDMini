import {typedArray} from './collection-tags.js'
import {callableValid} from './object.js'
import {markPacked} from './value.js'

type Callback=(...args:unknown[])=>unknown
type Monitor={callback:Callback;args:unknown[];type:number}

// All measurements are scoped to one game and its monotonic clock. No
// callbacks are evaluated by get_custom_monitor_names or a frame step.
export class Performance {
  readonly #monitors=new Map<string,Monitor>()
  #modified=0
  #process=0
  #physics=0
  constructor(private readonly fps:()=>number,private readonly nodeCount:()=>number,
              readonly ticks:()=>number,private readonly latency:()=>number){}
  record(physics:boolean,start:number){
    const elapsed=Math.max(0,this.ticks()-start)/1000000
    if(physics)this.#physics=elapsed
    else this.#process=elapsed
  }
  get_monitor(key:number){
    switch(key){
      case 0:return this.fps()
      case 1:return this.#process
      case 2:return this.#physics
      case 9:return this.nodeCount()
      case 23:return this.latency()
      default:throw RangeError('PERFORMANCE_MONITOR: unavailable native counter '+key)
    }
  }
  add_custom_monitor(id:string,callback:Callback,args:unknown[]=[],type=0){
    if(this.#monitors.has(id))return
    this.#monitors.set(id,{callback,args:[...args],type})
    this.#modified=this.ticks()
  }
  remove_custom_monitor(id:string){if(this.#monitors.delete(id))this.#modified=this.ticks()}
  has_custom_monitor(id:string){return this.#monitors.has(id)}
  get_custom_monitor(id:string){
    const entry=this.#monitors.get(id)
    if(!entry||!callableValid(entry.callback))return null
    const callback=entry.callback
    return callback(...entry.args)
  }
  get_monitor_modification_time(){return this.#modified}
  get_custom_monitor_names(){return typedArray([...this.#monitors.keys()],'StringName')}
  get_custom_monitor_types(){return markPacked(Array.from(this.#monitors.values(),monitor=>monitor.type),30)}
}
