import {spatialAudioPlayer} from '../audio.js'
import {entered,leaving,type Node} from '../tree.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {dot,length,minus,normalized,rad,times} from './math.js'
import {Node3D,SpatialNode} from './nodes.js'
import type {Query} from './physics-queries.js'

declare const GDMINI_SPATIAL_PHYSICS:boolean

export class AudioListener3D extends Node3D {
  doppler_tracking=0
  private $current=false;
  [entered](){
    const view=this.get_viewport()!
    const listeners=view.$listeners??=new Set()
    listeners.add(this)
    if(this.$current||listeners.size===1)this.make_current()
  }
  [leaving](){
    const current=this.is_current()
    this.get_viewport()?.$listeners?.delete(this)
    this.clear_current()
    this.$current=current
    samples.delete(this)
  }
  get current(){return this.is_current()}
  set current(active:boolean){if(active)this.make_current();else this.clear_current()}
  is_current(){return this.is_inside_tree()?this.get_viewport()?.$listener===this:this.$current}
  make_current(){
    this.$current=true
    const view=this.get_viewport()
    if(view)view.$listener=this
  }
  clear_current(){
    this.$current=false
    const view=this.get_viewport()
    if(view?.$listener!==this)return
    view.$listener=null
    for(const other of view.$listeners!)if(other!==this){other.make_current();break}
  }
  get_listener_transform(){return this.global_transform.orthonormalized()}
}
accessors(AudioListener3D,'doppler_tracking')

const zero=/* @__PURE__ */new Vector3()
const samples=/* @__PURE__ */new WeakMap<Node3D,{mode:number,time:number,position:Vector3,velocity:Vector3}>()

// Multiple sources and polyphonic voices share one listener velocity sample.
function velocity(node:Node3D,position:Vector3){
  const mode=node.doppler_tracking
  if(!mode)return zero
  const world=node.$world
  const time=mode===2?world.tree.get_frame()*world.tree.dt:world.time
  const previous=samples.get(node)
  if(previous&&previous.mode===mode&&previous.time===time)return previous.velocity
  const dt=previous&&previous.mode===mode?time-previous.time:0
  const velocity=previous&&dt>0&&dt<=.25?times(minus(position,previous.position),1/dt):zero
  samples.set(node,{mode,time,position,velocity})
  return velocity
}

function spatialMix(node:Node){
  const player=node as AudioStreamPlayer3D,world=player.$world
  const source=player.global_transform,position=source.origin
  const strength=(world.project.project.panning_strength_3d??.5)*player.panning_strength
  const g=Math.min(1,(1-strength)**2),factor=(1-g)/(1+g)
  const movement=velocity(player,position)
  let left=0,right=0,filter=-Infinity,pitchSum=0,weight=0
  for(const view of world.audioViews!){
    if(!view.audio_listener_enable_3d||!view.$camera)continue
    const listener=view.$listener??view.$camera
    const transform=listener.global_transform
    const delta=minus(position,transform.origin),distance=length(delta)
    if(player.max_distance>0&&distance>player.max_distance)continue
    // Scale and projection offsets on a camera must not distort sound.
    const local=transform.basis.orthonormalized().inverseTransform(delta)
    const magnitude=player.$attenuation(distance)
    const x=local.x/(Math.hypot(local.x,local.z)||1)*factor
    const l=magnitude*Math.sqrt((1-x)*.5),r=magnitude*Math.sqrt((1+x)*.5)
    left=Math.max(left,l);right=Math.max(right,r)
    let db=(1-Math.min(1,magnitude))*player.attenuation_filter_db
    if(player.emission_angle_enabled&&dot(normalized(delta),normalized(source.basis.z))<Math.cos(player.emission_angle_degrees*rad))
      db+=player.emission_angle_filter_attenuation_db
    filter=Math.max(filter,db)
    if(player.doppler_tracking){
      const relative=minus(movement,velocity(listener,transform.origin))
      if(length(relative)>0){
        const speed=dot(normalized(delta),relative)
        const scale=Math.max(.125,Math.min(8,player.pitch_scale*343/(343+speed)))
        const w=Math.max(l,r)
        pitchSum+=scale*w
        weight+=w
      }
    }
  }
  const shelf=player.$shelf
  shelf.cutoff=player.attenuation_filter_cutoff_hz
  shelf.db=filter===-Infinity?0:filter
  // The shared stereo port expects gain*(1-pan,1+pan).
  const total=left+right
  return {gain:total*.5,pan:total?(right-left)/total:0,pitch:weight?pitchSum/weight:player.pitch_scale,
    shelf,bus:player.$areaBus(position)}
}

