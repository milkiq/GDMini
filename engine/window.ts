import {Node,canvasViewport,viewportInput,entered,leaving} from './tree.js'
import {canvasMaskAccess} from './accessors.js'
declare const GDMINI_CANVAS_MASK:boolean
declare const GDMINI_CANVAS_REPEAT:boolean
import {sceneWorld2D} from './world.js'
declare const GDMINI_WORLD_2D:boolean
declare const GDMINI_WINDOW_INPUT:boolean
declare const GDMINI_AUDIO_LISTENER_2D:boolean
import {Viewport2D} from './viewport.js'
import {Vector2i} from './value.js'
import {Texture2D} from './resources.js'
import {Signal} from './object.js'
import {Transform2D} from './affine.js'
import type {GameInputEvent} from './ports.js'

abstract class RepeatViewport extends Node {
  declare readonly [canvasViewport]:Viewport2D
  get canvas_item_default_texture_repeat(){return this[canvasViewport].defaultTextureRepeat??0}
  set canvas_item_default_texture_repeat(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>3)throw RangeError('Invalid viewport texture repeat')
    this[canvasViewport].defaultTextureRepeat=mode
  }
  get_default_canvas_item_texture_repeat(){return this.canvas_item_default_texture_repeat}
  set_default_canvas_item_texture_repeat(mode:number){this.canvas_item_default_texture_repeat=mode}
}
const ViewportBase=(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT?RepeatViewport:Node) as typeof RepeatViewport
abstract class ListeningViewport extends ViewportBase {
  override [entered](){
    super[entered]()
    const root=this.get_tree().viewport,view=this[canvasViewport]
    if(root&&view!==root)(root.audioSubViews??=new Set()).add(view)
  }
  override [leaving](){
    this.get_tree().viewport?.audioSubViews?.delete(this[canvasViewport])
    super[leaving]()
  }
  get audio_listener_enable_2d(){return this[canvasViewport].audioListener2DEnabled!==false}
  set audio_listener_enable_2d(enabled:boolean){this[canvasViewport].audioListener2DEnabled=enabled}
  set_as_audio_listener_2d(enabled:boolean){this.audio_listener_enable_2d=enabled}
  is_audio_listener_2d(){return this.audio_listener_enable_2d}
  get_audio_listener_2d(){return this[canvasViewport].audioListener2D??null}
}
const ListeningBase=(typeof GDMINI_AUDIO_LISTENER_2D==='undefined'||GDMINI_AUDIO_LISTENER_2D?
  ListeningViewport:ViewportBase) as typeof ListeningViewport

// A Viewport is a scene node. Viewport2D remains the small service used by
// standalone and single-canvas projects, including builds without Window.
export abstract class Viewport extends ListeningBase {
  readonly [canvasViewport]:Viewport2D
  readonly size_changed=new Signal(this)
  readonly gui_focus_changed=new Signal<[Node]>(this)
  disable_3d=false
  transparent_bg=false
  handle_input_locally=true
  msaa_2d=0
  constructor(view=new Viewport2D()){
    super()
    this[canvasViewport]=view
    view.resized=()=>this.size_changed.emit()
    view.guiFocusChanged=node=>this.gui_focus_changed.emit(node as Node)
  }
  // An offscreen target has its own local pixels, without window margins.
  get_final_transform(){return new Transform2D()}
  get_canvas_transform(){return Transform2D.fromAffine(this[canvasViewport].canvasTransform)}
  get_visible_rect(){return this[canvasViewport].rect}
  get canvas_cull_mask(){return this[canvasViewport].canvasCullMask}
  set canvas_cull_mask(value:number){this[canvasViewport].canvasCullMask=value>>>0}
  get_camera_2d(){return this[canvasViewport].activeCamera}
  get world_2d(){return this.find_world_2d()}
  get_world_2d(){return this.world_2d}
  find_world_2d(){
    return (typeof GDMINI_WORLD_2D==='undefined'||GDMINI_WORLD_2D)&&this.is_inside_tree()?
      sceneWorld2D(this.get_tree()):null
  }
  gui_get_focus_owner(){return this[canvasViewport].guiOwner?.()??null}
  gui_release_focus(){this[canvasViewport].guiRelease?.()}
  get_mouse_position(){return this[canvasViewport].mousePosition}
  set_input_as_handled(){this[canvasViewport].set_input_as_handled()}
  is_input_handled(){return this[canvasViewport].is_input_handled()}
  push_input(event:GameInputEvent,in_local_coords=false){
    if((typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT)&&this.is_inside_tree()){
      const view=this[canvasViewport]
      this.get_tree()[viewportInput](in_local_coords?event:view.localInput(event),view)
    }
  }
  get physics_object_picking(){return this[canvasViewport].physics_object_picking}
  set physics_object_picking(value:boolean){this[canvasViewport].physics_object_picking=value}
  get physics_object_picking_sort(){return this[canvasViewport].physics_object_picking_sort}
  set physics_object_picking_sort(value:boolean){this[canvasViewport].physics_object_picking_sort=value}
  get physics_object_picking_first_only(){return this[canvasViewport].physics_object_picking_first_only}
  set physics_object_picking_first_only(value:boolean){this[canvasViewport].physics_object_picking_first_only=value}
  get_size(){const {x,y}=this[canvasViewport].size;return new Vector2i(x,y)}
}

