import {GDObject,RefCounted,Signal,alive,defer,callableValid,signalOwner,trackCallable} from './object.js'
import {Vector2,Color,safeInteger,packedType} from './value.js'
import {PropertyChannel} from './property.js'
import {copyTweenArray,extendedValue,packedValue,TweenValueChannel} from './tween-values.js'
import {tweenProgress as progress} from './easing.js'
import type {TweenTarget,TweenHandle,TweenScheduler,TweenProperty,TweenCall,TweenValue,TweenMethod,TweenAwait} from './tween-port.js'

declare const GDMINI_TWEEN_METHOD:boolean
declare const GDMINI_TWEEN_CUSTOM:boolean
declare const GDMINI_TWEEN_AWAIT:boolean
declare const GDMINI_TWEEN_SUBTWEEN:boolean
declare const GDMINI_TWEEN_VALUES:boolean
declare const GDMINI_TWEEN_ARRAYS:boolean
declare const GDMINI_TWEEN:boolean

type Dispatch=(action:()=>void)=>void
type Channel={read():unknown;write(value:TweenValue):void}
const begin=Symbol('start piece'),tick=Symbol('advance piece'),schedule=Symbol('schedule'),advance=Symbol('step'),unregister=Symbol('unregister')
const release=Symbol('release connections')
const linkedPath=Symbol('linked tween property')
const f=Math.fround
function seconds(v:number){
  if(!Number.isFinite(v))throw RangeError('Invalid tween time')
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
function equation(trans:number,ease:number,time:number,duration:number){
  const t=seconds(f(time)),d=seconds(f(duration))
  const k=d===0?1:f(progress(trans,ease,f(t/d)))
  if(!Number.isFinite(k))throw RangeError('Interpolation outside finite easing domain')
  return k
}
function targetValue(value:TweenValue,integral:boolean){
  if((typeof GDMINI_TWEEN_ARRAYS==='undefined'||GDMINI_TWEEN_ARRAYS)&&Array.isArray(value))return copyTweenArray(value)
  if(integral){
    if(typeof value!=='number')throw TypeError('Expected a tween number')
    return safeInteger(Math.trunc(value))||0
  }
  return value
}
// Godot returns Array for packed float, vector and color samples. A typed
// callable or property setter converts that Array back to the declared type.
function sampledValue(value:TweenValue,typedPacked=false){
  if((typeof GDMINI_TWEEN_ARRAYS==='undefined'||GDMINI_TWEEN_ARRAYS)&&!typedPacked&&
     Array.isArray(value)&&packedType(value)>31)return value.slice()
  return value
}
// The first Variant sets the type of the entire track. JS numbers do not
// retain the int/float distinction, so the compiler supplies the int bit.
function valueAt(a:TweenValue,b:TweenValue,k?:number,integral=false):TweenValue{
  if(typeof a==='number'&&typeof b==='number'){
    if(!Number.isFinite(a)||!Number.isFinite(b))throw RangeError('Invalid tween number')
    if(integral){safeInteger(a);safeInteger(b)}
    const result=k===undefined?a+b:a+(b-a)*k
    return integral?safeInteger(result<0?-Math.round(-result):Math.round(result))||0:result
  }
  if(typeof a==='boolean'&&typeof b==='boolean')return k===undefined?b:f(+a+(+b-+a)*k)>=.5
  if(a instanceof Vector2&&b instanceof Vector2)return k===undefined?a.plus(b):a.plus(b.minus(a).times(k))
  if(a instanceof Color&&b instanceof Color){
    const mix=(x:number,y:number)=>k===undefined?x+y:x+f(f(y-x)*k)
    return new Color(mix(a.r,b.r),mix(a.g,b.g),mix(a.b,b.b),mix(a.a,b.a))
  }
  if((typeof GDMINI_TWEEN_ARRAYS==='undefined'||GDMINI_TWEEN_ARRAYS)&&Array.isArray(a)&&Array.isArray(b))
    return packedValue(a,b,k,valueAt)
  if(typeof GDMINI_TWEEN_VALUES==='undefined'||GDMINI_TWEEN_VALUES)return extendedValue(a,b,k)
  throw TypeError('Tween property mismatch')
}
export abstract class Tweener extends RefCounted {
  readonly finished=new Signal(this)
  protected delay=0
  #done=false
  #elapsed=0
  #dispatch?:Dispatch
  constructor(protected readonly duration=0){super();seconds(duration)}
  [defer](fn:()=>void){if(!this.#dispatch)throw Error('No tween scheduler');this.#dispatch(fn)}
  [begin](dispatch:Dispatch){
    this.#dispatch=dispatch;this.#elapsed=0;this.#done=false
    this.prepare()
  }
  protected prepare(){}
  protected apply(_elapsed:number,_last:boolean){}
  protected exists(){return true}
  protected finish(){this.#done=true;this.finished.emit()}
  protected cleanup(){}
  [release](){this.cleanup()}
  protected step(_dt:number,elapsed:number):number|undefined{
    const last=elapsed>=this.duration
    this.apply(last?this.duration:elapsed,last)
    return last?elapsed-this.duration:undefined
  }
  // undefined means the step is still active. A completed step can have
  // exactly zero time left. Parallel groups pass on the smallest remainder.
  [tick](dt:number):number|undefined{
    if(this.#done)return dt
    if(!this.exists()){this.finish();return dt}
    this.#elapsed+=dt
    if(this.#elapsed<this.delay)return
    const remaining=this.step(dt,this.#elapsed-this.delay)
    if(remaining!==undefined)this.finish()
    return remaining
  }
}
export class IntervalTweener extends Tweener {
  get_class(){return 'IntervalTweener'}
}
export class CallbackTweener extends Tweener implements TweenCall {
  get_class(){return 'CallbackTweener'}
  constructor(private readonly call?:()=>void){super(0)}
  protected exists(){return !!this.call&&callableValid(this.call)}
  set_delay(delay:number){this.delay=seconds(delay);return this}
  protected apply(){this.call?.()}
}
export class AwaitTweener extends Tweener implements TweenAwait {
  get_class(){return 'AwaitTweener'}
  #timeout=-1
  #received=false
  #listening=false
  readonly #signal?:Signal<any[]>
  readonly #receive=trackCallable(()=>{this.#received=true},this)
  constructor(signal?:Signal<any[]>){
    super()
    this.#signal=signal
    if(signal)this.#listen()
  }
  #listen(){
    const owner=this.#signal![signalOwner]()
    if(!this.#listening&&(!owner||owner[alive])){
      this.#signal!.connect(this.#receive)
      this.#listening=true
    }
  }
  set_timeout(timeout:number){this.#timeout=seconds(timeout);return this}
  protected prepare(){
    // A signal emitted before this group starts does not count.
    this.#received=false
    this.#listen()
  }
  protected exists(){return this.#signal!.is_connected(this.#receive)}
  protected step(_dt:number,elapsed:number){
    if(this.#timeout>=0&&elapsed>=this.#timeout)return elapsed-this.#timeout
    // A received signal consumes the entire step. Only a timeout carries
    // excess time into the following group.
    return this.#received?0:undefined
  }
  protected cleanup(){
    if(this.#listening)this.#signal!.disconnect(this.#receive)
    this.#listening=false
  }
}
export class SubtweenTweener extends Tweener implements TweenCall {
  get_class(){return 'SubtweenTweener'}
  readonly #child?:Tween
  constructor(child?:Tween){super();this.#child=child}
  set_delay(delay:number){this.delay=seconds(delay);return this}
  protected prepare(){
    this.#child!.stop()
    if(this.#child!.is_valid())this.#child!.play()
    else this.finish()
  }
  protected step(dt:number,elapsed:number){
    // Godot steps the child with the whole frame that crossed its delay.
    // Completion is reported on the child's next visit, like SceneTree.
    if(!this.#child![advance](dt))return elapsed-this.#child!.get_total_elapsed_time()
    return undefined
  }
  protected cleanup(){this.#child![release]()}
}
export class MethodTweener<T extends TweenValue=TweenValue> extends Tweener implements TweenMethod {
  get_class(){return 'MethodTweener'}
  constructor(private readonly call?:(v:T)=>void,private readonly first?:T,private readonly last?:T,
              duration=0,private trans=0,private ease=2,private readonly integral=false,private readonly typedPacked=false){
    super(duration)
    if(call){
      this.first=targetValue(first!,integral) as T
      this.last=targetValue(last!,integral) as T
      valueAt(first!,this.last,0,integral)
    }
  }
  set_delay(delay:number){this.delay=seconds(delay);return this}
  set_trans(value:number){this.trans=transition(value);return this}
  set_ease(value:number){this.ease=easing(value);return this}
  protected exists(){return !!this.call&&callableValid(this.call)}
  protected apply(time:number,last:boolean){
    const value=last?targetValue(this.last!,this.integral):
      sampledValue(valueAt(this.first!,this.last!,equation(this.trans,this.ease,time,this.duration),this.integral),this.typedPacked)
    this.call?.(value as T)
  }
}
export class PropertyTweener extends Tweener implements TweenProperty {
  get_class(){return 'PropertyTweener'}
  #channel?:Channel
  #explicit=false
  #relative=false
  #pending=false
  #start:TweenValue=0
  #end:TweenValue=0
  #custom?:(progress:number)=>number
  constructor(private readonly node?:GDObject,key='',private readonly to:TweenValue=0,
      duration=0,private trans=0,private ease=2,private readonly integral=false){
    super(duration)
    if(node){
      if(!(node instanceof GDObject)||!node[alive]||typeof key!=='string')throw TypeError('Invalid tween target')
      if(key.startsWith(':'))key=key.slice(1)
      if((typeof GDMINI_TWEEN_VALUES==='undefined'||GDMINI_TWEEN_VALUES)&&!key.includes('/')){
        const channel=new TweenValueChannel(node,key)
        this.#channel=channel
        this.integral=integral||channel.integral
      }else this.#channel=new PropertyChannel(node,key) as Channel
      this.to=targetValue(to,this.integral)
      this.#start=this.#current()
    }
  }
  #current(){
    const v=targetValue(this.#channel!.read() as TweenValue,this.integral)
    valueAt(v,this.to,0,this.integral)
    return v
  }
  set_delay(delay:number){this.delay=seconds(delay);return this}
  from(v:TweenValue){
    const start=targetValue(v,this.integral)
    valueAt(start,this.to,0,this.integral)
    this.#start=start
    return this.from_current()
  }
  from_current(){this.#explicit=true;return this}
  as_relative(){this.#relative=true;return this}
  set_custom_interpolator(fn:(progress:number)=>number){
    if(typeof GDMINI_TWEEN_CUSTOM==='undefined'||GDMINI_TWEEN_CUSTOM){
      if(typeof fn!=='function')throw TypeError('Invalid tween interpolator')
      this.#custom=fn
      return this
    }
    throw Error('Custom interpolators are disabled')
  }
  set_trans(code:number){this.trans=transition(code);return this}
  set_ease(mode:number){this.ease=easing(mode);return this}
  protected exists(){return !!this.node?.[alive]}
  protected prepare(){
    if(!this.exists())return
    this.#pending=!this.#explicit&&Math.abs(this.delay)>=1e-5
    if(!this.#pending&&!this.#explicit)this.#start=this.#current()
    this.#end=this.#relative?valueAt(this.#start,this.to,undefined,this.integral):this.to
  }
  protected apply(time:number,last:boolean){
    if(this.#pending){this.#start=this.#current();this.#pending=false}
    let k=last?1:equation(this.trans,this.ease,time,this.duration)
    if((typeof GDMINI_TWEEN_CUSTOM==='undefined'||GDMINI_TWEEN_CUSTOM)&&this.#custom&&callableValid(this.#custom)){
      const custom=this.#custom(k)
      if(!Number.isFinite(custom))throw TypeError('Expected a float from custom interpolator')
      k=f(custom)
    }else if(last){this.#channel!.write(targetValue(this.#end,this.integral));return}
    this.#channel!.write(valueAt(this.#start,this.#end,k,this.integral))
  }
}

export class Tween extends RefCounted implements TweenHandle {
  get_class(){return 'Tween'}
  // The compiler knows the original Variant tags. The optional internal
  // argument preserves int + int rounding even when both JS values look
  // like integer-valued floats. Elapsed time deliberately extrapolates.
  static interpolate_value(initial:TweenValue,delta:TweenValue,elapsed:number,duration:number,trans:number,ease:number,integral=false):TweenValue {
    transition(trans)
    easing(ease)
    const end=valueAt(initial,delta,undefined,integral)
    return sampledValue(valueAt(initial,end,equation(trans,ease,elapsed,duration),integral))
  }
  readonly finished=new Signal(this)
  readonly step_finished=new Signal<[number]>(this)
  readonly loop_finished=new Signal<[number]>(this)
  readonly #groups:Tweener[][]=[]
  #children?:Set<Tween>
  #detach?:()=>void
  #bound?:TweenTarget
  #dispatch?:Dispatch
  #mode=1
  #pause=0
  #unscaled=false
  #running=true
  #started=false
  #completed=false
  #index=-1
  #loops=1
  #iterations=0
  #elapsed=0
  #speed=1
  #defaultParallel=false
  #parallel=false
  #trans=0
  #ease=2
  #inStep=false;
  [schedule](dispatch:Dispatch,detach:()=>void){this.#dispatch=dispatch;this.#detach=detach}
  [defer](fn:()=>void){if(!this.#dispatch)throw Error('Invalid tween');this.#dispatch(fn)}
  [release](){
    for(const group of this.#groups)for(const t of group)t[release]()
  }
  [unregister](){
    this[release]()
    this.#running=false
    this.#dispatch=this.#detach=undefined
    this.#groups.length=0
  }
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
  set_speed_scale(v:number){this.#speed=seconds(f(v));return this}
  set_trans(id:number){this.#trans=transition(id);return this}
  set_ease(code:number){this.#ease=easing(code);return this}
  set_parallel(p=true){this.#parallel=this.#defaultParallel=p;return this}
  parallel(){this.#parallel=true;return this}
  chain(){this.#parallel=false;return this}
  #checkAppend(){
    if(this.#started||!this.is_valid())throw Error('Cannot change a running or unbound tween')
  }
  #append<T extends Tweener>(t:T):T {
    this.#checkAppend()
    // stop() preserves the current step. Appending after it replaces the
    // remaining tail in the same way as Godot's resize(current_step + 1).
    this.#index=this.#parallel?Math.max(0,this.#index):this.#index+1
    while(this.#groups.length>this.#index+1)for(const dropped of this.#groups.pop()!)dropped[release]()
    while(this.#groups.length<=this.#index)this.#groups.push([])
    this.#groups[this.#index].push(t)
    this.#parallel=this.#defaultParallel
    return t
  }
  tween_interval(duration:number){return this.#append(new IntervalTweener(duration))}
  tween_callback(fn:()=>void){
    if(typeof fn!=='function')throw Error('Invalid callback')
    return this.#append(new CallbackTweener(fn))
  }
  tween_await(signal:Signal<any[]>){
    if(typeof GDMINI_TWEEN_AWAIT==='undefined'||GDMINI_TWEEN_AWAIT){
      this.#checkAppend()
      if(!(signal instanceof Signal))throw TypeError('Expected a Signal')
      return this.#append(new AwaitTweener(signal))
    }
    throw Error('Tween await feature is disabled')
  }
  #contains(tween:Tween):boolean{
    if(tween===this)return true
    if(this.#children)for(const child of this.#children)if(child.#contains(tween))return true
    return false
  }
  tween_subtween(child:TweenHandle){
    if(typeof GDMINI_TWEEN_SUBTWEEN==='undefined'||GDMINI_TWEEN_SUBTWEEN){
      this.#checkAppend()
      if(!(child instanceof Tween)||child.#contains(this))throw TypeError('Invalid or cyclic subtween')
      child.#detach?.()
      child.#detach=undefined
      this.#children??=new Set()
      this.#children.add(child)
      return this.#append(new SubtweenTweener(child))
    }
    throw Error('Subtween feature is disabled')
  }
  tween_method<T extends TweenValue>(fn:(value:T)=>void,from:T,to:T,duration:number,integral=false,typedPacked=false){
    if(typeof GDMINI_TWEEN_METHOD==='undefined'||GDMINI_TWEEN_METHOD){
      if(typeof fn!=='function')throw TypeError('Invalid tween method')
      return this.#append(new MethodTweener(fn,from,to,duration,this.#trans,this.#ease,integral,typedPacked))
    }
    throw Error('Tween method feature is disabled')
  }
  tween_property(target:GDObject,key:string,to:TweenValue,duration:number,integral=false,proof?:symbol){
    if(typeof GDMINI_TWEEN!=='undefined'&&GDMINI_TWEEN&&proof!==linkedPath)
      throw TypeError('Expected a linked tween property')
    if(!target)throw TypeError('Invalid tween target')
    return this.#append(new PropertyTweener(target,key,to,duration,this.#trans,this.#ease,integral))
  }
  pause(){this.#running=false}
  play(){
    if(!this.is_valid()||this.#completed)throw Error('Cannot resume an invalid or finished tween')
    this.#running=true
  }
  stop(){this.#started=this.#running=this.#completed=false;this.#elapsed=0}
  kill(){
    this.#running=false;this.#completed=true;this.#dispatch=undefined
    if(this.#children)for(const child of this.#children)child.kill()
  }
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
    this.#inStep=true
    try{
      if(!this.#started){
        if(!this.#groups.length)return false
        this.#index=this.#iterations=0;this.#elapsed=0
        this.#prepare();this.#started=true
      }
      let remaining=seconds(dt*this.#speed)
      this.#elapsed+=remaining
      let cycleTime=remaining
      while(this.#running&&remaining>0){
        let next=remaining,active=false
        for(const t of this.#groups[this.#index]){
          const rest=t[tick](remaining)
          if(rest===undefined)active=true
          else next=Math.min(next,rest)
        }
        if(active)break
        remaining=next
        this.step_finished.emit(this.#index)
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

// The two compilers pass only linked paths. Keep the proof outside Variant
// and Callable dispatch so an indirect call cannot supply a different path.
export function linkedTweenProperty(tween:Tween,target:GDObject,key:string,to:TweenValue,duration:number,integral=false){
  if(!(tween instanceof Tween))throw TypeError('Expected Tween')
  return tween.tween_property(target,key,to,duration,integral,linkedPath)
}

/** One service per game. A tween created by another tween is not revisited
 * within the current iteration. Node callbacks precede this stage. */
export class TweenSystem implements TweenScheduler {
  readonly #pending=new Set<Tween>()
  getProcessed(){return [...this.#pending]}
  create(dispatch:Dispatch){
    const tween=new Tween()
    tween[schedule](dispatch,()=>this.#pending.delete(tween))
    this.#pending.add(tween)
    return tween
  }
  step(physics:boolean,delta:number,paused=false,unscaled=delta){
    for(const tween of [...this.#pending]){
      if(this.#pending.has(tween)&&!tween[advance](delta,physics,paused,unscaled)){
        this.#pending.delete(tween)
        tween[unregister]()
      }
    }
  }
}
