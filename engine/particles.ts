import {CanvasItem,Node2D} from './canvas.js'
import {Signal} from './object.js'
import {entered,internalActive,internalStep} from './tree.js'
import {Color,Vector2,colorProduct,markPacked} from './value.js'
import {accessors} from './accessors.js'
import {RandomStream} from './random.js'
import {compose,identity} from './affine.js'
import type {Affine,DrawCommand,Texture} from './ports.js'

type Particle={active:boolean;x:number;y:number;vx:number;vy:number;age:number;life:number;scaleRand:number;
  seed:number;state:number;angleRand:number;offsetRand:number;rotation:number;phase:number;hueRand:number;
  initial?:Color;base?:Color}
const f=Math.fround
const unit=new Vector2(1,1)
const lerp=(a:number,b:number,t:number)=>f(a+f(f(b-a)*t))

// RandomNumberGenerator.randf() uses two PCG words to form a binary32
// mantissa and exponent. The global GDScript randf() follows a different path.
function sample(rng:RandomStream){
  const bits=rng.randi()
  if(!bits)return 0
  return f((rng.randi()|0x80000001)>>>0)*2**(-32-Math.clz32(bits))
}
function phaseJitter(value:number){
  for(let n=0;n<2;n++)value=Math.imul(value^(value>>>16),0x45d9f3b)
  return ((value^(value>>>16))&65535)/65536
}
function nonnegative(value:number,label:string){
  if(!(value>=0&&Number.isFinite(value)))throw RangeError('Invalid '+label)
  return value
}

declare const GDMINI_PARTICLE_MOTION:boolean
type CurveSampler={sample(offset:number):number}
type GradientSampler={sample(offset:number):Color}
const params=['initial_velocity','angular_velocity','orbit_velocity','linear_accel','radial_accel',
  'tangential_accel','damping','angle','scale_amount','hue_variation','anim_speed','anim_offset']
