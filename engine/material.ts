import {Resource} from './resource.js'

// Shared base for the built-in canvas material and optional shader module.
export abstract class Material extends Resource {}

export class CanvasItemMaterial extends Material {
  static get BLEND_MODE_MIX(){return 0 as const}
  static get BLEND_MODE_ADD(){return 1 as const}
  #mode=0
  #light=0
  #columns=1
  #rows=1
  particles_anim_loop=false
  particles_animation=false
  constructor(mode=0,path='',light=0,sheet?:readonly [number,number,boolean]|null){
    super(path)
    this.blend_mode=mode
    this.light_mode=light
    if(sheet){
      this.particles_animation=true
      this.particles_anim_h_frames=sheet[0]
      this.particles_anim_v_frames=sheet[1]
      this.particles_anim_loop=sheet[2]
    }
  }
  get light_mode(){return this.#light}
  set light_mode(v:number){
    if(v!==0&&v!==1&&v!==2)throw RangeError('Invalid CanvasItemMaterial light mode')
    this.#light=v
  }
  get particles_anim_h_frames(){return this.#columns}
  set particles_anim_h_frames(v:number){this.#columns=this.#frames(v)}
  get particles_anim_v_frames(){return this.#rows}
  set particles_anim_v_frames(v:number){this.#rows=this.#frames(v)}
  #frames(v:number){
    if(!Number.isInteger(v)||v<1||v>128)throw RangeError('Invalid particle sheet grid')
    return v
  }
  get_light_mode(){return this.light_mode}
  set_light_mode(v:number){this.light_mode=v}
  get_particles_animation(){return this.particles_animation}
  set_particles_animation(v:boolean){this.particles_animation=v}
  get_particles_anim_h_frames(){return this.particles_anim_h_frames}
  set_particles_anim_h_frames(v:number){this.particles_anim_h_frames=v}
  get_particles_anim_v_frames(){return this.particles_anim_v_frames}
  set_particles_anim_v_frames(v:number){this.particles_anim_v_frames=v}
  get_particles_anim_loop(){return this.particles_anim_loop}
  set_particles_anim_loop(v:boolean){this.particles_anim_loop=v}
  get blend_mode(){return this.#mode}
  set blend_mode(mode:number){
    if(mode!==0&&mode!==1)throw RangeError('CanvasItemMaterial requires MIX or ADD')
    this.#mode=mode
  }
  get_blend_mode(){return this.blend_mode}
  set_blend_mode(mode:number){this.blend_mode=mode}
  duplicate(_subresources=false):CanvasItemMaterial{
    return new CanvasItemMaterial(this.#mode,'',this.#light,
      this.particles_animation?[this.#columns,this.#rows,this.particles_anim_loop]:null)
  }
}