if(typeof GDMINI_CANVAS_MASK==='undefined'||GDMINI_CANVAS_MASK)canvasMaskAccess(Viewport,'canvas_cull_mask')

export class Window extends Viewport {
  readonly focus_entered=new Signal(this)
  readonly focus_exited=new Signal(this)
  readonly mouse_entered=new Signal(this)
  readonly mouse_exited=new Signal(this)
  readonly dpi_changed=new Signal(this)
  readonly window_input=new Signal<[GameInputEvent]>(this)
  constructor(view=new Viewport2D()){
    super(view)
    view.windowEvent=event=>{
      switch(event){
        case 'focus_entered':this.focus_entered.emit();break
        case 'focus_exited':this.focus_exited.emit();break
        case 'mouse_entered':this.mouse_entered.emit();break
        case 'mouse_exited':this.mouse_exited.emit();break
        case 'dpi_changed':this.dpi_changed.emit();break
      }
    }
    if(typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT)view.windowInput=event=>this.window_input.emit(event)
  }
  get current_screen(){return 0}
  get mode(){return this[canvasViewport].display?.windowState?.fullscreen?3:0}
  get_mode(){return this.mode}
  get_window_id(){return 0}
  get_current_screen(){return 0}
  get_position_with_decorations(){return this.get_position()}
  get_size_with_decorations(){return this.get_size()}
  has_focus(){return this[canvasViewport].display?.windowState?.focused??true}
  can_draw(){return this[canvasViewport].display?.windowState?.visible??true}
  is_maximize_allowed(){return false}
  is_embedded(){return false}
  override get_final_transform(){
    // DisplayServer and the draw pass include the letterbox offset. Project
    // CanvasItems to the same backing pixels before subtracting a pointer.
    const matrix=this[canvasViewport].display?.matrix
    return matrix?Transform2D.fromAffine(matrix):super.get_final_transform()
  }
  get_size(){
    const display=this[canvasViewport].display
    return display?new Vector2i(display.pixelWidth,display.pixelHeight):super.get_size()
  }
  #pos=new Vector2i()
  get position(){return this.#pos}
  set position(v:Vector2i){this.#pos=v}
  get_position(){return this.position}
  set_position(v:Vector2i){this.position=v}
  get size(){return this.get_size()}
}

// Popup descendants keep Window ancestry and a local viewport. They draw
// over the embedding canvas, which owns the browser's physical window.
export abstract class Popup extends Window {
  readonly about_to_popup=new Signal(this)
  readonly popup_hide=new Signal(this)
  readonly visibility_changed=new Signal(this)
  constructor(){super(new Viewport2D(100,100))}
  override is_embedded(){return true}
}

let serial=0
export class ViewportTexture extends Texture2D {
  constructor(readonly viewport?:SubViewport,readonly viewport_path=''){
    super('',viewport?'viewport://'+(++serial):'',viewport?.size.x??0,viewport?.size.y??0)
  }
}

export class SubViewport extends Viewport {
  render_target_clear_mode=0
  render_target_update_mode=2
  #texture?:ViewportTexture
  constructor(){
    super(new Viewport2D(512,512))
    if(typeof GDMINI_AUDIO_LISTENER_2D==='undefined'||GDMINI_AUDIO_LISTENER_2D)this.audio_listener_enable_2d=false
    this.physics_object_picking=false
  }
  get size(){return this.get_size()}
  set size(v:Vector2i){this.set_size(v)}
  set_size(v:Vector2i){
    if(!Number.isSafeInteger(v.x)||!Number.isSafeInteger(v.y)||v.x<2||v.y<2)throw RangeError('SubViewport size')
    this[canvasViewport].resize(v.x,v.y)
    if(this.#texture)Object.assign(this.#texture,{width:v.x,height:v.y})
  }
  get_texture(path=''){return this.#texture??=new ViewportTexture(this,path)}
}
