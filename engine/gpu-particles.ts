import {accessors} from './accessors.js'
import {compose,identity,inverse,transformPoint,type Transform2D} from './affine.js'
import {CanvasItem,Node2D,observeTransform} from './canvas.js'
import {colorHSV} from './color-math.js'
import {color_from_hsv} from './color-static.js'
import {Material} from './material.js'
import {Signal} from './object.js'
import {copySettings,parameterMethods,settings,initialScale,speedScale,velocityRatio} from './particle-settings.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
import {RandomStream} from './random.js'
import {internalActive,internalStep} from './tree.js'
import {Color,Rect2,Vector2,Vector3,colorProduct,vectorRotated} from './value.js'

type Particle={
  position:Vector2,velocity:Vector2,movement:Vector2,origin:Vector2,base:Affine,tint:Color,scale:Vector2,
  values:number[],age:number,life:number,angle:number,custom?:Color
}
type Manual={pose:Transform2D,velocity:Vector2,color:Color,custom:Color,flags:number}
const rad=Math.PI/180,turn=Math.PI*2
const unit=/* @__PURE__ */new Vector2(1,1)
const white=/* @__PURE__ */new Color(1,1,1)
const xy=(v:Vector3)=>new Vector2(v.x,v.y)
const clamp=(n:number)=>Math.min(1,Math.max(0,n))
const range=(rng:RandomStream,a:number,b:number)=>a===b?a:a+(b-a)*rng.randf()
const field=(v:number|Vector3)=>v instanceof Vector3?v.x:v
const scalar=(p:ParticleProcessMaterial,i:number,t:number)=>field(p.$curves[i]?.sample(t)??1)
const ramp=(texture:any,t:number):Color=>texture?.gradient?.sample(t)??white
let registered=false
function register(){
  if(registered)return
  registered=true
  parameterMethods(ParticleProcessMaterial,true)
  accessors(GPUParticles2D,`emitting:is_emitting amount amount_ratio lifetime one_shot texture
    preprocess:get_pre_process_time:set_pre_process_time speed_scale explosiveness:get_explosiveness_ratio:set_explosiveness_ratio
    randomness:get_randomness_ratio:set_randomness_ratio use_fixed_seed seed fixed_fps interpolate interp_to_end
    fract_delta:get_fractional_delta:set_fractional_delta local_coords:get_use_local_coordinates:set_use_local_coordinates
    visibility_rect draw_order process_material`)
}

/** A shared resource, with the same parameter indices as the 3D renderer. */
export class ParticleProcessMaterial extends Material {
  [key:string]:any
  constructor(path=''){super(path);register();settings(this)}
  override duplicate(deep=false):ParticleProcessMaterial{
    const result=new ParticleProcessMaterial()
    copySettings(this,result)
    if(deep){
      result.$curves=this.$curves.map((c:any)=>c?.duplicate(true)??null)
      for(const k of ['alpha_curve','emission_curve','velocity_limit_curve','color_ramp','color_initial_ramp'])
        if(this[k])result[k]=this[k].duplicate(true)
    }
    return result
  }
}

