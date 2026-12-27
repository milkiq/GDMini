import {Signal} from '../object.js'
import {internalActive,internalStep} from '../tree.js'
import {Color,Vector3} from '../value.js'
import {color_from_hsv} from '../color-static.js'
import {RandomStream} from '../random.js'
import {Geometry3D} from './nodes.js'
import {Mesh} from './resources.js'
import {MultiMesh} from './multi-mesh.js'
import {AABB,Basis,Transform3D,back,one,up,rad,cross,dot,length,minus,normalized,plus,times} from './math.js'
import {hsv} from './values.js'
import {accessors} from './accessors.js'
import {ParticleMaterial,copySettings,settings,parameterMethods,emission,orthogonal,product,range,tau,
  velocityRatio,speedScale,initialScale} from './particle-parameters.js'
import type {World} from './contracts.js'

type Particle={
  slot:number,position:Vector3,velocity:Vector3,origin:Vector3,base:Basis,age:number,life:number,
  tint:Color,scale:Vector3,values:number[],custom?:Color,angle:number,movement:Vector3
}
type Manual={pose:Transform3D,velocity:Vector3,color:Color,custom:Color,flags:number}
type Settings=Record<string,any>
const white=/* @__PURE__ */new Color(1,1,1)
const multiply=(a:Color,b:Color)=>new Color(a.r*b.r,a.g*b.g,a.b*b.b,a.a*b.a)
const ramp=(texture:any,t:number)=>texture?.sample(t)??white
const scalar=(v:number|Vector3)=>v instanceof Vector3?v.x:v
const curve=(p:Settings,id:number,t:number)=>scalar(p.$curves[id]?.sample(t)??1)
function alignedY(y:Vector3,z:Vector3){
  y=normalized(y)
  const x=Math.abs(dot(y,z))<.999?normalized(cross(y,z)):orthogonal(y)
  return new Basis(x,y,normalized(cross(x,y)))
}
function tint(p:Settings,particle:Particle,t:number){
  let c=multiply(multiply(p.color,particle.tint),ramp(p.color_ramp,t))
  const hue=particle.values[9]*curve(p,9,t)
  if(hue){
    const {h,s,v}=hsv(c)
    c=color_from_hsv(((h+hue)%1+1)%1,s,v,c.a)
  }
  const alpha=p.alpha_curve?.sample(t)??1,emission=p.emission_curve?.sample(t)??1
  return new Color(c.r*emission,c.g*emission,c.b*emission,c.a*alpha)
}
function simulate(part:Particle,p:Settings,delta:number){
  if(!delta)return
  part.age+=delta
  if(part.age>=part.life)return
  const t=part.age/part.life,values=part.values
  let velocity=part.velocity,position=part.position
  const radial=minus(position,part.origin)
  let force:Vector3=p.gravity
  if(values[3])force=plus(force,times(normalized(velocity),values[3]*curve(p,3,t)))
  if(values[4])force=plus(force,times(normalized(radial),values[4]*curve(p,4,t)))
  if(values[5]){
    const axis=p.particle_flag_disable_z?back:p.gravity
    force=plus(force,times(normalized(cross(radial,axis)),values[5]*curve(p,5,t)))
  }
  if(values[2]){
    const axis=p.particle_flag_disable_z?back:up
    position=plus(part.origin,Basis.fromAxis(axis,-tau*values[2]*curve(p,2,t)*delta).transform(radial))
  }
  velocity=plus(velocity,times(force,delta))
  if(values[6]){
    const damp=values[6]*curve(p,6,t)*delta
    velocity=times(velocity,Math.max(0,1-damp/(p.particle_flag_damping_as_friction?1:length(velocity)||1)))
  }
  if(p.particle_flag_disable_z)velocity=new Vector3(velocity.x,velocity.y,0)
  let movement=velocity
  if(values[15])movement=plus(movement,times(normalized(radial),values[15]*curve(p,15,t)))
  if(p.$curves[16]){
    const dir=p.$curves[16].sample(t)
    if(dir instanceof Vector3)movement=plus(movement,times(dir,values[16]))
  }
  part.velocity=velocity
  const ratio=velocityRatio(p,t,length(movement))
  if(ratio!==1)movement=times(movement,ratio)
  if(p.particle_flag_disable_z)movement=new Vector3(movement.x,movement.y,0)
  part.movement=movement
  part.position=plus(position,times(movement,delta))
  part.angle+=values[1]*curve(p,1,t)*rad*delta
}

