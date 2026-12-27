import {GDObject} from './object.js'

interface MainLoop {
  readonly dt:number
  readonly ticks:number
  readonly inPhysics:boolean
  readonly interpolationFraction?:number
  readonly services:{readonly maxSteps?:number}
}

export class Engine{
  #singletons=new Map<string,GDObject>()
  #jitter:number
  #loop:MainLoop|null=null
  #draws=0
  #fps=60
  #fpsAccum=0
  #fpsFrames=0
  #processFrames=0
  #scale=1
  constructor(jitter=0.5,private readonly version?:readonly (readonly [string,string|number])[]){this.#jitter=jitter}
  recordDelta(dt:number){
    this.#processFrames++
    if(!(dt>0))return
    this.#fpsAccum+=dt
    this.#fpsFrames++
    if(this.#fpsAccum>=0.25){
      this.#fps=this.#fpsFrames/this.#fpsAccum
      this.#fpsAccum=0;this.#fpsFrames=0
    }else if(this.#fpsFrames===1&&this.#fps===60){
      this.#fps=Math.min(1000,1/dt)
    }
  }
  get_frames_per_second(){return this.#fps}
  get_process_frames(){return this.#processFrames}
  get time_scale(){return this.#scale}
  set time_scale(value:number){
    if(!Number.isFinite(value)||value<0)throw RangeError('Invalid time scale')
    this.#scale=value
  }
  set_time_scale(value:number){this.time_scale=value}
  get_time_scale(){return this.time_scale}
  recordDraw(){this.#draws++}
  get_frames_drawn(){return this.#draws}
  get_physics_frames(){return this.#loop?.ticks??0}
  is_in_physics_frame(){return this.#loop?.inPhysics??false}
  get_physics_interpolation_fraction(){return this.#loop?.interpolationFraction??0}
  get physics_ticks_per_second(){return Math.round(1/(this.#loop?.dt??(1/60)))}
  get_physics_ticks_per_second(){return this.physics_ticks_per_second}
  get max_physics_steps_per_frame(){return this.#loop?.services.maxSteps??8}
  get_max_physics_steps_per_frame(){return this.max_physics_steps_per_frame}
  attachMainLoop(loop:MainLoop){
    if(this.#loop!==null)throw Error('A game can own only one main loop')
    this.#loop=loop
  }
  get_main_loop(){return this.#loop}
  get_version_info(){
    if(!this.version)throw Error('Godot version metadata was not linked')
    return new Map(this.version)
  }
  is_editor_hint(){return false}
  has_singleton(name:string){return this.#singletons.has(name)}
  get_singleton(name:string){return this.#singletons.get(name)??null}
  register_singleton(name:string,value:GDObject){
    if(!(value instanceof GDObject)||this.#singletons.has(name))throw Error('Invalid singleton registration '+name)
    this.#singletons.set(name,value)
  }
  unregister_singleton(name:string){
    if(!this.#singletons.delete(name))throw Error('Unknown singleton '+name)
  }
  get physics_jitter_fix(){return this.#jitter}
  set physics_jitter_fix(value:number){
    if(!Number.isFinite(value))throw RangeError('Expected a finite physics jitter threshold')
    this.#jitter=Math.max(0,value)
  }
  set_physics_jitter_fix(value:number){this.physics_jitter_fix=value}
  get_physics_jitter_fix(){return this.physics_jitter_fix}
}
