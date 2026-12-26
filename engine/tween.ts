import {GDObject,Signal,alive,defer,callableValid} from './object.js'
import {Vector2,Vector3,Color} from './value.js'
import {blendValue,PropertyChannel,spatialChannels} from './property.js'
import type {TweenTarget,TweenHandle,TweenScheduler,TweenProperty,TweenCall,TweenValue,TweenMethod} from './tween-port.js'

declare const GDMINI_TWEEN_METHOD:boolean

type Dispatch=(action:()=>void)=>void
const begin=Symbol('start piece'),tick=Symbol('advance piece'),schedule=Symbol('schedule'),advance=Symbol('step'),unregister=Symbol('unregister')
function seconds(v:number){
  if(!Number.isFinite(v)||v<0)throw RangeError('Invalid duration')
  return v
}
function transition(kind:number){
  if(!Number.isInteger(kind)||kind<0||kind>11)throw RangeError('Unsupported tween transition')
  return kind
}
function easing(mode:number){
  if(![0,1,2,3].includes(mode))throw RangeError('Invalid easing direction')
  return mode
}
// Normalized 4.8 scene/animation/easing_equations.h (Godot-MIT.txt).
// Expo is asymmetric. Elastic and Back change coefficients in IN_OUT.
function bounce(t:number){
  if(t<1/2.75)return 7.5625*t*t
  if(t<2/2.75)return 7.5625*(t-1.5/2.75)**2+.75
  if(t<2.5/2.75)return 7.5625*(t-2.25/2.75)**2+.9375
  return 7.5625*(t-2.625/2.75)**2+.984375
}
function progress(trans:number,ease:number,t:number){
  // Static interpolation evaluates the equation at d as well. Expo's
  // IN and OUT_IN differ there from a completed Tweener's forced end.
  if(!trans||!t||t===1&&(trans!==5||ease===1||ease===2))return t
  const inside=(x:number)=>{
    switch(trans){
      case 1:return 1-Math.cos(x*Math.PI*.5)
      case 5:return x===0?0:2**(10*(x-1))-.001
      case 6:return x===0?0:2**(10*(x-1))*Math.cos((x-1)*Math.PI*2/(ease===2?.45:.3))
      case 8:return 1-Math.sqrt(1-x*x)
      case 9:return 1-bounce(1-x)
      case 10:{
        const s=1.70158*(ease===2?1.525:1)
        return x*x*((s+1)*x-s)
      }
      case 11:{
        const y=1-x
        return 1-(Math.sin(y*Math.PI*(.2+2.5*y*y*y))*x**2.2+y)*(1+1.2*x)
      }
      default:return Math.pow(x,[1,1,5,4,2,0,0,3][trans])
    }
  }
  const outside=(x:number)=>trans===5?(x===1?1:1.001*(1-2**(-10*x))):1-inside(1-x)
  if(ease===0)return inside(t)
  if(ease===1)return outside(t)
  if(ease===2){
    if(t<.5)return inside(2*t)*.5
    return trans===5?.50025*(2-2**(-10*(2*t-1))):1-inside(2-2*t)*.5
  }
  return t<.5?outside(2*t)*.5:.5+inside(2*t-1)*.5
}
type PropertyValue=TweenValue|boolean
function add(a:PropertyValue,b:PropertyValue):TweenValue{
  if(typeof a==='number'&&typeof b==='number')return a+b
  if(a instanceof Vector2&&b instanceof Vector2)return a.plus(b)
  if(spatialChannels&&a instanceof Vector3&&b instanceof Vector3)return new Vector3(a.x+b.x,a.y+b.y,a.z+b.z)
  if(a instanceof Color&&b instanceof Color)return new Color(a.r+b.r,a.g+b.g,a.b+b.b,a.a+b.a)
  throw TypeError('Tween property mismatch')
}
export abstract class Tweener extends GDObject {
  readonly finished=new Signal(this)
  protected delay=0
  #done=false
  #elapsed=0
  #dispatch?:Dispatch
  constructor(protected readonly duration:number){super();seconds(duration)}
  [defer](fn:()=>void){if(!this.#dispatch)throw Error('No tween scheduler');this.#dispatch(fn)}
  [begin](dispatch:Dispatch){
    this.#dispatch=dispatch;this.#elapsed=0;this.#done=false
    this.prepare()
  }
  protected prepare(){}
  protected abstract apply(t:number):void
  protected exists(){return true}
  // undefined means the step is still active. A completed step can have
  // exactly zero time left. Parallel groups pass on the smallest remainder.
  [tick](dt:number):number|undefined{
    if(this.#done)return dt
    this.#elapsed+=dt
    const elapsed=this.#elapsed-this.delay,exists=this.exists()
    if(exists&&elapsed<0)return
    if(exists&&elapsed<this.duration){this.apply(elapsed/this.duration);return}
    this.#done=true
    if(exists)this.apply(1)
    this.finished.emit()
    return exists?elapsed-this.duration:dt
  }
}
export class IntervalTweener extends Tweener {
  constructor(duration=0){super(duration)}
  protected apply(_t:number){}
}
export class CallbackTweener extends Tweener implements TweenCall {
  constructor(private readonly call?:()=>void){super(0)}
  protected exists(){return !!this.call&&callableValid(this.call)}
  set_delay(delay:number){this.delay=seconds(delay);return this}
  protected apply(){this.call?.()}
}
export class MethodTweener<T extends TweenValue=TweenValue> extends Tweener implements TweenMethod {
  constructor(private readonly call?:(v:T)=>void,private readonly first?:T,private readonly last?:T,
              duration=0,private trans=0,private ease=2){
    super(duration)
    if(call)blendValue(first!,last!,0)
  }
  set_delay(delay:number){this.delay=seconds(delay);return this}
  set_trans(value:number){this.trans=transition(value);return this}
  set_ease(value:number){this.ease=easing(value);return this}
  protected exists(){return !!this.call&&callableValid(this.call)}
  protected apply(t:number){
    const value=t===1?this.last!:blendValue(this.first!,this.last!,Math.fround(progress(this.trans,this.ease,t)))
    this.call?.(value as T)
  }
}
export class PropertyTweener extends Tweener implements TweenProperty {
  #channel?:PropertyChannel
  #explicit?:PropertyValue
  #relative=false
  #pending=false
  #start:PropertyValue=0
  #end:PropertyValue=0
  constructor(private readonly node?:GDObject,key='',private readonly to:PropertyValue=0,
      duration=0,private trans=0,private ease=2){
    super(duration)
    if(node){
      this.#channel=new PropertyChannel(node,key)
      this.#start=this.#current()
      blendValue(this.#start,to,0)
    }
  }
  #current(){
    const v=this.#channel!.read()
    if(typeof v!=='number'&&typeof v!=='boolean'&&!(v instanceof Vector2)&&!(v instanceof Color)&&
       !(spatialChannels&&v instanceof Vector3))
      throw Error('Unsupported tween target property')
    return v
  }
  set_delay(delay:number){this.delay=seconds(delay);return this}
  from(v:PropertyValue){blendValue(v,this.to,0);this.#explicit=v;return this}
  from_current(){this.#explicit=this.#current();return this}
  as_relative(){
    if(typeof this.to==='boolean')throw TypeError('Relative boolean tweens are unsupported')
    this.#relative=true;return this
  }
  set_trans(code:number){this.trans=transition(code);return this}
  set_ease(mode:number){this.ease=easing(mode);return this}
  protected exists(){return !!this.node?.[alive]}
  protected prepare(){
    if(!this.exists())return
    this.#pending=this.#explicit===undefined&&this.delay>0
    if(!this.#pending)this.#start=this.#explicit??this.#current()
    this.#end=this.#relative?add(this.#start,this.to):this.to
  }
  protected apply(t:number){
    if(this.#pending){this.#start=this.#current();this.#pending=false}
    const k=progress(this.trans,this.ease,t)
    // PropertyTweener rounds the numeric boolean mix. At exactly half,
    // both directions yield true. AnimationPlayer's discrete tracks differ.
    this.#channel!.write(t===1?this.#end:typeof this.#start==='boolean'?
      Number(this.#start)+(Number(this.#end)-Number(this.#start))*Math.fround(k)>=.5:
      blendValue(this.#start,this.#end,k))
  }
}

export class Tween extends GDObject implements TweenHandle {
  // The compiler knows the original Variant tags. The optional internal
  // argument preserves int + int rounding even when both JS values look
  // like integer-valued floats. Elapsed time deliberately extrapolates.
  static interpolate_value(initial:TweenValue,delta:TweenValue,elapsed:number,duration:number,trans:number,ease:number,integral=false):TweenValue {
    transition(trans)
    easing(ease)
    const t=Math.fround(elapsed),d=Math.fround(duration)
    if(!Number.isFinite(t)||!Number.isFinite(d))throw RangeError('Invalid interpolation time')
    const end=add(initial,delta)
    const k=d===0?1:Math.fround(progress(trans,ease,Math.fround(t/d)))
    if(!Number.isFinite(k))throw RangeError('Interpolation outside finite easing domain')
    const result=blendValue(initial,end,k) as TweenValue
    if(!integral)return result
    if(typeof result!=='number'||!Number.isSafeInteger(initial)||!Number.isSafeInteger(delta)||!Number.isSafeInteger(end))
      throw TypeError('Invalid integer interpolation')
    const rounded=result<0?-Math.round(-result):Math.round(result)
    if(!Number.isSafeInteger(rounded))throw RangeError('Integer interpolation overflow')
    return rounded||0
  }
  readonly finished=new Signal(this)
  readonly step_finished=new Signal<[number]>(this)
  readonly loop_finished=new Signal<[number]>(this)
  readonly #groups:Tweener[][]=[]
  #bound?:TweenTarget
  #dispatch?:Dispatch
  #mode=1
  #pause=0
  #unscaled=false
  #running=true
  #started=false
  #completed=false
  #index=0
  #loops=1
  #iterations=0
  #elapsed=0
  #speed=1
  #defaultParallel=false
  #parallel=false
  #trans=0
  #ease=2
  #inStep=false;
  [schedule](dispatch:Dispatch){this.#dispatch=dispatch}
  [defer](fn:()=>void){if(!this.#dispatch)throw Error('Invalid tween');this.#dispatch(fn)}
  [unregister](){this.#running=false;this.#dispatch=undefined;this.#groups.length=0}
  is_running(){return this.#running}
  is_valid(){return this.#dispatch!==undefined}
  has_tweeners(){return this.#groups.length>0}
  get_loops_left(){return this.#loops<=0?-1:this.#loops-this.#iterations}
  get_total_elapsed_time(){return this.#elapsed}
  bind_node(n:TweenTarget){this.#bound=n;return this}
  set_process_mode(mode:number){
    if(mode!==0&&mode!==1)throw RangeError('Invalid tween process mode')
    this.#mode=mode;return this
  }
  set_pause_mode(mode:number){
    if(mode!==0&&mode!==1&&mode!==2)throw RangeError('Invalid tween pause mode')
    this.#pause=mode;return this
  }
  set_ignore_time_scale(ignore=true){this.#unscaled=ignore;return this}
  set_loops(count=0){
    if(!Number.isSafeInteger(count))throw RangeError('Invalid tween loop count')
    this.#loops=count;return this
  }
  set_speed_scale(v:number){this.#speed=Math.fround(seconds(v));return this}
  set_trans(id:number){this.#trans=transition(id);return this}
  set_ease(code:number){this.#ease=easing(code);return this}
  set_parallel(p=true){this.#parallel=this.#defaultParallel=p;return this}
  parallel(){this.#parallel=true;return this}
  chain(){this.#parallel=false;return this}
  #append<T extends Tweener>(t:T):T {
    if(this.#started||!this.is_valid())throw Error('Cannot change a running or unbound tween')
    if(!this.#parallel||!this.#groups.length)this.#groups.push([])
    this.#groups[this.#groups.length-1].push(t)
    this.#parallel=this.#defaultParallel
    return t
  }
  tween_interval(duration:number){return this.#append(new IntervalTweener(duration))}
  tween_callback(fn:()=>void){
    if(typeof fn!=='function')throw Error('Invalid callback')
    return this.#append(new CallbackTweener(fn))
  }
  tween_method<T extends TweenValue>(fn:(value:T)=>void,from:T,to:T,duration:number){
    if(typeof GDMINI_TWEEN_METHOD!=='undefined'&&!GDMINI_TWEEN_METHOD)throw Error('Tween method feature is disabled')
    if(typeof fn!=='function')throw TypeError('Invalid tween method')
    return this.#append(new MethodTweener(fn,from,to,duration,this.#trans,this.#ease))
  }
  tween_property(target:GDObject,key:string,to:PropertyValue,duration:number){
    return this.#append(new PropertyTweener(target,key,to,duration,this.#trans,this.#ease))
  }
  pause(){this.#running=false}
  play(){
    if(!this.is_valid()||this.#completed)throw Error('Cannot resume an invalid or finished tween')
    this.#running=true
  }
  stop(){this.#started=this.#running=this.#completed=false;this.#elapsed=0}
  kill(){this.#running=false;this.#completed=true;this.#dispatch=undefined}
  custom_step(delta:number){
    const running=this.#running
    this.#running=true
    try{return this[advance](seconds(delta))}
    finally{this.#running=running&&this.#running}
  }
  #prepare(){for(const t of this.#groups[this.#index])t[begin](this.#dispatch!)}
  [advance](dt:number,physics?:boolean,paused=false,unscaled=dt){
    if(physics!==undefined&&physics!==(this.#mode===0))return true
    if(physics!==undefined){
      if(this.#pause===0&&this.#bound?.[alive]&&this.#bound.can_process){
        if(!this.#bound.can_process())return true
      }else if(paused&&this.#pause!==2)return true
      if(this.#unscaled)dt=unscaled
    }
    if(this.#completed||!this.#dispatch)return false
    if(this.#bound){
      if(!this.#bound[alive])return false
      if(!this.#bound.is_inside_tree())return true
    }
    if(!this.#running)return true
    if(this.#inStep)throw Error('Recursive tween step')
    if(!this.#started){
      if(!this.#groups.length)return false
      this.#index=this.#iterations=0;this.#elapsed=0
      this.#prepare();this.#started=true
    }
    let remaining=dt*this.#speed
    this.#elapsed+=remaining
    this.#inStep=true
    try{
      let cycleTime=remaining
      while(this.#running&&remaining>0){
        let next=remaining,active=false
        for(const t of this.#groups[this.#index]){
          const rest=t[tick](remaining)
          if(rest===undefined)active=true
          else next=Math.min(next,rest)
        }
        if(active||!this.#dispatch||!this.#started)break
        remaining=next
        this.step_finished.emit(this.#index)
        if(!this.#dispatch||!this.#started)break
        if(++this.#index===this.#groups.length){
          if(++this.#iterations===this.#loops){
            this.#completed=true;this.#running=false
            this.finished.emit()
            break
          }
          if(this.#loops<=0&&remaining===cycleTime)throw Error('Infinite zero-duration tween')
          cycleTime=remaining
          this.loop_finished.emit(this.#iterations)
          this.#index=0
        }
        if(this.#started&&this.is_valid())this.#prepare()
      }
      // Godot keeps a completed tween valid until its next scheduler visit.
      return true
    }finally{this.#inStep=false}
  }
}

/** One service per game. A tween created by another tween is not revisited
 * within the current iteration. Node callbacks precede this stage. */
export class TweenSystem implements TweenScheduler {
  readonly #pending=new Set<Tween>()
  create(dispatch:Dispatch){
    const tween=new Tween()
    tween[schedule](dispatch)
    this.#pending.add(tween)
    return tween
  }
  step(physics:boolean,delta:number,paused=false,unscaled=delta){
    for(const tween of [...this.#pending]){
      if(!tween[advance](delta,physics,paused,unscaled)){
        this.#pending.delete(tween)
        tween[unregister]()
      }
    }
  }
}