function offset(p:ParticleProcessMaterial,rng:RandomStream){
  let x=0,y=0
  switch(p.emission_shape){
    case 1:case 2:case 6:{
      const ring=p.emission_shape===6
      const r=ring?range(rng,p.emission_ring_inner_radius,p.emission_ring_radius):
        p.emission_sphere_radius*(p.emission_shape===1?Math.sqrt(rng.randf()):1)
      const a=rng.randf()*turn
      x=Math.cos(a)*r;y=Math.sin(a)*r
      break
    }
    case 3:x=(2*rng.randf()-1)*p.emission_box_extents.x;y=(2*rng.randf()-1)*p.emission_box_extents.y;break
    case 0:break
    default:throw RangeError('Unsupported GPU particle emission shape')
  }
  return new Vector2(x*p.emission_shape_scale.x+p.emission_shape_offset.x,
    y*p.emission_shape_scale.y+p.emission_shape_offset.y)
}
function advance(part:Particle,p:ParticleProcessMaterial,dt:number){
  const t=part.age/part.life,v=part.values
  let velocity=part.velocity
  let force=xy(p.gravity)
  if(v[3])force=force.plus(velocity.normalized().times(v[3]*scalar(p,3,t)))
  let extra=new Vector2()
  if(v[2]||v[4]||v[5]||v[15]){
    const delta=part.position.minus(part.origin),dir=delta.normalized()
    if(v[4])force=force.plus(dir.times(v[4]*scalar(p,4,t)))
    if(v[5])force=force.plus(new Vector2(-dir.y,dir.x).times(v[5]*scalar(p,5,t)))
    if(v[2])part.position=part.origin.plus(vectorRotated(delta,-v[2]*scalar(p,2,t)*dt*turn))
    if(v[15])extra=dir.times(v[15]*scalar(p,15,t))
  }
  velocity=velocity.plus(force.times(dt))
  if(v[6]){
    const damp=v[6]*scalar(p,6,t)*dt
    velocity=velocity.times(Math.max(0,1-damp/(p.particle_flag_damping_as_friction?1:velocity.length()||1)))
  }
  if(p.$curves[16])extra=extra.plus(xy(p.$curves[16].sample(t)).times(v[16]))
  const movement=velocity.plus(extra)
  const ratio=velocityRatio(p,t,movement.length())
  part.velocity=velocity
  part.movement=ratio===1?movement:movement.times(ratio)
  part.position=part.position.plus(part.movement.times(dt))
  part.angle+=v[1]*scalar(p,1,t)*dt*rad
}
function tint(part:Particle,p:ParticleProcessMaterial,t:number){
  let c=colorProduct(colorProduct(p.color,part.tint),ramp(p.color_ramp,t))
  const hue=part.values[9]*scalar(p,9,t)
  if(hue){
    const {h,s,v}=colorHSV(c)
    c=color_from_hsv(((h+hue)%1+1)%1,s,v,c.a)
  }
  const alpha=p.alpha_curve?.sample(t)??1,energy=p.emission_curve?.sample(t)??1
  return new Color(c.r*energy,c.g*energy,c.b*energy,c.a*alpha)
}