class Particles extends Geometry3D {
  readonly finished=new Signal(this)
  amount_ratio=1
  one_shot=false
  preprocess=0
  speed_scale=1
  explosiveness=0
  randomness=0
  use_fixed_seed=false
  seed=0
  fixed_fps=0
  interpolate=true
  fract_delta=true
  local_coords=false
  draw_order=0
  visibility_aabb=new AABB()
  transform_align=0
  draw_passes=1
  draw_pass_1:Mesh|null=null
  draw_pass_2:Mesh|null=null
  draw_pass_3:Mesh|null=null
  draw_pass_4:Mesh|null=null
  private $material:ParticleMaterial|null=null
  get process_material(){return this.$material}
  set process_material(value:ParticleMaterial|null){
    if(value&&!(value instanceof ParticleMaterial))throw TypeError('Expected ParticleProcessMaterial')
    this.$material=value
  }
  private $capacity=8
  private $elapsed=0
  private $residual=0
  private $requested=0
  private $initial=true
  private $wasEmitting=false
  private $running=false
  private $next:number[]=[]
  private $slots:(Particle|null)[]=[]
  private $manual=0
  private $previous?:Vector3
  private $velocity=new Vector3()
  private readonly $random=new RandomStream()
  private readonly $multi:MultiMesh
  private readonly $passes:Geometry3D[]=[]
  private readonly $gpu:boolean
  constructor(world:World,kind:string){
    super(world,kind)
    this.$gpu=kind==='GPUParticles3D'
    this.seed=this.$random.randi()
    this.lifetime=1
    this.cast_shadow=0
    settings(this)
    if(this.$gpu){
      this.fixed_fps=30
      this.visibility_aabb=new AABB(new Vector3(-4,-4,-4),new Vector3(8,8,8))
    }
    this.$multi=new MultiMesh(world,'MultiMesh')
    this.$multi.transform_format=1
    this.$multi.use_colors=true
    this.$multi.use_custom_data=true
  }
  get amount(){return this.$capacity}
  set amount(n:number){
    if(!Number.isInteger(n)||n<=0||n===this.$capacity)return
    this.$capacity=n;this.$initial=true
  }
  set_draw_pass_mesh(pass:number,mesh:Mesh|null){
    if(pass<0||pass>=this.draw_passes)throw RangeError('Invalid draw pass '+pass)
    this['draw_pass_'+(pass+1)]=mesh
  }
  get_draw_pass_mesh(pass:number){return this['draw_pass_'+(pass+1)]??null}
  private $settings():Settings{return this.$gpu?this.process_material??this:this}
  private $schedule(slot:number,start:number){
    const phase=(slot+this.randomness*this.$random.randf())/this.amount
    return start+phase*(1-this.explosiveness)*this.lifetime
  }
  private $reset(){
    this.$random.seed(this.seed>>>0)
    this.$elapsed=0;this.$residual=0;this.$manual=0
    this.$next=Array.from({length:this.amount},(_,i)=>this.$schedule(i,0))
    this.$slots=Array(this.amount).fill(null)
    this.$previous=this.global_position
    this.$wasEmitting=this.emitting;this.$running=this.emitting
    this.$initial=false
  }
  restart(keepSeed=false){
    if(!keepSeed&&!this.use_fixed_seed)this.seed=this.$random.randi()
    this.$requested=0;this.emitting=true;this.$initial=true
  }
  request_particles_process(time:number,residual=0){
    const next=this.$requested+Math.max(0,time+residual)
    if(!Number.isFinite(next))throw RangeError('Invalid particle advance')
    this.$requested=next
  }
  emit_particle(pose:Transform3D,velocity:Vector3,color:Color,custom:Color,flags:number){
    if(this.$initial)this.$reset()
    const i=this.$manual++%this.amount
    this.$slots[i]=this.$spawn(i,{pose,velocity,color,custom,flags})
    this.$running=true
  }
  private $spawn(slot:number,manual?:Manual):Particle{
    const p=this.$settings(),rng=this.$random,shape=emission(p,rng)
    const values=p.$min.map((min:number,i:number)=>range(rng,min,p.$max[i]))
    const emitter=this.local_coords?new Transform3D():this.global_transform,flags=manual?.flags??0
    const base=flags&2?manual!.pose.basis:p.particle_flag_inherit_emitter_scale?emitter.basis:emitter.basis.orthonormalized()
    const position=flags&1?manual!.pose.origin:emitter.transform(shape.position)
    const velocity=flags&4?manual!.velocity:plus(times(emitter.basis.transform(shape.direction),values[0]),
      times(this.$velocity,p.inherit_velocity_ratio))
    const tint=flags&8?manual!.color:multiply(shape.color,ramp(p.color_initial_ramp,rng.randf()))
    const scale=p.use_scale_3d?initialScale(p,rng.randf()):one
    if(p.use_scale_3d)values[8]=1
    return {slot,position,velocity,movement:velocity,origin:emitter.transform(p.velocity_pivot),base,values,tint,scale,angle:0,
      age:0,life:Math.max(.000001,this.lifetime*(1-p.lifetime_randomness*rng.randf())),custom:flags&16?manual!.custom:undefined}
  }
  private $advance(delta:number){
    const p=this.$settings(),next=this.$elapsed+delta,period=Math.max(.00001,this.lifetime)
    let alive=false
    for(let i=0;i<this.amount;i++){
      let part=this.$slots[i],dt=delta
      if(this.emitting&&this.$next[i]<=next+1e-8){
        let at=this.$next[i]
        if(!this.one_shot&&next-at>=period)at+=Math.floor((next-at)/period)*period
        const cycle=Math.floor((at+1e-8)/period)+1
        this.$next[i]=this.one_shot?Infinity:this.$schedule(i,cycle*period)
        if(i<this.amount*this.amount_ratio){
          part=this.$spawn(i)
          if(this.fract_delta)dt=Math.max(0,next-at)
        }
      }
      if(!part)continue
      simulate(part,p,dt)
      this.$slots[i]=part.age+1e-8>=part.life?null:part
      if(this.$slots[i])alive=true
    }
    this.$elapsed=next
    if(this.one_shot&&next+1e-8>=period)this.emitting=false
    this.$wasEmitting=this.emitting
    if(!this.emitting&&!alive&&this.$running){
      this.$running=false
      this.$residual=0
      if(this.one_shot)this.finished.emit()
    }
  }
  [internalActive](physics:boolean){return !physics&&(this.emitting||this.$running||this.$requested>0)}
  [internalStep](_physics:boolean,delta:number){
    const initial=this.$initial||this.emitting&&!this.$wasEmitting
    if(initial)this.$reset()
    const world=this.global_position
    if(this.$previous&&delta>0)this.$velocity=times(minus(world,this.$previous),1/delta)
    this.$previous=world
    const fixed=this.fixed_fps>0?1/this.fixed_fps:0
    let advance=this.$requested+(initial?this.preprocess:0)
    this.$requested=0
    const step=fixed||1/30
    if(!Number.isFinite(advance)||!Number.isFinite(delta*this.speed_scale)||!Number.isFinite(this.fixed_fps))
      throw RangeError('Invalid particle timing')
    while(advance>step+1e-8){
      this.$advance(step)
      if(this.$initial||!this.$running)return
      advance-=step
    }
    if(advance>0)this.$advance(advance)
    if(this.$initial||!this.$running)return
    this.$residual+=Math.max(0,delta*this.speed_scale)
    if(fixed){
      while(this.$residual+1e-8>=fixed){
        this.$advance(fixed)
        if(this.$initial||!this.$running)return
        this.$residual-=fixed
      }
    }else{
      this.$advance(this.$residual)
      this.$residual=0
    }
  }
  private $fill(eye:Transform3D){
    const m=this.$multi,p=this.$settings()
    if(m.instance_count!==this.amount)m.instance_count=this.amount
    const live=this.$slots.filter((v):v is Particle=>!!v)
    const drawDepth=this.draw_order===(this.$gpu?3:2)
    const local=this.local_coords?this.global_transform:new Transform3D()
    const camera=this.local_coords?local.affine_inverse().compose(eye):eye
    if(drawDepth)live.sort((a,b)=>dot(minus(a.position,b.position),camera.basis.z))
    else if(this.draw_order)live.sort((a,b)=>this.draw_order===1?b.age-a.age:a.age-b.age)
    for(let i=0;i<live.length;i++){
      const item=live[i],t=item.age/item.life,values=item.values
      const angle=values[7]*rad*curve(p,7,t)+item.angle
      let scale:Vector3
      if(p.split_scale)scale=new Vector3(p.scale_curve_x?.sample(t)??1,p.scale_curve_y?.sample(t)??1,p.scale_curve_z?.sample(t)??1)
      else{
        const v=p.$curves[8]?.sample(t)??1
        scale=v instanceof Vector3?v:times(one,v)
      }
      const speed=length(item.movement),over=speedScale(p,speed)
      scale=times(product(scale,item.scale),values[8])
      if(over!==1)scale=over instanceof Vector3?product(scale,over):times(scale,over)
      const face=[1,3,4].includes(this.transform_align)
      const align=p.particle_flag_align_y||this.transform_align===2||this.transform_align===3
      let basis=face?camera.basis.orthonormalized():item.base
      if(align&&speed>.00001)basis=alignedY(item.movement,basis.z)
      else if(angle)basis=basis.compose(Basis.fromAxis(p.particle_flag_rotate_y?up:back,angle))
      const animation=values[11]*curve(p,11,t)+t*values[10]*curve(p,10,t)
      m.$poses[i]=new Transform3D(basis.compose(Basis.from_scale(scale)),item.position)
      m.$colors[i]=tint(p,item,t)
      m.$custom[i]=item.custom??new Color(angle,t,animation,item.life)
    }
    m.visible_instance_count=live.length
    m.$version++
    return {multi:m,local}
  }
  $particleBatches(eye=new Transform3D()){
    if(this.$initial||!this.$slots.length)return []
    const {multi,local}=this.$fill(eye)
    if(!multi.visible_instance_count)return []
    const output:Geometry3D[]=[]
    for(let i=0;i<(this.$gpu?Math.min(4,this.draw_passes):1);i++){
      const mesh=this.$gpu?this.get_draw_pass_mesh(i):this.mesh
      if(!mesh)continue
      const proxy=this.$passes[i]??=new Geometry3D(this.$world,'MultiMeshInstance3D')
      proxy.mesh=mesh;proxy.multimesh=multi;proxy.transform=local
      proxy.material_override=this.material_override
      proxy.material_overlay=this.material_overlay
      proxy.layers=this.layers;proxy.cast_shadow=this.cast_shadow
      proxy.transparency=this.transparency;proxy.sorting_offset=this.sorting_offset
      proxy.visibility_range_begin=this.visibility_range_begin;proxy.visibility_range_end=this.visibility_range_end
      proxy.$params=this.$params
      output.push(proxy)
    }
    return output
  }
  capture_aabb(){
    const batch=this.$particleBatches()[0]
    if(!batch)return new AABB()
    this.$multi.mesh=batch.mesh
    return this.$multi.get_aabb()
  }
  convert_from_particles(other:Particles){
    for(const key of ['emitting','amount','lifetime','one_shot','preprocess','speed_scale','explosiveness','randomness',
      'fixed_fps','fract_delta','local_coords','draw_order','use_fixed_seed','seed','material_override'])this[key]=other[key]
    const mesh=other.$gpu?other.draw_pass_1:other.mesh
    if(this.$gpu){this.draw_pass_1=mesh;this.process_material=new ParticleMaterial(this.$world,'ParticleProcessMaterial')}
    else this.mesh=mesh
    copySettings(other.$settings(),this.$settings())
    this.$initial=true
  }
}

let ready=false
export function makeParticles(world:World,type:string){
  if(!ready){
    ready=true
    parameterMethods(ParticleMaterial,true)
    parameterMethods(Particles,false)
    accessors(Particles,`emitting:is_emitting amount amount_ratio lifetime one_shot preprocess:get_pre_process_time:set_pre_process_time
      speed_scale explosiveness:get_explosiveness_ratio:set_explosiveness_ratio randomness:get_randomness_ratio:set_randomness_ratio
      use_fixed_seed seed fixed_fps interpolate fract_delta:get_fractional_delta:set_fractional_delta visibility_aabb
      local_coords:get_use_local_coordinates:set_use_local_coordinates draw_order process_material draw_passes transform_align`)
  }
  if(type==='CPUParticles3D'||type==='GPUParticles3D')return new Particles(world,type)
  if(type==='ParticleProcessMaterial')return new ParticleMaterial(world,type)
}
