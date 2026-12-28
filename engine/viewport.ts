import {Vector2,Vector2i,Rect2,Rect2i,markPacked} from './value.js'
import {GDObject,Signal} from './object.js'
import {identity,inverse,transformPoint} from './affine.js'
import type {Affine,PointerEvent2D,InputEventGesture,InputEventKey,DrawCommand,WindowState,WindowEvent,GameInputEvent} from './ports.js'
type PositionedInput=PointerEvent2D|InputEventGesture

export type Aspect='keep'|'ignore'|'expand'
declare const GDMINI_WINDOW_INPUT:boolean
const windowInput=typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT
export type ClientRect={left:number;top:number;width:number;height:number}
function dimensions(...n:number[]){
  if(n.some(v=>!Number.isFinite(v)||v<=0))throw RangeError('Invalid viewport dimensions')
}

// Logical viewport <-> physical framebuffer. CSS coordinates enter through
// fromClient(), so a fractional DPR or rounded backing size is applied once.
export class ViewportMapping {
  readonly matrix:Affine
  readonly #back:Affine
  touchscreen?:boolean
  windowState?:WindowState
  platformFeatures?:readonly string[]
  safeArea?:ClientRect
  dpi?:number
  vibrate?:(ms:number)=>void
  constructor(readonly width:number,readonly height:number,
              readonly pixelWidth:number,readonly pixelHeight:number,readonly aspect:Aspect='keep',integer=false){
    dimensions(width,height,pixelWidth,pixelHeight)
    if(aspect==='expand'){
      // Window::_update_viewport_size uses real_t ratios, then floors the
      // expanded logical viewport before selecting a whole screen scale.
      const f=Math.fround,device=f(pixelWidth/pixelHeight),design=f(width/height)
      if(Math.abs(device-design)>1e-5*Math.max(1,design)){
        if(design<device)this.width=Math.floor(f(height*device))
        else this.height=Math.floor(f(width/device))
      }
      const x=pixelWidth/this.width,y=pixelHeight/this.height
      const scale=Math.max(1,Math.floor(Math.min(x,y)))
      this.matrix=integer?Object.freeze([scale,0,0,scale,
        Math.max(0,Math.round((pixelWidth-this.width*scale)/2)),
        Math.max(0,Math.round((pixelHeight-this.height*scale)/2))]):
        Object.freeze([x,0,0,y,0,0])
      this.#back=inverse(this.matrix)
      return
    }
    if(aspect!=='keep'&&aspect!=='ignore')throw Error('Unsupported stretch aspect')
    // Window::_update_viewport_size floors the fitted framebuffer dimensions
    // before rounding margins. Keep one affine for rendering and picking.
    let w=pixelWidth,h=pixelHeight
    const f=Math.fround,device=f(w/h),design=f(width/height)
    if(aspect==='keep'&&Math.abs(device-design)>1e-5*Math.max(1,design)){
      if(device>design)w=Math.max(1,Math.floor(f(h*design)))
      else h=Math.max(1,Math.floor(f(w/design)))
    }
    if(integer){
      const scale=Math.max(1,Math.floor(Math.min(f(w/width),f(h/height))))
      w=width*scale;h=height*scale
    }
    this.matrix=Object.freeze([w/width,0,0,h/height,Math.max(0,Math.round((pixelWidth-w)/2)),
      Math.max(0,Math.round((pixelHeight-h)/2))])
    this.#back=inverse(this.matrix)
  }
  get renderWidth(){return Math.round(this.width*this.matrix[0])}
  get renderHeight(){return Math.round(this.height*this.matrix[3])}
  toPixels(p:Vector2){return transformPoint(this.matrix,p)}
  toViewport(p:Vector2){return transformPoint(this.#back,p)}
  fromClient(x:number,y:number,rect:ClientRect){
    dimensions(rect.width,rect.height)
    const [a,,,d,u,v]=this.#back
    return new Vector2((x-rect.left)*this.pixelWidth/rect.width*a+u,(y-rect.top)*this.pixelHeight/rect.height*d+v)
  }
  contains(point:Vector2){return point.x>=0&&point.y>=0&&point.x<this.width&&point.y<this.height}
}

export type Sampling='nearest'|'linear'
export const heldCamera=/* @__PURE__ */Symbol('heldCamera')
declare const GDMINI_CAMERA_VIEWPORT:boolean
export type ViewProjection={viewMatrix():Affine;force_update_scroll():void;flushTransforms?():void;[heldCamera]?():ViewProjection|null}
export class Viewport2D {
  declare audioListener2D?:{readonly global_position:Vector2;readonly global_rotation:number;current:boolean
    make_current():void;clear_current():void;is_current():boolean}
  declare audioListener2DEnabled?:boolean
  declare audioSubViews?:Set<Viewport2D>
  canvasCullMask=0xffffffff
  declare defaultTextureRepeat?:number
  windowEvent?:(event:WindowEvent)=>void
  windowInput?:(event:GameInputEvent)=>void
  // Host adapters already deliver viewport coordinates. Script injections
  // enter at the window boundary. Keep the original for window_input and
  // Input's identity-based action queries, even at an identity transform.
  #windowSources?:WeakMap<PositionedInput,PositionedInput>
  #transformPointer(event:PositionedInput,toWindow:boolean){
    const display=this.display,p=event.position
    const position=display?toWindow?display.toPixels(p):display.toViewport(p):p
    if(!('relative' in event))return event.withPosition(position,{globalPosition:position})
    const sx=display?.matrix[0]??1,sy=display?.matrix[3]??1
    const basis=(v:Vector2)=>toWindow?new Vector2(v.x*sx,v.y*sy):new Vector2(v.x/sx,v.y/sy)
    return event.withPosition(position,{globalPosition:position,relative:basis(event.relative),velocity:basis(event.velocity)})
  }
  localInput(event:GameInputEvent){
    if(!windowInput||!('position' in event))return event
    const local=this.#transformPointer(event,false)
    ;(this.#windowSources??=new WeakMap()).set(local,event)
    return local
  }
  windowSource(event:PositionedInput){
    return windowInput?this.#windowSources?.get(event)??(this.display?this.#transformPointer(event,true):event):event
  }
  orientationChanged?:()=>void
  emulatesTouch?:()=>boolean
  mouseButtonMask=0
  resized?:()=>void
  #resizeWatchers?:Set<()=>void>
  watchResize(fn:()=>void,active:boolean){
    if(active)(this.#resizeWatchers??=new Set()).add(fn)
    else this.#resizeWatchers?.delete(fn)
  }
  display:ViewportMapping|null=null
  #backingChanged=false
  setDisplay(mapping:unknown){
    const next=mapping instanceof ViewportMapping?mapping:null
    if(this.display&&next&&(this.display.pixelWidth!==next.pixelWidth||this.display.pixelHeight!==next.pixelHeight))
      this.#backingChanged=true
    this.display=next
  }
  #rect:Rect2
  #renderWidth:number
  #renderHeight:number
  get size(){return this.#rect.size}
  get rect(){return this.#rect}
  camera:ViewProjection|null=null
  get activeCamera(){
    if((typeof GDMINI_CAMERA_VIEWPORT==='undefined'||GDMINI_CAMERA_VIEWPORT)&&this.camera?.[heldCamera])
      return this.camera[heldCamera]()
    return this.camera
  }
  physics_object_picking=true
  physics_object_picking_sort=false
  physics_object_picking_first_only=false
  #handled=false
  set_input_as_handled(){this.#handled=true}
  is_input_handled(){return this.#handled}
  beginInput(){this.#handled=false}
  mousePosition=new Vector2()
  guiInput?: (event:PointerEvent2D)=>boolean|void
  declare guiGesture?: (event:InputEventGesture)=>boolean|void
  guiPopup?:{input(event:PointerEvent2D):boolean;key?(event:InputEventKey):boolean;draw(out:DrawCommand[]):void;close():void}
  // Embedded child windows have their own GUI router and input coordinates.
  // Unlike a menu, a modal window intercepts events before parent _input().
  declare guiDialogs?:{
    exclusive:boolean
    guiDialogInput(event:GameInputEvent):boolean
    guiDialogDraw(out:DrawCommand[],paint:(owner:object,view:Viewport2D)=>DrawCommand[]):void
  }[]
  guiKey?: (event:InputEventKey)=>boolean|void
  guiOwner?:()=>object|null
  guiRelease?:(candidate?:object)=>void
  guiFocusChanged?:(owner:object)=>void
  constructor(width=1152,height=648,readonly sampling:Sampling='linear',readonly snap=false,display?:unknown){
    this.setDisplay(display)
    dimensions(width,height)
    if(sampling!=='linear'&&sampling!=='nearest')throw Error('Unsupported texture sampling')
    this.#rect=new Rect2(new Vector2(),new Vector2(width,height))
    this.#renderWidth=this.display?.renderWidth??width
    this.#renderHeight=this.display?.renderHeight??height
  }
  resize(width:number,height:number,renderWidth=width,renderHeight=height){
    dimensions(renderWidth,renderHeight)
    const changed=this.#backingChanged||renderWidth!==this.#renderWidth||renderHeight!==this.#renderHeight
    this.#backingChanged=false
    this.#renderWidth=renderWidth;this.#renderHeight=renderHeight
    dimensions(width,height)
    if(this.size.x===width&&this.size.y===height){if(changed)this.resized?.();return}
    this.#rect=new Rect2(new Vector2(),new Vector2(width,height))
    this.camera?.force_update_scroll()
    if(this.#resizeWatchers)for(const fn of this.#resizeWatchers)fn()
    this.resized?.()
  }
  // Camera is the inverse of a world transform. Godot 4.8 snaps it using
  // ceil and the parity of the physical content, before the viewport scales.
  drawTransform(matrix:Affine):Affine{
    if(!this.snap)return matrix
    const [a,b,c,d,x,y]=matrix
    return [a,b,c,d,Math.ceil(x-(this.#renderWidth%2?0:.5)),Math.ceil(y-(this.#renderHeight%2?0:.5))]
  }
  flushTransforms(){
    if(this.camera?.flushTransforms)this.camera.flushTransforms()
    else this.camera?.force_update_scroll()
  }
  get canvasTransform(){return this.camera?.viewMatrix()??identity}
  worldToViewport(point:Vector2){return transformPoint(this.canvasTransform,point)}
  viewportToWorld(point:Vector2){return transformPoint(inverse(this.canvasTransform),point)}
}

// A mini game has one virtual display whose origin is the canvas origin.
// Window and pointer positions use physical pixels including letterboxing.
function checkScreen(screen:number){
  if(!Number.isInteger(screen)||screen< -4||screen>0)throw RangeError('Only the main screen is available')
}
function checkWindow(id:number){
  if(id!==0)throw RangeError('Only the main window is available')
}
export class DisplayServer extends GDObject {
  readonly orientation_changed=new Signal<[number]>(this)
  constructor(private readonly viewport=new Viewport2D(),
              private readonly host?:Pick<ViewportMapping,'platformFeatures'|'windowState'|'touchscreen'|'dpi'|'safeArea'>){
    super()
    viewport.orientationChanged=()=>this.orientation_changed.emit(this.screen_get_orientation()%2?1:2)
  }
  get #state(){return this.viewport.display?.windowState??this.host?.windowState}
  get_name(){return (this.viewport.display?.platformFeatures??this.host?.platformFeatures)?.includes('mobile')?'mini':'web'}
  has_feature(feature:number){
    switch(feature){
      case 2:return true
      case 3:return this.#state?.mouse??this.get_name()==='web'
      case 6:return !!this.#state?.virtualKeyboard
      case 7:return !!this.#state?.setCursor
      case 10:return this.get_name()==='web'&&!this.#state?.virtualKeyboard
      default:return false
    }
  }
  is_dark_mode_supported(){return this.#state?.dark!==undefined}
  is_dark_mode(){return !!this.#state?.dark}
  accessibility_should_reduce_animation(){return !!this.#state?.reducedMotion}
  accessibility_should_increase_contrast(){return !!this.#state?.highContrast}
  get_screen_count(){return 1}
  get_primary_screen(){return 0}
  get_keyboard_focus_screen(){return 0}
  get_screen_from_rect(rect:Rect2i){
    const size=this.screen_get_size(),p=rect.position
    return rect.size.x>0&&rect.size.y>0&&p.x<size.x&&p.y<size.y&&p.x+rect.size.x>0&&p.y+rect.size.y>0?0:-1
  }
  screen_get_position(screen=-1){checkScreen(screen);return new Vector2i()}
  screen_get_size(screen=-1){
    checkScreen(screen)
    const s=this.#state
    return s?.screenWidth&&s.screenHeight?new Vector2i(s.screenWidth,s.screenHeight):this.window_get_size()
  }
  screen_get_usable_rect(screen=-1){checkScreen(screen);return new Rect2i(new Vector2i(),this.window_get_size())}
  screen_get_scale(screen=-1){checkScreen(screen);return this.#state?.scale??1}
  screen_get_max_scale(){return this.screen_get_scale()}
  screen_get_refresh_rate(screen=-1){checkScreen(screen);return -1}
  screen_get_orientation(screen=-1){
    checkScreen(screen)
    const size=this.screen_get_size()
    return this.#state?.orientation??(size.x>=size.y?0:1)
  }
  get_window_list(){return markPacked([0],30)}
  get_window_at_screen_position(_position:Vector2i){return 0}
  window_get_current_screen(windowId=0){checkWindow(windowId);return 0}
  window_get_mode(windowId=0){checkWindow(windowId);return this.#state?.fullscreen?3:0}
  window_get_position_with_decorations(windowId=0){return this.window_get_position(windowId)}
  window_get_size_with_decorations(windowId=0){return this.window_get_size(windowId)}
  window_is_focused(windowId=0){checkWindow(windowId);return this.#state?.focused??true}
  window_can_draw(windowId=0){checkWindow(windowId);return this.#state?.visible??true}
  window_is_maximize_allowed(windowId=0){checkWindow(windowId);return false}
  window_get_vsync_mode(windowId=0){checkWindow(windowId);return 1}
  window_get_position(windowId=0){
    checkWindow(windowId)
    return new Vector2i()
  }
  window_get_size(windowId=0){
    checkWindow(windowId)
    const vp=this.viewport
    return new Vector2i(vp.display?.pixelWidth??vp.size.x,vp.display?.pixelHeight??vp.size.y)
  }
  mouse_get_position(){
    const vp=this.viewport
    const point=vp.display?.toPixels(vp.mousePosition)??vp.mousePosition
    return new Vector2i(point.x,point.y)
  }
  mouse_get_button_state(){return this.viewport.mouseButtonMask}
  cursor_set_shape(shape:number){this.#state?.setCursor?.(shape)}
  cursor_get_shape(){return this.#state?.cursor??0}
  mouse_set_mode(mode:number){this.#state?.setMouseMode?.(mode)}
  mouse_get_mode(){return this.#state?.mouseMode??0}
  is_touchscreen_available(){return !!(this.viewport.display?.touchscreen??this.host?.touchscreen)||!!this.viewport.emulatesTouch?.()}
  screen_get_dpi(screen=-1){
    checkScreen(screen)
    const dpi=this.viewport.display?.dpi??this.host?.dpi
    return dpi&&Number.isFinite(dpi)&&dpi>0?Math.round(dpi):96
  }
  get_display_safe_area(screen=-1){
    checkScreen(screen)
    const size=this.window_get_size(),area=this.viewport.display?.safeArea??this.host?.safeArea
    if(!area||![area.left,area.top,area.width,area.height].every(Number.isFinite))return new Rect2i(new Vector2i(),size)
    const left=Math.max(0,Math.ceil(area.left)),top=Math.max(0,Math.ceil(area.top))
    const right=Math.min(size.x,Math.floor(area.left+area.width)),bottom=Math.min(size.y,Math.floor(area.top+area.height))
    if(left>=right||top>=bottom)return new Rect2i(new Vector2i(),size)
    return new Rect2i(new Vector2i(left,top),new Vector2i(right-left,bottom-top))
  }
}
