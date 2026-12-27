import {Color,Vector2,Vector3} from './value.js'
import {accessors} from './accessors.js'

const right=/* @__PURE__ */new Vector3(1,0,0)
const back=/* @__PURE__ */new Vector3(0,0,1)
const one=/* @__PURE__ */new Vector3(1,1,1)

// The two node families share the first 12 ClassDB parameter indices.
const names=['initial_velocity','angular_velocity','orbit_velocity','linear_accel','radial_accel',
  'tangential_accel','damping','angle','scale','hue_variation','anim_speed','anim_offset',
  '','','','radial_velocity','directional_velocity','scale_over_velocity']
const flags=['particle_flag_align_y','particle_flag_rotate_y','particle_flag_disable_z',
  'particle_flag_damping_as_friction','particle_flag_inherit_emitter_scale','particle_flag_preserve_color']
type Settings=Record<string,any>
const white=/* @__PURE__ */new Color(1,1,1,1)
export function settings(out:Settings){
  Object.assign(out,{
    direction:right,spread:45,flatness:0,gravity:new Vector3(0,-9.8),lifetime_randomness:0,
    emission_shape:0,emission_sphere_radius:1,emission_box_extents:one,
    emission_ring_axis:back,emission_ring_radius:1,emission_ring_inner_radius:0,
    emission_ring_height:1,emission_ring_cone_angle:90,emission_points:[],emission_normals:[],emission_colors:[],
    emission_shape_offset:new Vector3(),emission_shape_scale:one,velocity_pivot:new Vector3(),inherit_velocity_ratio:0,
    use_scale_3d:false,velocity_limit_curve:null,color:white,color_ramp:null,color_initial_ramp:null,alpha_curve:null,emission_curve:null,
    split_scale:false,scale_curve_x:null,scale_curve_y:null,scale_curve_z:null,scale_3d_min:one,scale_3d_max:one
  })
  out.$min=names.map((_,i)=>i===8||i===16?1:0)
  out.$max=out.$min.slice()
  out.$curves=names.map(()=>null)
  for(const flag of flags)out[flag]=false
}
export function parameterMethods(type:{prototype:any},gpu:boolean){
  const p=type.prototype
  for(const [i,name] of names.entries()){
    if(!name||!gpu&&i>=12)continue
    const key=!gpu&&i===8?'scale_amount':name
    Object.defineProperties(p,{
      [key+'_min']:{get(){return this.$min[i]},set(v:number){this.$min[i]=v;this.$max[i]=Math.max(this.$max[i],v)}},
      [key+'_max']:{get(){return this.$max[i]},set(v:number){this.$max[i]=v;this.$min[i]=Math.min(this.$min[i],v)}},
      [key+'_curve']:{get(){return this.$curves[i]},set(v:any){this.$curves[i]=v}}
    })
    if(gpu)Object.defineProperty(p,key,{
      get(){return new Vector2(this.$min[i],this.$max[i])},
      set(v:Vector2){this.$min[i]=v.x;this.$max[i]=v.y}
    })
  }
  const key=(i:number)=>{
    if(!names[i]||!gpu&&i>=12)throw RangeError('Unsupported particle parameter '+i)
    return !gpu&&i===8?'scale_amount':names[i]
  }
  p.set_param_min=function(i:number,v:number){this[key(i)+'_min']=v}
  p.set_param_max=function(i:number,v:number){this[key(i)+'_max']=v}
  p.get_param_min=function(i:number){return this[key(i)+'_min']}
  p.get_param_max=function(i:number){return this[key(i)+'_max']}
  p[gpu?'set_param_texture':'set_param_curve']=function(i:number,curve:any){this[key(i)+'_curve']=curve}
  p[gpu?'get_param_texture':'get_param_curve']=function(i:number){return this[key(i)+'_curve']}
  if(gpu){
    p.set_param=function(i:number,v:Vector2){this[key(i)]=v}
    p.get_param=function(i:number){return this[key(i)]}
  }
  p.set_particle_flag=function(i:number,v:boolean){if(flags[i])this[flags[i]]=v}
  p.get_particle_flag=function(i:number){return !!this[flags[i]]}
  accessors(type,`direction spread flatness gravity lifetime_randomness emission_shape emission_sphere_radius
    emission_box_extents emission_ring_axis emission_ring_radius emission_ring_inner_radius emission_ring_height
    emission_ring_cone_angle emission_points emission_normals emission_colors color color_ramp color_initial_ramp
    alpha_curve emission_curve split_scale scale_curve_x scale_curve_y scale_curve_z emission_shape_offset
    emission_shape_scale velocity_pivot inherit_velocity_ratio scale_3d_min scale_3d_max
    velocity_limit_curve use_scale_3d:is_using_scale_3d:set_use_scale_3d`)
}

export function copySettings(source:Settings,target:Settings){
  const template:Settings={}
  settings(template)
  for(const key in template)target[key]=Array.isArray(source[key])?source[key].slice():source[key]
}

// The compatibility particle shader clamps the final displacement, after
// adding controlled (radial, directional) motion. The accumulated force
// velocity stays independent so a time-varying limit can release it later.
export function velocityRatio(p:Settings,t:number,speed:number){
  if(!p.velocity_limit_curve||speed<=.001)return 1
  return Math.min(1,Math.abs(p.velocity_limit_curve.sample(t))/speed)
}
export function speedScale(p:Settings,speed:number):number|Vector3{
  const texture=p.$curves[17]
  if(!texture)return 1
  const span=p.$max[17]-p.$min[17]
  return texture.sample(speed<=.001?0:span===0?1:Math.max(0,Math.min(1,speed/span)))
}
export function initialScale(p:Settings,t:number){
  const a=p.scale_3d_min,b=p.scale_3d_max
  return new Vector3(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t)
}
