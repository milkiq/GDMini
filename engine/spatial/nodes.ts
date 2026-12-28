import {Node,beforeReady,entered,leaving,reparentPose,viewportInput} from '../tree.js'
import {Signal,translator,matchesClass} from '../object.js'
import {Color,Quaternion,Rect2,Vector2,Vector2i,Vector3} from '../value.js'
import type {GameInputEvent} from '../ports.js'
import {AABB,Basis,one,rad,times,Transform3D,CameraProjection,minus,up,normalized} from './math.js'
import {accessors} from './accessors.js'
import {spatialNotifying,spatialPoseChanged,type SpatialNotifications} from './remote-events.js'
import type {World} from './contracts.js'
declare const GDMINI_TRANSLATION:boolean
declare const GDMINI_WINDOW_INPUT:boolean
declare const GDMINI_SPATIAL_NAVIGATION:boolean
declare const GDMINI_SPATIAL_REMOTE_3D:boolean

function world3d(world:World){
  if(typeof GDMINI_SPATIAL_NAVIGATION==='undefined'||GDMINI_SPATIAL_NAVIGATION)
    return world.physics??world.navigation?.$world3d??null
  return world.physics??null
}

export class SpatialNode extends Node {
  [key:string]:any
  $fields!:Record<string,any>
  $params:Record<string,any>=Object.create(null)
  $visible=true
  readonly visibility_changed=new Signal(this)
  constructor(readonly $world:World,readonly $kind:string){
    super();this.name=$kind
    if(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)this[translator]=$world.translation
  }
  [beforeReady](){this['@implicit_ready']?.()}
  get visible(){return this.$visible}
  set visible(value:boolean){
    if(this.$visible===value)return
    this.$visible=value
    this.visibility_changed.emit()
  }
  hide(){this.visible=false}
  show(){this.visible=true}
  is_visible_in_tree(){
    if(!this.is_inside_tree())return false
    for(let n:Node|null=this;n;n=n.get_parent())if(n instanceof SpatialNode&&!n.visible)return false
    return true
  }
  free(){this.$world.destroy(this)}
  $displayText(text:string){
    return (typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)?this.atr(text):text
  }
  get_viewport():SpatialWindow|null{
    if(!this.is_inside_tree())return null
    for(let p:Node|null=this;p;p=p.get_parent())if(p instanceof SpatialWindow)return p
    return null
  }
  get_visible_rect():Rect2{return this.get_viewport()?.get_visible_rect()??this.$world.viewport.rect}
  get_viewport_rect(){return this.get_visible_rect()}
  get_camera_3d():Camera3D|null{return this.get_viewport()?.$camera??null}
  set_input_as_handled(){this.$world.viewport.set_input_as_handled()}
  is_input_handled(){return this.$world.viewport.is_input_handled()}
  set_instance_shader_parameter(name:string,value:any){this.$params[name]=value}
  get_instance_shader_parameter(name:string){return this.$params[name]??this.material_override?.get_shader_parameter(name)??null}
  get_class(){return this.$kind}
  [matchesClass](type:string){return this.$world.is(this,type)||this.$world.is(this,'script:'+type)}
}

