import {Node,beforeReady,entered,leaving,reparentPose,childrenOf} from '../tree.js'
import {Signal,alive} from '../object.js'
import {Color,Rect2,Vector2,Vector3} from '../value.js'
import {Basis,one,rad,times,Transform3D,CameraProjection,minus,up} from './math.js'
import type {World} from './contracts.js'

export class SpatialNode extends Node {
  [key:string]:any
  $fields!:Record<string,any>
  $params:Record<string,any>=Object.create(null)
  $visible=true
  readonly visibility_changed=new Signal(this)
  constructor(readonly $world:World,readonly $kind:string){super();this.name=$kind}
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
  tr(key:string){return this.$world.tr(key)}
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
  find_children(pattern:string,type='',recursive=true,owned=true){
    const out:Node[]=[]
    const matches=(str:string)=>{
      let i=0,j=0,last=-1,back=0
      while(i<str.length){
        if(pattern[j]==='*'){last=j++;back=i}
        else if(pattern[j]===str[i]||pattern[j]==='?'){i++;j++}
        else if(last>=0){j=last+1;i=++back}
        else return false
      }
      return !pattern.slice(j).replace(/\*/g,'')
    }
    const visit=(parent:Node)=>{
      for(const child of childrenOf(parent)){
        if((!owned||child.owner)&&matches(child.name)&&(!type||this.$world.is(child,type)))out.push(child)
        if(recursive)visit(child)
      }
    }
    visit(this)
    return out
  }
}

export class SpatialWindow extends SpatialNode {
  readonly size_changed=new Signal(this)
  $camera:Camera3D|null=null
  readonly $cameras=new Set<Camera3D>()
  $size?:Vector2
  constructor(world:World,kind:string){
    super(world,kind)
    if(kind==='SubViewport')this.$size=new Vector2(512,512)
  }
  get size(){return this.$size??this.$world.viewport.size}
  set size(v:Vector2){this.$size=v;this.size_changed.emit()}
  get_visible_rect(){return new Rect2(new Vector2(),this.size)}
  get_camera_3d(){return this.$camera}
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

export class Node3D extends SpatialNode {
  private $pose=new Transform3D()
  private $rotation=new Vector3()
  private $scale=one
  top_level=false
  rotation_order=2
  get_parent_node_3d(){
    const n=this.get_parent()
    return n instanceof Node3D?n:null
  }
  get position(){return this.$pose.origin}
  set position(value:Vector3){this.$pose=new Transform3D(this.basis,value)}
  get basis(){return this.$pose.basis}
  set basis(value:Basis){
    this.$pose=new Transform3D(value,this.position)
    this.$scale=value.get_scale()
    this.$rotation=value.get_euler()
  }
  get transform(){return this.$pose}
  set transform(value:Transform3D){this.position=value.origin;this.basis=value.basis}
  get rotation(){return this.$rotation}
  set rotation(v:Vector3){this.$rotation=v;this.$recompose()}
  get rotation_degrees(){return times(this.rotation,1/rad)}
  set rotation_degrees(v:Vector3){this.rotation=times(v,rad)}
  get scale(){return this.$scale}
  set scale(v:Vector3){this.$scale=v;this.$recompose()}
  private $recompose(){
    const b=Basis.from_euler(this.rotation,this.rotation_order).compose(Basis.from_scale(this.scale))
    this.$pose=new Transform3D(b,this.position)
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
  get global_rotation(){return this.global_basis.get_euler()}
  set global_rotation(v:Vector3){this.global_basis=Basis.from_euler(v).compose(Basis.from_scale(this.global_basis.get_scale()))}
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

export class Camera3D extends Node3D {
  projection=0
  fov=75
  size=1
  near=.05
  far=4000
  keep_aspect=1
  h_offset=0
  v_offset=0
  cull_mask=0xfffff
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
    if(view===this.$world.tree.root)this.$world.camera=this
  }
  clear_current(enableNext=true){
    this.$current=false
    const view=this.get_viewport()
    if(view?.$camera!==this)return
    view.$camera=null
    if(this.$world.camera===this)this.$world.camera=null
    if(enableNext)for(const other of view.$cameras)if(other!==this){other.make_current();break}
  }
  is_current(){return this.current}
  set_perspective(fov:number,near:number,far:number){Object.assign(this,{projection:0,fov,near,far})}
  set_orthogonal(size:number,near:number,far:number){Object.assign(this,{projection:1,size,near,far})}
  get_camera_transform(){
    return this.global_transform.orthonormalized().translated_local(new Vector3(this.h_offset,this.v_offset,0))
  }
  frustum(){
    return new CameraProjection(this.get_camera_transform(),this.get_viewport()?.size??this.$world.viewport.size,
      this.projection===1,this.keep_aspect===0,this.projection===1?this.size:this.fov,this.near,this.far)
  }
  unproject_position(p:Vector3){return this.frustum().unproject(p)}
  project_position(p:Vector2,depth:number){return this.frustum().project(p,depth)}
  project_ray_origin(p:Vector2){return this.frustum().origin(p)}
  project_ray_normal(p:Vector2){return this.frustum().direction(p)}
  is_position_behind(p:Vector3){return this.get_camera_transform().inverse().transform(p).z>-this.near}
}

export class Geometry3D extends Node3D {
  layers=1
  mesh:any=null
  material_override:any=null
  material_overlay:any=null
  multimesh:any=null
  cast_shadow=1
  transparency=0
  pixel_size=.01
  texture:any=null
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
  get_surface_override_material(index:number){return this.$surfaces[index]??null}
  get_active_material(index:number){return this.material_override??this.$surfaces[index]??this.mesh?.surface_get_material(index)??null}
}

export class Sun extends Node3D {
  light_color=new Color(1,1,1)
  light_energy=1
  shadow_enabled=false
  shadow_bias=.1
  shadow_normal_bias=2
  shadow_blur=1
  shadow_opacity=1
}

export class SoundPlayer extends SpatialNode {
  stream:any=null
  bus='Master'
  pitch_scale=1
  $volume=0
  $voice?:ReturnType<NonNullable<World['host']['audio']>>
  $until=0
  readonly finished=new Signal(this)
  get volume_db(){return this.$volume}
  set volume_db(db:number){this.$volume=db;this.$world.mix(this)}
  get playing(){return this.$voice!=null||this.$until>this.$world.time}
  set playing(on:boolean){if(on)this.play();else this.stop()}
  play(){
    this.stop()
    if(!this.stream)return
    this.$until=this.stream.loop?Infinity:this.$world.time+this.stream.length/this.pitch_scale
    this.$voice=this.$world.host.audio?.(this.stream.file,this.stream.loop,this.pitch_scale,0,()=>{
      if(this[alive]){this.$voice=undefined;this.$until=0;this.finished.emit()}
    })
    this.$world.mix(this)
  }
  stop(){this.$voice?.stop();this.$voice=undefined;this.$until=0}
  [leaving](){this.stop()}
}