// The WebGL and Canvas backends share this bounded simulation. It never
// advances in drawCommands, including during context restoration or capture.
export class GPUParticles2D extends Node2D {
  readonly finished=new Signal(this)
  emitting=true
  amount_ratio=1
  texture:Texture|null=null
  lifetime=1
  interp_to_end=0
  one_shot=false
  preprocess=0
  speed_scale=1
  explosiveness=0
  randomness=0
  use_fixed_seed=false
  fixed_fps=30
  interpolate=true
  fract_delta=true
  local_coords=false
  visibility_rect=new Rect2(new Vector2(-100,-100),new Vector2(200,200))
  draw_order=1
  readonly #rng=new RandomStream()
  seed=this.#rng.randi()
  #material:ParticleProcessMaterial|null=null
  #amount=8
  #initial=true
  #running=false
  #emitting=false
  #elapsed=0
  #residual=0
  #requested=0
  #index=0
  #next:number[]=[]
  #slots:(Particle|null)[]=[]
  #previous=new Vector2()
  #motion=new Vector2()
  constructor(){super();observeTransform(this);register()}
  get amount(){return this.#amount}
  set amount(value:number){
    if(!Number.isInteger(value)||value<=0)throw RangeError('Invalid particle amount')
    if(value===this.#amount)return
    this.#amount=value;this.#initial=true;this.#slots=[]
  }
  get process_material(){return this.#material}
  set process_material(value:ParticleProcessMaterial|null){
    if(value&&!(value instanceof ParticleProcessMaterial))throw TypeError('Expected ParticleProcessMaterial')
    // Godot adjusts only a pristine 3D material when attached to a 2D emitter.
    if(value&&!value.particle_flag_disable_z&&value.gravity.equals(new Vector3(0,-9.8))){
      value.gravity=new Vector3(0,98);value.particle_flag_disable_z=true
    }
    this.#material=value
  }
  #schedule(i:number,cycle:number){
    const phase=(i+clamp(this.randomness)*this.#rng.randf())/this.amount
    return (cycle+phase*(1-clamp(this.explosiveness)))*this.lifetime
  }
  #reset(){
    this.#rng.seed(this.seed>>>0)
    this.#elapsed=this.#residual=this.#index=0
    this.#slots=Array(this.amount).fill(null)
    this.#next=Array.from({length:this.amount},(_,i)=>this.#schedule(i,0))
    this.#previous=this.global_position
    this.#emitting=this.#running=this.emitting;this.#initial=false
  }
  restart(keepSeed=false){
    if(!keepSeed&&!this.use_fixed_seed)this.seed=this.#rng.randi()
    this.#initial=true;this.emitting=true;this.#requested=0;this.#slots=[]
  }
  request_particles_process(seconds:number,residual=0){
    if(!Number.isFinite(seconds+residual))throw RangeError('Invalid particle process duration')
    this.#requested+=Math.max(0,seconds+residual)
  }
  emit_particle(pose:Transform2D,velocity:Vector2,color:Color,custom:Color,flags:number){
    if(this.#initial)this.#reset()
    if(!this.#material)this.#material=Object.assign(new ParticleProcessMaterial(),{gravity:new Vector3()})
    this.#slots[this.#index++%this.amount]=this.#spawn(this.#material,{pose,velocity,color,custom,flags})
    this.#running=true
  }
  #spawn(p:ParticleProcessMaterial,manual?:Manual):Particle{
    const values=p.$min.map((a:number,i:number)=>range(this.#rng,a,p.$max[i]))
    const pose=this.local_coords?identity:this.globalMatrix(),flags=manual?.flags??0
    const position=flags&1?manual!.pose.origin:transformPoint(pose,offset(p,this.#rng))
    const angle=Math.atan2(p.direction.y,p.direction.x)+range(this.#rng,-p.spread,p.spread)*rad
    const x=Math.cos(angle),y=Math.sin(angle)
    const velocity=flags&4?manual!.velocity:new Vector2(x*pose[0]+y*pose[2],x*pose[1]+y*pose[3])
      .times(values[0]).plus(this.#motion.times(p.inherit_velocity_ratio))
    const base=flags&2?manual!.pose.affine:p.particle_flag_inherit_emitter_scale?pose:identity
    const scale=p.use_scale_3d?xy(initialScale(p,this.#rng.randf())):unit
    if(p.use_scale_3d)values[8]=1
    return {position,velocity,movement:velocity,base,scale,values,angle:0,origin:transformPoint(pose,xy(p.velocity_pivot)),
      tint:flags&8?manual!.color:ramp(p.color_initial_ramp,this.#rng.randf()),custom:flags&16?manual!.custom:undefined,
      age:0,life:Math.max(.000001,this.lifetime*(1-p.lifetime_randomness*this.#rng.randf()))}
  }
  #step(delta:number){
    const p=this.#material,end=this.#elapsed+delta
    let alive=false
    for(let i=0;i<this.amount;i++){
      let part=this.#slots[i],dt=delta
      if(this.emitting&&this.#next[i]<=end+1e-8){
        let at=this.#next[i]
        if(!this.one_shot&&end-at>=this.lifetime)at+=Math.floor((end-at)/this.lifetime)*this.lifetime
        this.#next[i]=this.one_shot?Infinity:this.#schedule(i,Math.floor((at+1e-8)/this.lifetime)+1)
        if(p&&i<this.amount*clamp(this.amount_ratio)){
          part=this.#spawn(p)
          if(this.fract_delta)dt=Math.max(0,end-at)
        }
      }
      if(!part||!p)continue
      part.age+=dt
      if(part.age+1e-8>=part.life)this.#slots[i]=null
      else{advance(part,p,dt);this.#slots[i]=part;alive=true}
    }
    this.#elapsed=end
    if(this.one_shot&&end+1e-8>=this.lifetime)this.emitting=false
    this.#emitting=this.emitting
    if(!this.emitting&&!alive&&this.#running){
      this.#running=false
      if(this.one_shot)this.finished.emit()
    }
  }
  [internalActive](physics:boolean){return !physics&&(this.emitting||this.#running||this.#requested>0)}
  [internalStep](_physics:boolean,delta:number){
    if(!(this.lifetime>0)||!Number.isFinite(this.lifetime+this.fixed_fps+this.speed_scale+this.preprocess))
      throw RangeError('Invalid GPU particle timing')
    const initial=this.#initial||this.emitting&&!this.#emitting
    if(initial)this.#reset()
    const origin=this.global_position
    this.#motion=delta>0?origin.minus(this.#previous).times(1/delta):new Vector2()
    this.#previous=origin
    const fixed=this.fixed_fps>0?1/this.fixed_fps:0,step=fixed||1/30
    let warm=this.#requested+(initial?this.preprocess:0)
    this.#requested=0
    while(warm>0&&this.#running){
      this.#step(Math.min(step,warm))
      if(this.#initial)return
      if(warm===warm-step)throw RangeError('Particle process increment is too small')
      warm-=step
    }
    if(!this.#running)return
    this.#residual+=Math.max(0,delta*this.speed_scale)
    if(fixed){
      while(this.#residual+1e-8>=fixed){
        this.#step(fixed)
        if(!this.#running||this.#initial)return
        this.#residual-=fixed
      }
    }else{
      if(this.#residual>0)this.#step(this.#residual)
      this.#residual=0
    }
  }
  #sheet(){
    let node:CanvasItem=this
    while(node.use_parent_material&&node.get_parent() instanceof CanvasItem)node=node.get_parent() as CanvasItem
    const m=node.material
    if(m&&'particles_animation' in m&&m.particles_animation)
      return {cols:m.particles_anim_h_frames,rows:m.particles_anim_v_frames,loop:m.particles_anim_loop}
    return {cols:1,rows:1,loop:false}
  }
  drawCommands(matrix:Affine,out:DrawCommand[]){
    const p=this.#material,texture=this.texture
    if(!p)return
    const {cols,rows,loop}=this.#sheet(),count=cols*rows
    const w=(texture?.width??1)/cols,h=(texture?.height??1)/rows
    const pivot=new Vector2(-w*.5,-h*.5),basis=this.local_coords?matrix:this.canvasMatrix()
    const live=this.#slots.filter((v):v is Particle=>!!v)
    if(this.draw_order)live.sort((a,b)=>this.draw_order===1?b.age-a.age:a.age-b.age)
    for(const part of live){
      const age=part.age/part.life,t=age+(1-age)*clamp(this.interp_to_end)
      const v=part.values,scale=p.$curves[8]?.sample(t)??1
      const movement=part.movement,speed=movement.length(),over=speedScale(p,speed)
      const sx=part.scale.x*v[8]*field(scale)*field(over)
      const sy=part.scale.y*v[8]*(scale instanceof Vector3?scale.y:scale)*(over instanceof Vector3?over.y:over)
      const angle=p.particle_flag_align_y&&speed?Math.atan2(movement.x,movement.y):
        v[7]*rad*scalar(p,7,t)+part.angle
      const c=Math.cos(angle),s=Math.sin(angle),a=part.base
      const point=this.interpolate&&this.fixed_fps>0?part.position.plus(movement.times(this.#residual)):part.position
      const transform=compose(basis,[(c*a[0]-s*a[2])*sx,(c*a[1]-s*a[3])*sx,
        (s*a[0]+c*a[2])*sy,(s*a[1]+c*a[3])*sy,point.x,point.y])
      const color=tint(part,p,t)
      if(!texture){
        out.push({kind:'rect',transform:compose(transform,[1,0,0,1,-.5,-.5]),size:unit,color})
      }else{
        let image=texture
        if(count>1){
          const phase=part.custom?.b??(v[11]*scalar(p,11,t)+t*v[10]*scalar(p,10,t))
          const frame=Math.floor(phase*count),i=loop?((frame%count)+count)%count:Math.min(count-1,Math.max(0,frame))
          image={asset:texture.asset,width:w,height:h,source:[(texture.source?.[0]??0)+i%cols*w,
            (texture.source?.[1]??0)+Math.floor(i/cols)*h,w,h],filterClip:true,
            runtimePixels:texture.runtimePixels?.bind(texture),canvasMaps:texture.canvasMaps}
        }
        out.push({kind:'image',texture:image,offset:pivot,transform,tint:color})
      }
    }
  }
  capture_rect(){
    const draws:DrawCommand[]=[]
    this.drawCommands(this.screenMatrix(),draws)
    const inv=inverse(this.screenMatrix())
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
    for(const draw of draws){
      if(draw.kind!=='image'&&draw.kind!=='rect')continue
      const m=compose(inv,draw.transform)
      const min=draw.kind==='image'?draw.offset:new Vector2()
      const max=draw.kind==='image'?min.plus(new Vector2(draw.texture.width,draw.texture.height)):draw.size
      for(const x of [min.x,max.x])for(const y of [min.y,max.y]){
        const v=transformPoint(m,new Vector2(x,y))
        l=Math.min(l,v.x);r=Math.max(r,v.x);t=Math.min(t,v.y);b=Math.max(b,v.y)
      }
    }
    return l===Infinity?new Rect2():new Rect2(new Vector2(l,t),new Vector2(r-l,b-t))
  }
}
