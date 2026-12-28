import {Node2D,observeTransform} from './canvas.js'
import {canvasViewport,entered,leaving,nodeViewport,internalActive,internalStep,interpolation,samplePose,type Node} from './tree.js'
import {alive} from './object.js'
import {Vector2} from './value.js'
import {heldCamera,type Viewport2D} from './viewport.js'
import type {Affine} from './ports.js'
import {identity,inverse,local,transformPoint,interpolateAffine,mixAngle} from './affine.js'
import {scrollParallax} from './parallax-scroll.js'
import {CameraFollow,alignedTarget,dragChanged,followTarget} from './camera-follow.js'
declare const GDMINI_PARALLAX:boolean
declare const GDMINI_CAMERA_FOLLOW:boolean
declare const GDMINI_CAMERA_VIEWPORT:boolean

// Camera selection belongs to the viewport, including when a scene is replaced.
const cameras=new WeakMap<Viewport2D,Set<Camera2D>>()
function limited(origin:number,extent:number,min:number,max:number){
  return min>max-extent?(min+max-extent)/2:Math.min(Math.max(origin,min),max-extent)
}

const FollowNode=(typeof GDMINI_CAMERA_FOLLOW==='undefined'||GDMINI_CAMERA_FOLLOW?CameraFollow:Node2D) as typeof CameraFollow
type CameraViewport=Node&{readonly [canvasViewport]:Viewport2D}
const viewportChanged=/* @__PURE__ */Symbol('cameraViewportChanged')
class ViewportCamera extends FollowNode {
  #custom:CameraViewport|null=null
  declare [viewportChanged]?:(view:Viewport2D)=>void
  get custom_viewport():CameraViewport|null{return this.#custom}
  set custom_viewport(node:Node|null){
    if(!node||node===this.#custom)return
    this.#custom=canvasViewport in node?node as CameraViewport:null
    if(this.is_inside_tree()){
      const view=this.#custom?.[canvasViewport]??nodeViewport(this)
      if(view)this[viewportChanged]?.(view)
    }
  }
  set_custom_viewport(node:Node|null){this.custom_viewport=node}
  get_custom_viewport(){return this.#custom}
}
const CameraBase=(typeof GDMINI_CAMERA_VIEWPORT==='undefined'||GDMINI_CAMERA_VIEWPORT?ViewportCamera:FollowNode) as typeof ViewportCamera
export class Camera2D extends CameraBase {
  constructor(){
    super()
    observeTransform(this)
    if(typeof GDMINI_CAMERA_FOLLOW==='undefined'||GDMINI_CAMERA_FOLLOW)this[dragChanged]=()=>this.#refresh()
    if(typeof GDMINI_CAMERA_VIEWPORT==='undefined'||GDMINI_CAMERA_VIEWPORT)this[viewportChanged]=next=>{
      const old=this.#viewport
      if(!old||old===next)return
      cameras.get(old)?.delete(this)
      if(old.camera===this){
        // Godot keeps the previous viewport's camera reference and last
        // canvas pose until another camera takes ownership of that view.
        const matrix=this.#view
        old.camera={viewMatrix:()=>matrix,force_update_scroll(){},[heldCamera]:()=>this[alive]?this:null}
      }
      this.#register(next)
      if(next.activeCamera===this){
        this.#view=next.canvasTransform
        next.camera=this
      }
    }
  }
  #center=new Vector2()
  #view:Affine=identity
  #current:Affine=identity
  #previous:Affine=identity
  #last?:Affine
  #target?:Vector2
  #smoothed?:Vector2
  #angle=0
  #callback=1
  #speed=5
  #rotationSpeed=5
  #smoothLimits=false
  position_smoothing_enabled=false
  rotation_smoothing_enabled=false
  editor_draw_limits=false
  get process_callback(){return this.#callback}
  set process_callback(mode:number){
    if(mode!==0&&mode!==1)throw RangeError('Invalid camera process callback')
    this.#callback=mode
  }
  get limit_smoothed(){return this.#smoothLimits}
  set limit_smoothed(v:boolean){
    if(v===this.#smoothLimits)return
    this.#smoothLimits=v;this.force_update_scroll()
  }
  get position_smoothing_speed(){return this.#speed}
  set position_smoothing_speed(v:number){this.#speed=Math.max(0,Math.fround(v))}
  get rotation_smoothing_speed(){return this.#rotationSpeed}
  set rotation_smoothing_speed(v:number){this.#rotationSpeed=Math.max(0,Math.fround(v))}
  #refresh(){
    const value=this.#smoothed
    this.force_update_scroll()
    this.#smoothed=value
  }
  #offset=new Vector2()
  get offset(){return this.#offset}
  set offset(v:Vector2){
    if(v.x===this.#offset.x&&v.y===this.#offset.y)return
    this.#offset=v
    this.#refresh()
  }
  #ignore_rotation=true
  get ignore_rotation(){return this.#ignore_rotation}
  set ignore_rotation(v:boolean){
    if(v===this.#ignore_rotation)return
    this.#ignore_rotation=v
    if(v)this.#angle=0
    this.#refresh()
  }
  #limit_enabled=true
  get limit_enabled(){return this.#limit_enabled}
  set limit_enabled(v:boolean){
    if(v===this.#limit_enabled)return
    this.#limit_enabled=v
    this.force_update_scroll()
  }
  #limit_left=-10000000
  get limit_left(){return this.#limit_left}
  set limit_left(v:number){
    if(v===this.#limit_left)return
    this.#limit_left=v
    this.#refresh()
  }
  #limit_top=-10000000
  get limit_top(){return this.#limit_top}
  set limit_top(v:number){
    if(v===this.#limit_top)return
    this.#limit_top=v
    this.#refresh()
  }
  #limit_right=10000000
  get limit_right(){return this.#limit_right}
  set limit_right(v:number){
    if(v===this.#limit_right)return
    this.#limit_right=v
    this.#refresh()
  }
  #limit_bottom=10000000
  get limit_bottom(){return this.#limit_bottom}
  set limit_bottom(v:number){
    if(v===this.#limit_bottom)return
    this.#limit_bottom=v
    this.#refresh()
  }
  #anchor=1
  #zoom=new Vector2(1,1)
  #enabled=true
  #viewport?:Viewport2D
  get anchor_mode(){return this.#anchor}
  set anchor_mode(value:number){
    if(value!==0&&value!==1)throw Error('Invalid camera anchor')
    if(value===this.#anchor)return
    this.#anchor=value
    this.force_update_scroll()
  }
  get zoom(){return this.#zoom}
  set zoom(v:Vector2){
    if(!Number.isFinite(v.x)||!Number.isFinite(v.y)||Math.abs(v.x)<1e-5||Math.abs(v.y)<1e-5)
      throw RangeError('Invalid Camera2D zoom')
    this.#zoom=v
    this.#refresh()
  }
  get enabled(){return this.#enabled}
  set enabled(value:boolean){
    if(this.#enabled===value)return
    this.#enabled=value
    const vp=this.#viewport
    if(!vp)return
    if(value&&!vp.activeCamera)this.make_current()
    else if(!value&&this.is_current())this.#handoff(vp)
  }
  #handoff(view:Viewport2D){
    view.camera=null
    for(const next of cameras.get(view)??[]){
      if(!next.enabled||next===this)continue
      // Assigning the fallback changes the active node immediately. The
      // viewport holds its old canvas pose until that node updates scroll.
      next.#view=this.#view
      view.camera=next
      break
    }
  }
  #register(vp:Viewport2D){
    this.#viewport=vp
    let group=cameras.get(vp)
    if(!group){group=new Set();cameras.set(vp,group)}
    group.add(this)
  }
  [entered](){
    super[entered]()
    const custom=(typeof GDMINI_CAMERA_VIEWPORT==='undefined'||GDMINI_CAMERA_VIEWPORT)?this.custom_viewport:null
    const vp=custom?.[alive]?custom[canvasViewport]:nodeViewport(this)
    if(!vp)throw Error('Camera2D requires a 2D viewport')
    this.#register(vp)
    if(this.#interpolated())this.#resetView()
    if(this.enabled&&(!vp.activeCamera||vp.activeCamera===this))this.make_current()
  }
  [leaving](){
    super[leaving]()
    const vp=this.#viewport
    if(!vp)return
    cameras.get(vp)?.delete(this)
    if(this.is_current())this.#handoff(vp)
    this.#viewport=undefined
    this.#target=this.#smoothed=this.#last=undefined
  }
  make_current(){
    if(!this.#viewport||!this.enabled)throw Error('An active camera must be enabled and in the tree')
    this.#viewport.camera=this
    this.force_update_scroll()
  }
  is_current(){
    if((typeof GDMINI_CAMERA_VIEWPORT==='undefined'||GDMINI_CAMERA_VIEWPORT)&&this.custom_viewport&&!this.custom_viewport[alive])return false
    return this.#viewport?.camera===this
  }
  #interpolated(){return interpolation&&this.is_physics_interpolated_and_enabled()}
  #resetView(){
    this.#current=this.#previous=inverse(this.#pose(this.#viewport!.size))
  }
  [samplePose](phase:'tick'|'reset'|'pause'){
    super[samplePose](phase)
    if(!this.#viewport)return
    if(phase==='tick')this.#previous=this.#current
    if(phase==='reset')this.#resetView()
    if(phase==='pause'&&this.#interpolated())this.force_update_scroll()
  }
  [internalActive](physics:boolean){
    return this.is_current()&&(this.#interpolated()||physics===(this.#callback===0))
  }
  [internalStep](physics:boolean){
    if(physics&&this.#interpolated())this.#current=inverse(this.#pose(this.#viewport!.size))
    else this.force_update_scroll()
  }
  // Transform notifications can update the physics endpoint after internal
  // processing, e.g. an actor moves its camera in a later priority group.
  flushTransforms(){
    const world=this.globalMatrix()
    if(this.#last?.every((x,i)=>world[i]===x))return
    this.#last=world
    if(this.#interpolated()){
      // Camera2D::NOTIFICATION_TRANSFORM_CHANGED updates its endpoint
      // only during physics. A late idle controller must not move the
      // reported screen center ahead of the viewport on a no-tick frame.
      if(this.get_tree().inPhysics)this.#current=inverse(this.#pose(this.#viewport!.size))
    }
    else if(!this.position_smoothing_enabled)this.force_update_scroll()
  }
  force_update_scroll(){
    if(!this.is_current())return
    const size=this.#viewport!.size
    if(this.#interpolated()){
      this.#view=interpolateAffine(this.#previous,this.#current,this.get_tree().interpolationFraction)
      this.#center=transformPoint(inverse(this.#view),size.times(.5))
    }else{
      const pose=this.#pose(size)
      this.#view=inverse(pose)
      this.#center=transformPoint(pose,size.times(.5))
    }
    if(typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX)scrollParallax(this.#viewport!,this.#center,this.#view,this.#anchor===1)
  }
  #pose(size:Vector2):Affine{
    const m=this.#last=this.globalMatrix(),tree=this.get_tree()
    const scale=new Vector2(1/this.zoom.x,1/this.zoom.y)
    const width=size.x*scale.x,height=size.y*scale.y
    const first=!this.#target
    let target=new Vector2(m[4],m[5])
    if((typeof GDMINI_CAMERA_FOLLOW==='undefined'||GDMINI_CAMERA_FOLLOW)&&this.#anchor===1&&this.#target)
      target=this[followTarget](this.#target,target,size,scale)
    if(!first&&this.limit_enabled&&this.limit_smoothed){
      const dx=this.#anchor===1?width/2:0,dy=this.#anchor===1?height/2:0
      target=new Vector2(limited(target.x-dx,width,this.limit_left,this.limit_right)+dx,
        limited(target.y-dy,height,this.limit_top,this.limit_bottom)+dy)
    }
    this.#target=target
    if(this.#smoothed&&this.position_smoothing_enabled){
      const step=this.#callback===0||this.#interpolated()?tree.dt:tree.processDelta
      this.#smoothed=this.#smoothed.plus(target.minus(this.#smoothed).times(this.#speed*step))
    }else this.#smoothed=target
    if(!this.ignore_rotation){
      const angle=Math.atan2(m[1],m[0])
      this.#angle=this.rotation_smoothing_enabled?
        mixAngle(this.#angle,angle,this.#rotationSpeed*(this.#callback===0?tree.dt:tree.processDelta)):angle
    }
    const basis=local(new Vector2(),this.#angle,scale)
    const center=this.anchor_mode===1?transformPoint(basis,size.times(.5)):new Vector2()
    let x=this.#smoothed.x-center.x,y=this.#smoothed.y-center.y
    if(this.limit_enabled&&(!this.position_smoothing_enabled||!this.limit_smoothed)){
      x=limited(x,2*center.x,this.limit_left,this.limit_right)
      y=limited(y,2*center.y,this.limit_top,this.limit_bottom)
    }
    const pose:Affine=[basis[0],basis[1],basis[2],basis[3],x+this.offset.x,y+this.offset.y]
    this.#center=transformPoint(pose,size.times(.5))
    return pose
  }
  // During a callback, moving the camera's Node2D (or an ancestor) must not
  // change the hit-test space until transform notifications are flushed.
  viewMatrix():Affine{return this.#view}
  get_screen_center_position(){return this.#center}
  get_target_position(){return this.#target??new Vector2()}
  get_screen_rotation(){return this.#angle}
  set_limit(side:number,value:number){
    switch(side){
      case 0:this.limit_left=value;break
      case 1:this.limit_top=value;break
      case 2:this.limit_right=value;break
      case 3:this.limit_bottom=value;break
      default:throw RangeError('Invalid camera side')
    }
  }
  get_limit(side:number){
    const value=[this.limit_left,this.limit_top,this.limit_right,this.limit_bottom][side]
    if(value===undefined)throw RangeError('Invalid camera side')
    return value
  }
  set_position_smoothing_enabled(v:boolean){this.position_smoothing_enabled=v}
  is_position_smoothing_enabled(){return this.position_smoothing_enabled}
  set_position_smoothing_speed(v:number){this.position_smoothing_speed=v}
  get_position_smoothing_speed(){return this.position_smoothing_speed}
  set_rotation_smoothing_enabled(v:boolean){this.rotation_smoothing_enabled=v}
  is_rotation_smoothing_enabled(){return this.rotation_smoothing_enabled}
  set_rotation_smoothing_speed(v:number){this.rotation_smoothing_speed=v}
  get_rotation_smoothing_speed(){return this.rotation_smoothing_speed}
  set_process_callback(value:number){this.process_callback=value}
  get_process_callback(){return this.process_callback}
  set_limit_drawing_enabled(v:boolean){this.editor_draw_limits=v}
  is_limit_drawing_enabled(){return this.editor_draw_limits}
  set_limit_smoothing_enabled(v:boolean){this.limit_smoothed=v}
  is_limit_smoothing_enabled(){return this.limit_smoothed}
  set_limit_enabled(v:boolean){this.limit_enabled=v}
  is_limit_enabled(){return this.limit_enabled}
  set_enabled(v:boolean){this.enabled=v}
  is_enabled(){return this.enabled}
  get_zoom(){return this.zoom}
  set_zoom(v:Vector2){this.zoom=v}
  get_offset(){return this.offset}
  set_offset(v:Vector2){this.offset=v}
  set_ignore_rotation(v:boolean){this.ignore_rotation=v}
  is_ignoring_rotation(){return this.ignore_rotation}
  set_anchor_mode(v:number){this.anchor_mode=v}
  get_anchor_mode(){return this.anchor_mode}
  reset_smoothing(){this.force_update_scroll();this.#smoothed=this.#target}
  align(){
    this.#target=this.global_position
    if((typeof GDMINI_CAMERA_FOLLOW==='undefined'||GDMINI_CAMERA_FOLLOW)&&this.#anchor===1&&this.#viewport)
      this.#target=this[alignedTarget](this.#target,this.#viewport.size)
    this.force_update_scroll()
  }
}