const Positional=/* @__PURE__ */spatialAudioPlayer(Node3D,spatialMix)
export class AudioStreamPlayer3D extends Positional {
  private $model=0
  private $unit=10
  private $distance=0
  private $panning=1
  private $angle=45
  max_db=3
  area_mask=0
  doppler_tracking=0
  emission_angle_enabled=false
  emission_angle_filter_attenuation_db=-12
  attenuation_filter_cutoff_hz=5000
  attenuation_filter_db=-24
  readonly $shelf={cutoff:5000,db:0}
  private $areaQuery?:Query
  get attenuation_model(){return this.$model}
  set attenuation_model(v:number){if(Number.isInteger(v)&&v>=0&&v<=3)this.$model=v}
  get unit_size(){return this.$unit}
  set unit_size(v:number){if(v>0)this.$unit=v}
  get max_distance(){return this.$distance}
  set max_distance(v:number){if(v>=0)this.$distance=v}
  get panning_strength(){return this.$panning}
  set panning_strength(v:number){if(v>=0)this.$panning=v}
  get emission_angle_degrees(){return this.$angle}
  set emission_angle_degrees(v:number){if(v>=0&&v<=90)this.$angle=v}
  $attenuation(distance:number){
    const d=distance/this.unit_size
    let db=this.volume_db
    // Godot 4.8 uses a natural logarithm for the logarithmic model.
    switch(this.attenuation_model){
      case 0:db-=20*Math.log10(d+.00001);break
      case 1:db-=20*Math.log10(d*d+.00001);break
      case 2:db-=20*Math.log(d+.00001);break
    }
    const multiplier=10**(Math.min(db,this.max_db)/20)
    return this.max_distance>0?multiplier*Math.max(0,1-distance/this.max_distance):multiplier
  }
  $areaBus(position:Vector3){
    if((typeof GDMINI_SPATIAL_PHYSICS==='undefined'||GDMINI_SPATIAL_PHYSICS)&&this.area_mask&&this.$world.physics){
      const query=this.$areaQuery??=this.$world.makeNative('PhysicsPointQueryParameters3D') as Query
      query.collision_mask=this.area_mask
      query.collide_with_bodies=false
      query.collide_with_areas=true
      query.position=position
      for(const hit of this.$world.physics.direct_space_state.intersect_point(query)){
        const area=hit.get('collider')
        if(area.audio_bus_override)return area.audio_bus_name as string
      }
    }
    return undefined
  }
  [leaving](){samples.delete(this);super[leaving]()}
}
accessors(AudioStreamPlayer3D,`attenuation_model unit_size max_db max_distance panning_strength area_mask doppler_tracking
  emission_angle_enabled:is_emission_angle_enabled emission_angle_degrees:get_emission_angle:set_emission_angle
  emission_angle_filter_attenuation_db attenuation_filter_cutoff_hz attenuation_filter_db`)

const Flat=/* @__PURE__ */spatialAudioPlayer(SpatialNode)
export class SoundPlayer extends Flat {
  mix_target=0
  get_mix_target(){return this.mix_target}
  set_mix_target(target:number){this.mix_target=target}
}