export class SpatialWindow extends SpatialNode {
  #canvasMask=0xffffffff
  get canvas_cull_mask(){return this.#canvasMask}
  set canvas_cull_mask(value:number){this.#canvasMask=value>>>0}
  find_world_3d(){return world3d(this.$world)}
  readonly size_changed=new Signal(this)
  readonly focus_entered=new Signal(this)
  readonly focus_exited=new Signal(this)
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this)
  readonly dpi_changed=new Signal(this)
  readonly window_input=new Signal<[GameInputEvent]>(this)
  $camera:Camera3D|null=null
  readonly $cameras=new Set<Camera3D>()
  declare $listeners?:Set<Node3D>
  declare $listener?:Node3D|null
  audio_listener_enable_3d:boolean
  $size?:Vector2
  constructor(world:World,kind:string){
    super(world,kind)
    this.audio_listener_enable_3d=kind!=='SubViewport'
    if(kind==='SubViewport')this.$size=new Vector2(512,512)
    else{
      if(typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT)
        world.viewport.windowInput=e=>this.window_input.emit(e)
      world.viewport.windowEvent=e=>{
        if(e==='focus_entered'||e==='focus_exited'||e==='mouse_entered'||e==='mouse_exited'||e==='dpi_changed')
          this[e].emit()
      }
    }
  }
  get current_screen(){return 0}
  get mode(){return this.$world.viewport.display?.windowState?.fullscreen?3:0}
  get_mode(){return this.mode}
  get_current_screen(){return 0}
  get_window_id(){return 0}
  get_position(){return new Vector2i()}
  get_position_with_decorations(){return this.get_position()}
  get_size(){return this.$size?new Vector2i(this.$size.x,this.$size.y):this.$world.screen}
  get_size_with_decorations(){return this.get_size()}
  has_focus(){return this.$world.viewport.display?.windowState?.focused??true}
  can_draw(){return this.$world.viewport.display?.windowState?.visible??true}
  get_mouse_position(){return this.$world.viewport.mousePosition}
  push_input(event:GameInputEvent,in_local_coords=false){
    if((typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT)&&this.is_inside_tree()){
      const view=this.$world.viewport
      this.get_tree()[viewportInput](in_local_coords?event:view.localInput(event),view)
    }
  }
  get size(){return this.$size??this.$world.viewport.size}
  set size(v:Vector2){this.$size=v;this.size_changed.emit()}
  get_visible_rect(){return new Rect2(new Vector2(),this.size)}
  get_camera_3d(){return this.$camera}
  get_audio_listener_3d(){return this.$listener??null}
  is_audio_listener_3d(){return this.audio_listener_enable_3d}
  set_as_audio_listener_3d(enabled:boolean){this.audio_listener_enable_3d=enabled}
  get_texture(){
    if(!this.$texture){
      this.$texture=this.$world.makeNative('ViewportTexture')
      this.$texture.$viewport=this
    }
    this.$texture.width=this.size.x
    this.$texture.height=this.size.y
    return this.$texture
  }
}

class PlainPose3D extends SpatialNode {top_level=false}
const Pose3DBase=(typeof GDMINI_SPATIAL_REMOTE_3D==='undefined'||GDMINI_SPATIAL_REMOTE_3D?
  /* @__PURE__ */spatialNotifying(SpatialNode,44,n=>(n as Node3D).get_parent_node_3d()):PlainPose3D
) as typeof SpatialNode & (new(...args:any[])=>SpatialNotifications)
export class Node3D extends Pose3DBase {
  get_world_3d(){return this.is_inside_tree()?world3d(this.$world):null}
  private $pose=new Transform3D()
  private $rotation=new Vector3()
  private $orientation=new Basis()
  private $order=2
  private $scale=one
  get rotation_order(){return this.$order}
  set rotation_order(order:number){
    this.$rotation=this.$orientation.get_euler(order)
    this.$order=order
  }
  get_parent_node_3d(){
    const n=this.get_parent()
    return n instanceof Node3D?n:null
  }
  get position(){return this.$pose.origin}
  set position(value:Vector3){
    this.$pose=new Transform3D(this.basis,value)
    if(typeof GDMINI_SPATIAL_REMOTE_3D==='undefined'||GDMINI_SPATIAL_REMOTE_3D)spatialPoseChanged(this,44)
  }
  get basis(){return this.$pose.basis}
  set basis(value:Basis){this.transform=new Transform3D(value,this.position)}
  get transform(){return this.$pose}
  set transform(pose:Transform3D){
    // Publish the origin and basis together. A local observer may read both.
    this.$pose=pose
    const value=pose.basis
    this.$scale=value.get_scale()
    this.$rotation=value.get_euler(this.rotation_order)
    this.$orientation=Basis.from_euler(this.$rotation,this.rotation_order)
    if(typeof GDMINI_SPATIAL_REMOTE_3D==='undefined'||GDMINI_SPATIAL_REMOTE_3D)spatialPoseChanged(this,44)
  }
  get rotation(){return this.$rotation}
  set rotation(v:Vector3){
    this.$rotation=v
    this.$orientation=Basis.from_euler(v,this.rotation_order)
    this.$recompose()
  }
  get quaternion(){return this.$orientation.get_rotation_quaternion()}
  set quaternion(q:Quaternion){
    this.$orientation=Basis.fromQuaternion(q)
    this.$rotation=this.$orientation.get_euler(this.rotation_order)
    this.$recompose()
  }
  get rotation_degrees(){return times(this.rotation,1/rad)}
  set rotation_degrees(v:Vector3){this.rotation=times(v,rad)}
  get scale(){return this.$scale}
  set scale(v:Vector3){this.$scale=v;this.$recompose()}
  private $recompose(){
    const b=this.$orientation.compose(Basis.from_scale(this.scale))
    this.$pose=new Transform3D(b,this.position)
    if(typeof GDMINI_SPATIAL_REMOTE_3D==='undefined'||GDMINI_SPATIAL_REMOTE_3D)spatialPoseChanged(this,44)
  }
  get global_transform():Transform3D{
    const parent=this.top_level?null:this.get_parent_node_3d()
    return parent?parent.global_transform.compose(this.transform):this.transform
  }
  set global_transform(t:Transform3D){
    const parent=this.top_level?null:this.get_parent_node_3d()
    this.transform=parent?parent.global_transform.affine_inverse().compose(t):t
  }
  get global_position(){return this.global_transform.origin}
  set global_position(v:Vector3){
    const parent=this.top_level?null:this.get_parent_node_3d()
    this.position=parent?parent.to_local(v):v
  }
  get global_basis(){return this.global_transform.basis}
  set global_basis(b:Basis){this.global_transform=new Transform3D(b,this.global_position)}
  get global_rotation(){return this.global_basis.get_euler(this.rotation_order)}
  set global_rotation(v:Vector3){this.global_basis=Basis.from_euler(v,this.rotation_order).compose(Basis.from_scale(this.global_basis.get_scale()))}
  [reparentPose](){const pose=this.global_transform;return ()=>{this.global_transform=pose}}
  get_position(){return this.position}
  set_position(v:Vector3){this.position=v}
  get_basis(){return this.basis}
  set_basis(v:Basis){this.basis=v}
  get_transform(){return this.transform}
  get_global_transform(){return this.global_transform}
  get_global_position(){return this.global_position}
  set_global_position(v:Vector3){this.global_position=v}
  set_scale(v:Vector3){this.scale=v}
  to_global(v:Vector3){return this.global_transform.transform(v)}
  to_local(v:Vector3){return this.global_transform.affine_inverse().transform(v)}
  rotate_object_local(axis:Vector3,angle:number){this.basis=this.basis.compose(Basis.fromAxis(axis,angle))}
  rotate(axis:Vector3,angle:number){this.basis=this.basis.rotated(axis,angle)}
  rotate_x(angle:number){this.rotate(new Vector3(1,0,0),angle)}
  rotate_y(angle:number){this.rotate(up,angle)}
  rotate_z(angle:number){this.rotate(new Vector3(0,0,1),angle)}
  translate(v:Vector3){this.position=this.transform.transform(v)}
  look_at(point:Vector3,y=up,front=false){
    this.global_basis=Basis.looking_at(minus(point,this.global_position),y,front).compose(Basis.from_scale(this.global_basis.get_scale()))
  }
  look_at_from_position(from:Vector3,to:Vector3,y=up,front=false){
    this.global_position=from;this.look_at(to,y,front)
  }
}
accessors(Node3D,'position basis transform rotation rotation_degrees rotation_order quaternion scale global_position global_basis global_rotation global_transform top_level:is_set_as_top_level:set_as_top_level')

function layerBit(layer:number){
  if(!Number.isInteger(layer)||layer<1||layer>20)throw RangeError('Expected a visual layer from 1 to 20')
  return 1<<(layer-1)
}
export class Camera3D extends Node3D {
  doppler_tracking=0
  projection=0
  frustum_offset=new Vector2()
  fov=75
  size=1
  near=.05
  far=4000
  keep_aspect=1
  h_offset=0
  v_offset=0
  cull_mask=0xfffff
  environment:any=null
  private $current=false;
  [entered](){
    const view=this.get_viewport()
    view?.$cameras.add(this)
    if(this.$current||!view?.$camera)this.make_current()
  }
  [leaving](){
    this.get_viewport()?.$cameras.delete(this)
    const current=this.current
    this.clear_current()
    this.$current=current
  }
  get current(){return this.is_inside_tree()?this.get_viewport()?.$camera===this:this.$current}
  set current(v:boolean){if(v)this.make_current();else this.clear_current()}
  make_current(){
    this.$current=true
    const view=this.get_viewport()
    if(!view)return
    view.$camera=this
    this.$world.audioViews?.add(view)
    if(view===this.$world.tree.root)this.$world.camera=this
  }
  clear_current(enableNext=true){
    this.$current=false
    const view=this.get_viewport()
    if(view?.$camera!==this)return
    view.$camera=null
    this.$world.audioViews?.delete(view)
    if(this.$world.camera===this)this.$world.camera=null
    if(enableNext)for(const other of view.$cameras)if(other!==this){other.make_current();break}
  }
  is_current(){return this.current}
  get_cull_mask(){return this.cull_mask}
  set_cull_mask(mask:number){this.cull_mask=mask}
  get_cull_mask_value(layer:number){return !!(this.cull_mask&layerBit(layer))}
  set_cull_mask_value(layer:number,on:boolean){
    const bit=layerBit(layer)
    this.cull_mask=(on?this.cull_mask|bit:this.cull_mask&~bit)>>>0
  }
  set_environment(env:any){this.environment=env}
  get_environment(){return this.environment}
  set_perspective(fov:number,near:number,far:number){Object.assign(this,{projection:0,fov,near,far})}
  set_orthogonal(size:number,near:number,far:number){Object.assign(this,{projection:1,size,near,far})}
  set_frustum(size:number,offset:Vector2,near:number,far:number){
    Object.assign(this,{projection:2,size,frustum_offset:offset,near,far})
  }
  get_camera_transform(){
    return this.global_transform.orthonormalized().translated_local(new Vector3(this.h_offset,this.v_offset,0))
  }
  frustum(){
    return new CameraProjection(this.get_camera_transform(),this.get_viewport()?.size??this.$world.viewport.size,
      this.projection===1,this.keep_aspect===0,this.projection===0?this.fov:this.size,this.near,this.far,
      this.projection===2?this.frustum_offset:undefined)
  }
  unproject_position(p:Vector3){return this.frustum().unproject(p)}
  project_position(p:Vector2,depth:number){return this.frustum().project(p,depth)}
  project_ray_origin(p:Vector2){return this.frustum().origin(p)}
  project_ray_normal(p:Vector2){return this.frustum().direction(p)}
  project_local_ray_normal(p:Vector2){
    const frustum=this.frustum()
    return frustum.ortho?new Vector3(0,0,-1):normalized(frustum.local(p,1))
  }
  is_position_in_frustum(p:Vector3){
    const f=this.frustum(),v=f.eye.inverse().transform(p),k=f.ortho?1:-v.z
    return -v.z>=f.near&&-v.z<=f.far&&Math.abs(v.x-k*f.shift.x)<=k*f.half.x&&Math.abs(v.y-k*f.shift.y)<=k*f.half.y
  }
  is_position_behind(p:Vector3){return this.get_camera_transform().inverse().transform(p).z>-this.near}
}

accessors(Camera3D,'fov size near far projection frustum_offset h_offset v_offset doppler_tracking keep_aspect:get_keep_aspect_mode:set_keep_aspect_mode')

export class Visual3D extends Node3D {
  layers=1
  sorting_offset=0
  set_layer_mask(mask:number){this.layers=mask}
  get_layer_mask(){return this.layers}
  get_layer_mask_value(layer:number){return !!(this.layers&layerBit(layer))}
  set_layer_mask_value(layer:number,on:boolean){
    const bit=layerBit(layer)
    this.layers=(on?this.layers|bit:this.layers&~bit)>>>0
  }
}
export class Geometry3D extends Visual3D {
  mesh:any=null
  material_override:any=null
  material_overlay:any=null
  multimesh:any=null
  cast_shadow=1
  transparency=0
  visibility_range_begin=0
  visibility_range_end=0
  pixel_size=.01
  get texture(){return this.$texture??null}
  set texture(value:any){this.$texture=value}
  modulate=new Color(1,1,1)
  offset=new Vector2()
  centered=true
  axis=2
  billboard=0
  render_priority=0
  shaded=false
  emitting=true
  lifetime=.2
  no_depth_test=false
  text=''
  set_text(text:string){this.text=text}
  font_size=32
  outline_size=12
  $surfaces:any[]=[]
  constructor(world:World,kind:string){
    super(world,kind)
    if(kind==='Label3D'){this.pixel_size=.005;this.cast_shadow=0}
  }
  set_surface_override_material(index:number,material:any){this.$surfaces[index]=material}
  get_surface_override_material_count(){return this.mesh?.get_surface_count()??0}
  get_aabb(){return this.mesh?.get_aabb()??this.multimesh?.get_aabb()??new AABB()}
  get_mesh(){return this.mesh}
  set_mesh(mesh:any){this.mesh=mesh}
  get_material_override(){return this.material_override}
  set_material_override(m:any){this.material_override=m}
  get_material_overlay(){return this.material_overlay}
  set_material_overlay(m:any){this.material_overlay=m}
  get_surface_override_material(index:number){return this.$surfaces[index]??null}
  get_active_material(index:number){return this.material_override??this.$surfaces[index]??this.mesh?.surface_get_material(index)??null}
}

accessors(Geometry3D,`transparency cast_shadow:get_cast_shadows_setting:set_cast_shadows_setting
  sorting_offset visibility_range_begin visibility_range_end multimesh texture modulate pixel_size
  centered:is_centered axis offset billboard render_priority font_size`)

const lightParams=['light_energy','light_indirect_energy','light_volumetric_fog_energy','light_specular',
  'omni_range','light_size','omni_attenuation','spot_angle','spot_angle_attenuation','directional_shadow_max_distance',
  'directional_shadow_split_1','directional_shadow_split_2','directional_shadow_split_3','directional_shadow_fade_start',
  'shadow_normal_bias','shadow_bias','directional_shadow_pancake_size','shadow_opacity','shadow_blur','shadow_transmittance_bias',
  'light_intensity_lumens','shadow_contact_shadows_blur']
export class Light3D extends Visual3D {
  light_color=new Color(1,1,1)
  light_energy=1
  light_indirect_energy=1
  light_volumetric_fog_energy=1
  light_specular=this.$kind==='DirectionalLight3D'?1:.5
  light_size=0
  light_negative=false
  light_cull_mask=0xffffffff
  sky_mode=0
  editor_only=false
  distance_fade_enabled=false
  distance_fade_begin=40
  distance_fade_length=10
  omni_range=5
  omni_attenuation=1
  spot_range=5
  spot_attenuation=1
  spot_angle=45
  spot_angle_attenuation=1
  directional_shadow_max_distance=100
  directional_shadow_split_1=.1
  directional_shadow_split_2=.2
  directional_shadow_split_3=.5
  directional_shadow_fade_start=.8
  directional_shadow_pancake_size=20
  shadow_enabled=false
  shadow_bias=this.$kind==='SpotLight3D'?.03:.1
  shadow_normal_bias=this.$kind==='DirectionalLight3D'?2:1
  shadow_caster_mask=0xffffffff
  shadow_reverse_cull_face=false
  shadow_blur=1
  shadow_opacity=1
  shadow_transmittance_bias=.05
  shadow_contact_shadows_blur=1
  light_intensity_lumens=this.$kind==='DirectionalLight3D'?1e5:1000
  private $param(i:number){
    if(!lightParams[i])throw RangeError('Invalid Light3D parameter '+i)
    if(this.$kind==='SpotLight3D'&&(i===4||i===6))return i===4?'spot_range':'spot_attenuation'
    if(this.$kind==='DirectionalLight3D'&&i===5)return 'light_angular_distance'
    return lightParams[i]
  }
  light_angular_distance=0
  get_param(i:number){return this[this.$param(i)]}
  set_param(i:number,n:number){this[this.$param(i)]=n}
  set_color(c:Color){this.light_color=c}
  get_color(){return this.light_color}
  set_shadow(on:boolean){this.shadow_enabled=on}
  has_shadow(){return this.shadow_enabled}
  set_negative(on:boolean){this.light_negative=on}
  is_negative(){return this.light_negative}
  set_cull_mask(mask:number){this.light_cull_mask=mask}
  get_cull_mask(){return this.light_cull_mask}
  set_shadow_caster_mask(mask:number){this.shadow_caster_mask=mask}
  get_shadow_caster_mask(){return this.shadow_caster_mask}
  set_enable_distance_fade(on:boolean){this.distance_fade_enabled=on}
  is_distance_fade_enabled(){return this.distance_fade_enabled}
  set_distance_fade_begin(n:number){this.distance_fade_begin=n}
  get_distance_fade_begin(){return this.distance_fade_begin}
  set_distance_fade_length(n:number){this.distance_fade_length=n}
  get_distance_fade_length(){return this.distance_fade_length}
}

accessors(Light3D,'editor_only:is_editor_only sky_mode shadow_reverse_cull_face')
