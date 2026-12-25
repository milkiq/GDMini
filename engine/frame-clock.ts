// 4.8 MainTimerSync timing rules adapted from main/main_timer_sync.cpp (Godot MIT).
// This clock consumes elapsed time only. Timestamps and pause/resume live in the host.
const width=12
function clamp(n:number,lo:number,hi:number){return n<lo?lo:n>hi?hi:n}
export class FrameClock {
  // Engine._process_step is sampled before max_physics_steps can discard time.
  unscaledDelta=0
  #accum=0
  get interpolationFraction(){return Math.fround(this.#accum*this.hz)}
  #debt=0
  #recent=Int32Array.from({length:width},(_,i)=>i)
  #usual=this.#recent.slice()
  get jitter(){return this.timing?.physics_jitter_fix??this.initialJitter}
  private readonly initialJitter:number
  constructor(readonly hz:number,jitter=0.5,readonly maximum=8,private readonly timing?:{readonly physics_jitter_fix:number}){
    this.initialJitter=jitter
    if(!Number.isInteger(hz)||hz<=0||!Number.isFinite(jitter)||jitter<0||
       !Number.isInteger(maximum)||maximum<1)throw RangeError('Invalid clock configuration')
  }
  advance(elapsed:number) {
    if(!Number.isFinite(elapsed)||elapsed<0)throw RangeError('Invalid elapsed time')
    if(!elapsed){this.unscaledDelta=0;return {steps:0,delta:0}}
    const hz=this.hz,dt=1/hz,j=this.jitter
    const raw=elapsed+this.#debt
    this.#accum+=raw
    const ticks=this.#accum*hz
    let steps=Math.floor(ticks)
    const usual=this.#usual, recent=this.#recent
    let lower=usual[0],upper=lower+1,adjust=false
    for(let i=1;i<width;i++){
      const next=usual[i]-recent[i-1]
      if(next>upper||next+1<lower){adjust=true;break}
      lower=Math.max(lower,next);upper=Math.min(upper,next+1)
    }
    if(steps<lower){
      steps=Math.min(lower,Math.floor(ticks+j))
      if(steps<lower)adjust=true
    }else if(steps>upper){
      steps=Math.max(upper,Math.floor(ticks-j))
      if(steps>upper)adjust=true
    }
    steps=Math.max(0,steps)
    this.#accum-=steps*dt
    for(let i=width-1;i>=0;i--){
      recent[i]=steps+(i?recent[i-1]:0)
      if(adjust)usual[i]=clamp(usual[i],recent[i]-1,recent[i])
    }
    const base=raw-this.#accum
    let min=usual[0],max=min+1,span=1
    for(;span<width;span++){
      const lo=usual[span]/(span+1),hi=(usual[span]+1)/(span+1)
      if(lo>max||hi<min)break
      min=Math.max(lo,min);max=Math.min(hi,max)
    }
    let delta=span>3?clamp(raw,min*dt,max*dt):raw
    delta=clamp(delta,raw-j*dt,raw+j*dt)
    delta=Math.max(1e-6,Math.fround(elapsed/8),clamp(delta,base,base+dt))
    this.#accum=delta-base
    if(this.#accum>dt){
      const extra=Math.floor(this.#accum*hz)
      steps+=extra;this.#accum-=extra*dt
    }
    this.#debt=raw-delta
    this.unscaledDelta=delta
    if(steps>this.maximum){
      delta-=(steps-this.maximum)*dt
      steps=this.maximum
    }
    return {steps,delta}
  }
}