function parameter(i:number){
  if(!Number.isInteger(i)||!params[i])throw RangeError('Invalid CPU particle parameter')
  return params[i]
}
let registered=false
function randStep(p:Particle){
  // Per-particle acceleration/rotation use a seed-local Park-Miller sequence,
  // separate from the PCG sequence consumed when a particle spawns.
  let n=(p.state|0)||305420679
  const q=Math.trunc(n/127773)
  n=16807*(n-q*127773)-2836*q
  if(n<0)n+=2147483647
  p.state=n
  return f((n&65535)/65535)
}
class MotionEmitter extends Node2D {
  #shape=0
  #radius=1
  #params=new Float32Array(20)
  #points:Vector2[]=[]
  #normals:Vector2[]=[]
  #colors:Color[]=[]
  particle_flag_align_y=false
  emission_rect_extents=new Vector2(1,1)
  emission_ring_inner_radius=f(.8)
  emission_ring_radius=1
  angular_velocity_curve:CurveSampler|null=null
  orbit_velocity_curve:CurveSampler|null=null
  linear_accel_curve:CurveSampler|null=null
  radial_accel_curve:CurveSampler|null=null
  tangential_accel_curve:CurveSampler|null=null
  damping_curve:CurveSampler|null=null
  angle_curve:CurveSampler|null=null
  scale_amount_curve:CurveSampler|null=null
  hue_variation_curve:CurveSampler|null=null
  anim_speed_curve:CurveSampler|null=null
  anim_offset_curve:CurveSampler|null=null
  private initial_velocity_curve:CurveSampler|null=null
  split_scale=false
  scale_curve_x:CurveSampler|null=null
  scale_curve_y:CurveSampler|null=null
  color_ramp:GradientSampler|null=null
  color_initial_ramp:GradientSampler|null=null
  constructor(){
    super()
    if(registered)return
    registered=true
    accessors(MotionEmitter,'emission_points emission_normals emission_colors emission_ring_inner_radius emission_ring_radius '+
      'split_scale scale_curve_x scale_curve_y color_ramp color_initial_ramp')
  }
  get emission_points(){return markPacked(this.#points.slice(),35)}
  set emission_points(v:Vector2[]){this.#points=v.slice()}
  get emission_normals(){return markPacked(this.#normals.slice(),35)}
  set emission_normals(v:Vector2[]){this.#normals=v.slice()}
  get emission_colors(){return markPacked(this.#colors.slice(),37)}
  set emission_colors(v:Color[]){this.#colors=v.slice()}
  get_particle_flag(i:number){return i===0&&this.particle_flag_align_y}
  set_particle_flag(i:number,flag:boolean){if(i===0)this.particle_flag_align_y=flag}
  get_param_min(i:number):number{return (this as any)[parameter(i)+'_min']}
  get_param_max(i:number):number{return (this as any)[parameter(i)+'_max']}
  set_param_min(i:number,n:number){(this as any)[parameter(i)+'_min']=n}
  set_param_max(i:number,n:number){(this as any)[parameter(i)+'_max']=n}
  get_param_curve(i:number):CurveSampler|null{return (this as any)[parameter(i)+'_curve']}
  set_param_curve(i:number,c:CurveSampler|null){(this as any)[parameter(i)+'_curve']=c}
  convert_from_particles(gpu:Record<string,any>){
    if(typeof gpu?.emit_particle!=='function')throw TypeError('Expected a GPUParticles2D')
    for(const name of ['amount','lifetime','one_shot','preprocess','explosiveness','randomness','local_coords',
      'fixed_fps','fract_delta','speed_scale','texture','emitting'])(this as any)[name]=gpu[name]
    if(gpu.draw_order<=1)(this as any).draw_order=gpu.draw_order
    if(gpu.material)this.material=gpu.material
    const material=gpu.process_material
    if(!material)return
    for(const key of ['spread','color','lifetime_randomness','emission_shape','emission_sphere_radius',
      'emission_ring_inner_radius','emission_ring_radius','particle_flag_align_y'])(this as any)[key]=material[key]
    for(const key of ['direction','gravity'])(this as any)[key]=new Vector2(material[key].x,material[key].y)
    this.emission_rect_extents=new Vector2(material.emission_box_extents.x,material.emission_box_extents.y)
    this.color_ramp=material.color_ramp?.gradient??null
    this.color_initial_ramp=material.color_initial_ramp?.gradient??null
    for(let i=0;i<params.length;i++){
      this.set_param_min(i,material.get_param_min(i));this.set_param_max(i,material.get_param_max(i))
      const tex=material.get_param_texture(i)
      if(tex?.curve)this.set_param_curve(i,tex.curve)
      if(i===8&&tex&&'curve_x' in tex){
        this.split_scale=true
        this.scale_curve_x=tex.curve_x;this.scale_curve_y=tex.curve_y
      }
    }
  }
  get emission_shape(){return this.#shape}
  set emission_shape(v:number){
    if(!Number.isInteger(v)||v<0||v>6)throw RangeError('Unsupported particle emission shape')
    this.#shape=v
  }
  get emission_sphere_radius(){return this.#radius}
  set emission_sphere_radius(v:number){this.#radius=nonnegative(f(v),'particle radius')}
  get_emission_shape(){return this.emission_shape}
  set_emission_shape(v:number){this.emission_shape=v}
  get_emission_sphere_radius(){return this.emission_sphere_radius}
  set_emission_sphere_radius(v:number){this.emission_sphere_radius=v}
  get_emission_rect_extents(){return this.emission_rect_extents}
  set_emission_rect_extents(v:Vector2){this.emission_rect_extents=v}
  #limit(i:number,v:number){
    if(!Number.isFinite(f(v)))throw RangeError('Invalid particle parameter')
    this.#params[i]=v
    if(i&1)this.#params[i-1]=Math.min(v,this.#params[i-1])
    else this.#params[i+1]=Math.max(v,this.#params[i+1])
  }
  get angular_velocity_min(){return this.#params[0]}
  set angular_velocity_min(v:number){this.#limit(0,v)}
  get angular_velocity_max(){return this.#params[1]}
  set angular_velocity_max(v:number){this.#limit(1,v)}
  get orbit_velocity_min(){return this.#params[2]}
  set orbit_velocity_min(v:number){this.#limit(2,v)}
  get orbit_velocity_max(){return this.#params[3]}
  set orbit_velocity_max(v:number){this.#limit(3,v)}
  get tangential_accel_min(){return this.#params[4]}
  set tangential_accel_min(v:number){this.#limit(4,v)}
  get tangential_accel_max(){return this.#params[5]}
  set tangential_accel_max(v:number){this.#limit(5,v)}
  get angle_min(){return this.#params[6]}
  set angle_min(v:number){this.#limit(6,v)}
  get angle_max(){return this.#params[7]}
  set angle_max(v:number){this.#limit(7,v)}
  get anim_speed_min(){return this.#params[8]}
  set anim_speed_min(v:number){this.#limit(8,v)}
  get anim_speed_max(){return this.#params[9]}
  set anim_speed_max(v:number){this.#limit(9,v)}
  get anim_offset_min(){return this.#params[10]}
  set anim_offset_min(v:number){this.#limit(10,v)}
  get anim_offset_max(){return this.#params[11]}
  set anim_offset_max(v:number){this.#limit(11,v)}
  get linear_accel_min(){return this.#params[12]}
  set linear_accel_min(v:number){this.#limit(12,v)}
  get linear_accel_max(){return this.#params[13]}
  set linear_accel_max(v:number){this.#limit(13,v)}
  get radial_accel_min(){return this.#params[14]}
  set radial_accel_min(v:number){this.#limit(14,v)}
  get radial_accel_max(){return this.#params[15]}
  set radial_accel_max(v:number){this.#limit(15,v)}
  get damping_min(){return this.#params[16]}
  set damping_min(v:number){this.#limit(16,v)}
  get damping_max(){return this.#params[17]}
  set damping_max(v:number){this.#limit(17,v)}
  get hue_variation_min(){return this.#params[18]}
  set hue_variation_min(v:number){this.#limit(18,v)}
  get hue_variation_max(){return this.#params[19]}
  set hue_variation_max(v:number){this.#limit(19,v)}
  protected emitPoint(p:Particle,m:Affine,rng:RandomStream){
    let x=0,y=0
    p.base=undefined
    if(this.#shape===1||this.#shape===2){
      const sphere=this.#shape===2,s=sphere?sample(rng):0
      const t=f(2*Math.PI*sample(rng))
      const radius=f(this.#radius*(sphere?Math.sqrt(1-s*s):sample(rng)))
      x=f(f(Math.cos(t))*radius);y=f(f(Math.sin(t))*radius)
    }else if(this.#shape===3){
      // The pinned Windows oracle consumes the two constructor arguments
      // right-to-left. Swapping them changes fixed-seed positions substantially.
      y=f(f(2*sample(rng)-1)*this.emission_rect_extents.y)
      x=f(f(2*sample(rng)-1)*this.emission_rect_extents.x)
    }else if((this.#shape===4||this.#shape===5)&&this.#points.length){
      const count=this.#points.length,i=rng.randi()%count
      x=this.#points[i].x;y=this.#points[i].y
      if(this.#shape===5&&this.#normals.length===count){
        const n=this.#normals[i],vx=p.vx
        p.vx=f(f(vx*n.x)+f(p.vy*n.y));p.vy=f(f(vx*n.y)-f(p.vy*n.x))
      }
      if(this.#colors.length===count)p.base=this.#colors[i]
    }else if(this.#shape===6){
      const a=2*Math.PI*sample(rng),r=this.emission_ring_radius**2,s=this.emission_ring_inner_radius**2
      const radius=Math.sqrt(s+(r-s)*sample(rng))
      x=f(Math.cos(a)*radius);y=f(Math.sin(a)*radius)
    }
    p.x=f(p.x+f(f(m[0]*x)+f(m[2]*y)))
    p.y=f(p.y+f(f(m[1]*x)+f(m[3]*y)))
    const factor=this.angle_curve?.sample(0)??1
    p.rotation=f(factor*lerp(this.angle_min,this.angle_max,p.angleRand)*Math.PI/180)
    p.phase=f(factor*lerp(this.anim_offset_min,this.anim_offset_max,p.offsetRand))
  }
  protected animateParticle(p:Particle,m:Affine,dt:number,gravity:Vector2,lifetime:number){
    p.state=p.seed
    const t=p.life?f(p.age/p.life):0
    let ax=gravity.x,ay=gravity.y
    if(p.vx||p.vy){
      const len=f(Math.sqrt(f(f(p.vx*p.vx)+f(p.vy*p.vy))))
      const force=f((this.linear_accel_curve?.sample(t)??1)*lerp(this.linear_accel_min,this.linear_accel_max,randStep(p)))
      if(len){ax=f(ax+f(f(p.vx/len)*force));ay=f(ay+f(f(p.vy/len)*force))}
    }
    const dx=f(p.x-m[4]),dy=f(p.y-m[5])
    const radius=f(Math.sqrt(f(f(dx*dx)+f(dy*dy))))
    if(radius>0){
      const radial=f((this.radial_accel_curve?.sample(t)??1)*lerp(this.radial_accel_min,this.radial_accel_max,randStep(p)))
      ax=f(ax+f(f(dx/radius)*radial));ay=f(ay+f(f(dy/radius)*radial))
      const accel=f((this.tangential_accel_curve?.sample(t)??1)*lerp(this.tangential_accel_min,this.tangential_accel_max,randStep(p)))
      ax=f(ax-f(f(dy/radius)*accel));ay=f(ay+f(f(dx/radius)*accel))
    }
    p.vx=f(p.vx+f(ax*f(dt)));p.vy=f(p.vy+f(ay*f(dt)))
    const orbit=f((this.orbit_velocity_curve?.sample(t)??1)*lerp(this.orbit_velocity_min,this.orbit_velocity_max,randStep(p)))
    if(orbit!==0){
      const angle=f(-orbit*dt*2*Math.PI),c=f(Math.cos(angle)),s=f(Math.sin(angle))
      p.x=f(f(p.x-dx)+f(f(c*dx)-f(s*dy)));p.y=f(f(p.y-dy)+f(f(s*dx)+f(c*dy)))
    }
    if(this.initial_velocity_curve){
      const len=f(Math.sqrt(f(f(p.vx*p.vx)+f(p.vy*p.vy)))),speed=this.initial_velocity_curve.sample(t)
      if(len){p.vx=f(f(p.vx/len)*speed);p.vy=f(f(p.vy/len)*speed)}
    }
    const damping=this.damping_curve?.sample(t)??1
    if(this.damping_max+damping>0){
      const len=f(Math.sqrt(f(f(p.vx*p.vx)+f(p.vy*p.vy))))
      const damp=f(damping*lerp(this.damping_min,this.damping_max,randStep(p)))
      const next=Math.max(0,f(len-damp*dt))
      if(len){p.vx=f(f(p.vx/len)*next);p.vy=f(f(p.vy/len)*next)}
    }
    const speed=f((this.angular_velocity_curve?.sample(t)??1)*lerp(this.angular_velocity_min,this.angular_velocity_max,randStep(p)))
    const base=f((this.angle_curve?.sample(t)??1)*lerp(this.angle_min,this.angle_max,p.angleRand))
    p.rotation=f(f(base+f(p.age/lifetime)*lifetime*speed)*Math.PI/180)
    const rate=f((this.anim_speed_curve?.sample(t)??1)*lerp(this.anim_speed_min,this.anim_speed_max,randStep(p)))
    p.phase=f(f((this.anim_offset_curve?.sample(t)??1)*lerp(this.anim_offset_min,this.anim_offset_max,p.offsetRand))+f(t*rate))
  }
  protected particleColor(p:Particle,t:number,base:Color){
    let color=this.color_ramp?colorProduct(base,this.color_ramp.sample(t)):base
    const hue=(this.hue_variation_curve?.sample(t)??0)*lerp(this.hue_variation_min,this.hue_variation_max,p.hueRand)
    if(hue){
      const {r,g,b,a}=color,c=Math.cos(hue*2*Math.PI),s=Math.sin(hue*2*Math.PI)
      color=new Color(
        r*(.299+.701*c+.168*s)+g*(.299-.299*c-.328*s)+b*(.299-.300*c+1.25*s),
        r*(.587-.587*c+.330*s)+g*(.587+.413*c+.035*s)+b*(.587-.588*c-1.05*s),
        r*(.114-.114*c-.497*s)+g*(.114-.114*c+.292*s)+b*(.114+.886*c-.203*s),a)
    }
    if(p.base)color=colorProduct(color,p.base)
    return p.initial?colorProduct(color,p.initial):color
  }
}
const ParticleBase=(typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION?
  MotionEmitter:Node2D) as typeof MotionEmitter

/** The simulation advances from the scene clock,
 * never from presentation. Slots are allocated on first emission and reused. */
export class CPUParticles2D extends ParticleBase {
  readonly finished=new Signal(this)
  one_shot=false
  use_fixed_seed=false
  fract_delta=true
  local_coords=false
  explosiveness=0
  randomness=0
  lifetime_randomness=0
  direction=new Vector2(1,0)
  spread=45
  gravity=new Vector2(0,980)
  color=new Color(1,1,1,1)
  readonly #rng=new RandomStream()
  #seed=this.#rng.randi()
  #amount=8
  #emitting=true
  #active=true
  #scheduled=false
  #lifetime=1
  #fixed=0
  #preprocess=0
  #speed=1
  #order=0
  #minVelocity=0
  #maxVelocity=0
  #minScale=1
  #maxScale=1
  #texture:Texture|null=null
  #time=0
  #cycle=0
  #remainder=0
  #request=0
  #residual=0
  readonly #slots:Particle[]=[]

  get amount(){return this.#amount}
  set amount(v:number){
    if(!Number.isInteger(v)||v<1||v>2147483647)throw RangeError('Invalid particle amount')
    this.#amount=v
    this.#slots.length=0
  }
  get lifetime(){return this.#lifetime}
  set lifetime(v:number){
    if(!(v>0&&Number.isFinite(v)))throw RangeError('Invalid particle lifetime')
    this.#lifetime=v
  }
  get fixed_fps(){return this.#fixed}
  set fixed_fps(v:number){
    if(!Number.isInteger(v)||v<0||v>2147483647)throw RangeError('Invalid particle fixed_fps')
    this.#fixed=v
  }
  get speed_scale(){return this.#speed}
  set speed_scale(v:number){this.#speed=nonnegative(v,'speed_scale')}
  get preprocess(){return this.#preprocess}
  set preprocess(v:number){this.#preprocess=nonnegative(v,'preprocess')}
  get draw_order(){return this.#order}
  set draw_order(v:number){
    if(v!==0&&v!==1)throw RangeError('Unsupported particle draw order')
    this.#order=v
  }
  get seed(){return this.#seed}
  set seed(v:number){this.#seed=v>>>0}
  get texture(){return this.#texture}
  set texture(v:Texture|null){
    if(v&&(!v.asset||v.source))throw TypeError('Particles require a base texture')
    this.#texture=v
  }
  get initial_velocity_min(){return this.#minVelocity}
  set initial_velocity_min(v:number){
    this.#minVelocity=f(v);this.#maxVelocity=Math.max(this.#minVelocity,this.#maxVelocity)
  }
  get initial_velocity_max(){return this.#maxVelocity}
  set initial_velocity_max(v:number){
    this.#maxVelocity=f(v);this.#minVelocity=Math.min(this.#minVelocity,this.#maxVelocity)
  }
  get scale_amount_min(){return this.#minScale}
  set scale_amount_min(v:number){this.#minScale=f(v);this.#maxScale=Math.max(this.#minScale,this.#maxScale)}
  get scale_amount_max(){return this.#maxScale}
  set scale_amount_max(v:number){this.#maxScale=f(v);this.#minScale=Math.min(this.#minScale,this.#maxScale)}

  get emitting(){return this.#emitting}
  set emitting(value:boolean){
    if(value===this.#emitting)return
    this.#emitting=value
    if(!value)return
    if(this.one_shot&&!this.use_fixed_seed)this.#seed=this.#rng.randi()
    this.#start()
  }
  #start(){
    this.#active=true
    this.#scheduled=true
    if(!this.#time)this.#advance()
  }
  restart(keep_seed=false){
    this.#time=this.#remainder=this.#cycle=0
    for(const p of this.#slots)if(p)p.active=false
    if(!keep_seed&&!this.use_fixed_seed)this.#seed=this.#rng.randi()
    this.#emitting=true
    this.#start()
  }
  request_particles_process(seconds:number,residual=0){
    this.#request=nonnegative(f(seconds),'particle request')
    this.#residual=nonnegative(f(residual),'particle residual')
    this.#advance()
  }
  [entered](){super[entered]();this.#scheduled=this.#emitting}
  [internalActive](physics:boolean){return !physics&&this.#scheduled}
  [internalStep](_physics:boolean,delta:number){this.#advance(delta)}

  #advance(dt?:number){
    if(!this.is_visible_in_tree())return
    if(!this.#active&&!this.#emitting){
      this.#scheduled=false
      this.#time=this.#remainder=this.#cycle=0
      return
    }
    // Explicit requests and warm-up use the same fixed simulation increment
    // even when speed_scale is zero. Only the normal clock is time-scaled.
    const interval=1/(this.#fixed||30)
    if(this.#time===0&&this.#preprocess>0)this.#simulate(f(this.#preprocess),f(interval))
    if(this.#request>0){
      this.#emitting=true
      this.#simulate(this.#request,f(interval))
    }
    if(this.#residual>0){
      this.#emitting=false
      this.#simulate(this.#residual,f(interval))
    }
    this.#request=this.#residual=0
    const elapsed=dt??this.get_tree().processDelta
    if(this.#fixed){
      this.#remainder+=Math.max(0,Math.min(.1,elapsed))
      while(this.#remainder>=interval){
        this.#remainder-=interval
        this.#step(interval*this.#speed)
      }
    }else this.#step(elapsed*this.#speed)
  }
  #simulate(seconds:number,interval:number){
    while(seconds>0){
      const next=f(seconds-interval)
      if(next===seconds)throw RangeError('Particle simulation increment is too small')
      this.#step(Math.min(seconds,interval))
      seconds=next
    }
  }
  #spawn(i:number,m:Affine){
    const rng=this.#rng
    const seed=(this.#seed+2*i+this.#cycle)>>>0
    rng.seed(seed)
    const angleRand=sample(rng)
    const scaleRand=sample(rng)
    const hueRand=sample(rng)
    const offsetRand=sample(rng)
    const initial=(typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION)&&this.color_initial_ramp?this.color_initial_ramp.sample(sample(rng)):undefined
    const angle=f(f(Math.atan2(this.direction.y,this.direction.x))+
      (sample(rng)*2-1)*f(this.spread)*Math.PI/180)
    const speed=lerp(this.#minVelocity,this.#maxVelocity,sample(rng))
    const vx=f(f(Math.cos(angle))*speed),vy=f(f(Math.sin(angle))*speed)
    const p=this.#slots[i]??={active:true,x:0,y:0,vx:0,vy:0,age:0,life:0,scaleRand,
      seed,state:0,angleRand,offsetRand,hueRand,rotation:0,phase:0}
    p.active=true;p.age=0;p.scaleRand=scaleRand
    p.life=this.#lifetime*f(1-sample(rng)*this.lifetime_randomness)
    p.x=f(m[4]);p.y=f(m[5]);p.vx=vx;p.vy=vy
    if(typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION){
      p.seed=seed;p.angleRand=angleRand;p.offsetRand=offsetRand;p.initial=initial;p.hueRand=hueRand
      this.emitPoint(p,m,rng)
    }
    const x=p.vx,y=p.vy
    p.vx=f(f(m[0]*x)+f(m[2]*y));p.vy=f(f(m[1]*x)+f(m[3]*y))
    return p
  }
  #step(delta:number){
    const lifetime=this.#lifetime,prev=this.#time
    this.#time+=delta
    // The endpoint is inclusive. A one-shot stops scheduling new births at
    // the wrap, while previously born particles continue until they expire.
    if(this.#time>lifetime){
      this.#time%=lifetime
      this.#cycle++
      if(this.one_shot)this.#emitting=false
    }
    const time=this.#time,m=this.local_coords?identity:this.globalMatrix()
    const regular=1-f(this.explosiveness)
    let alive=false
    for(let i=0;i<this.#amount;i++){
      let p=this.#slots[i]
      if(!this.#emitting&&!p?.active)continue
      let phase=i/this.#amount
      if(this.randomness>0){
        const cycle=this.#cycle-Number(phase>=time/lifetime)
        phase+=f(this.randomness)*phaseJitter(Math.imul(cycle,this.#amount)+i)/this.#amount
      }
      const birth=phase*regular*lifetime
      let dt=delta
      const wrapped=time<=prev&&delta>0
      const spawn=time>prev?birth>=prev&&birth<time:wrapped&&(birth>=prev||birth<time)
      if(spawn&&this.fract_delta)dt=(wrapped&&birth>=prev?lifetime:0)+time-birth
      if(spawn||(p&&p.age*regular>p.life)){
        if(!this.#emitting){p.active=false;continue}
        p=this.#spawn(i,m)
      }else if(!p?.active)continue
      else if(p.age>=p.life)p.active=false
      else{
        p.age+=dt
        if(typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION)this.animateParticle(p,m,dt,this.gravity,lifetime)
        else {
          p.vx=f(p.vx+f(this.gravity.x*f(dt)))
          p.vy=f(p.vy+f(this.gravity.y*f(dt)))
          // Godot's zero-damping path still normalizes and rescales the velocity.
          const length=f(Math.sqrt(f(f(p.vx*p.vx)+f(p.vy*p.vy))))
          if(length>0){p.vx=f(f(p.vx/length)*length);p.vy=f(f(p.vy/length)*length)}
        }
      }
      p.x=f(p.x+f(p.vx*f(dt)))
      p.y=f(p.y+f(p.vy*f(dt)))
      alive=true
    }
    if(time>=.00001&&this.#active&&!alive){
      this.#active=false
      this.finished.emit()
    }
  }
  drawCommands(matrix:Affine,out:DrawCommand[]){
    const basis=this.local_coords?matrix:this.canvasMatrix()
    const texture=this.#texture
    let columns=1,rows=1,loop=false
    if((typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION)&&texture){
      let item:CanvasItem=this
      while(item.use_parent_material){
        const parent=item.get_parent()
        if(!(parent instanceof CanvasItem))break
        item=parent
      }
      const material=item.material
      if(material&&'particles_animation' in material&&material.particles_animation){
        columns=material.particles_anim_h_frames;rows=material.particles_anim_v_frames
        loop=material.particles_anim_loop
      }
    }
    const width=texture?texture.width/columns:1,height=texture?texture.height/rows:1
    const offset=texture?new Vector2(-width*.5,-height*.5):null
    const slots=this.#order===1?this.#slots.filter(p=>p.active).sort((a,b)=>b.age-a.age):this.#slots
    for(const p of slots){
      if(!p?.active)continue
      const t=p.life?f(p.age/p.life):0
      const size=lerp(this.#minScale,this.#maxScale,p.scaleRand)
      let sx=size,sy=size,c=1,s=0,color=this.color
      if(typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION){
        if(this.split_scale){
          sx=f(size*(this.scale_curve_x?.sample(t)??1));sy=f(size*(this.scale_curve_y?.sample(t)??1))
        }else if(this.scale_amount_curve)sx=sy=f(size*this.scale_amount_curve.sample(t))
        if(this.particle_flag_align_y){
          const len=Math.hypot(p.vx,p.vy)
          if(len){c=f(p.vy/len);s=f(p.vx/len)}
        }else if(p.rotation){c=f(Math.cos(p.rotation));s=f(Math.sin(p.rotation))}
        color=this.particleColor(p,t,color)
      }
      sx=Math.max(.00001,sx);sy=Math.max(.00001,sy)
      const a=f(c*sx),b=f(-s*sx),u=f(s*sy),v=f(c*sy)
      if(texture){
        const transform=compose(basis,[a,b,u,v,p.x,p.y])
        const count=columns*rows
        let image=texture
        if((typeof GDMINI_PARTICLE_MOTION==='undefined'||GDMINI_PARTICLE_MOTION)&&count>1){
          const frame=Math.floor(f(p.phase*count))
          const i=loop?((frame%count)+count)%count:Math.max(0,Math.min(count-1,frame))
          image={asset:texture.asset,width,height,source:[(i%columns)*width,Math.floor(i/columns)*height,width,height],
            filterClip:true,runtimePixels:texture.runtimePixels?.bind(texture),canvasMaps:texture.canvasMaps}
        }
        out.push({kind:'image',texture:image,transform,offset:offset!,tint:color})
      }else{
        const transform=compose(basis,[a,b,u,v,p.x-(a+u)/2,p.y-(b+v)/2])
        out.push({kind:'rect',transform,size:unit,color})
      }
    }
  }

  set_emitting(v:boolean){this.emitting=v}
  is_emitting(){return this.emitting}
  set_amount(v:number){this.amount=v}
  get_amount(){return this.amount}
  set_lifetime(v:number){this.lifetime=v}
  get_lifetime(){return this.lifetime}
  set_one_shot(v:boolean){this.one_shot=v}
  get_one_shot(){return this.one_shot}
  set_texture(v:Texture|null){this.texture=v}
  get_texture(){return this.texture}
  set_pre_process_time(v:number){this.preprocess=v}
  get_pre_process_time(){return this.preprocess}
  set_speed_scale(v:number){this.speed_scale=v}
  get_speed_scale(){return this.speed_scale}
  set_use_fixed_seed(v:boolean){this.use_fixed_seed=v}
  get_use_fixed_seed(){return this.use_fixed_seed}
  set_seed(v:number){this.seed=v}
  get_seed(){return this.seed}
  set_explosiveness_ratio(v:number){this.explosiveness=f(v)}
  get_explosiveness_ratio(){return this.explosiveness}
  set_randomness_ratio(v:number){this.randomness=f(v)}
  get_randomness_ratio(){return this.randomness}
  set_lifetime_randomness(v:number){this.lifetime_randomness=v}
  get_lifetime_randomness(){return this.lifetime_randomness}
  set_fixed_fps(v:number){this.fixed_fps=v}
  get_fixed_fps(){return this.fixed_fps}
  set_fractional_delta(v:boolean){this.fract_delta=v}
  get_fractional_delta(){return this.fract_delta}
  set_use_local_coordinates(v:boolean){this.local_coords=v}
  get_use_local_coordinates(){return this.local_coords}
  set_draw_order(v:number){this.draw_order=v}
  get_draw_order(){return this.draw_order}
  set_direction(v:Vector2){this.direction=v}
  get_direction(){return this.direction}
  set_spread(v:number){this.spread=f(v)}
  get_spread(){return this.spread}
  set_gravity(v:Vector2){this.gravity=v}
  get_gravity(){return this.gravity}
  set_color(v:Color){this.color=v}
  get_color(){return this.color}
}
