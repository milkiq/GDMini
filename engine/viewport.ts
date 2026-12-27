import {Vector2,Vector2i,Rect2,Rect2i} from './value.js'
import {identity,inverse,transformPoint} from './affine.js'
import type {Affine,PointerEvent2D,InputEventKey} from './ports.js'

export type Aspect='keep'|'ignore'|'expand'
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
export type ViewProjection={viewMatrix():Affine;force_update_scroll():void;flushTransforms?():void}
export class Viewport2D {
  resized?:()=>void
  #resizeWatchers?:Set<()=>void>
  watchResize(fn:()=>void,active:boolean){
    if(active)(this.#resizeWatchers??=new Set()).add(fn)
    else this.#resizeWatchers?.delete(fn)
  }
  display:ViewportMapping|null=null
  setDisplay(mapping:unknown){this.display=mapping instanceof ViewportMapping?mapping:null}
  #rect:Rect2
  #renderWidth:number
  #renderHeight:number
  get size(){return this.#rect.size}
  get rect(){return this.#rect}
  camera:ViewProjection|null=null
  physics_object_picking=true
  physics_object_picking_sort=false
  physics_object_picking_first_only=false
  #handled=false
  set_input_as_handled(){this.#handled=true}
  is_input_handled(){return this.#handled}
  beginInput(){this.#handled=false}
  mousePosition=new Vector2()
  guiInput?: (event:PointerEvent2D)=>boolean|void
  guiKey?: (event:InputEventKey)=>boolean|void
  guiOwner?:()=>object|null
  guiRelease?:(candidate?:object)=>void
  guiFocusChanged?:(owner:object)=>void
  constructor(width=1152,height=648,readonly sampling:Sampling='linear',readonly snap=false,display?:unknown){
    this.setDisplay(display)
    dimensions(width,height)
    if(sampling!=='linear'&&sampling!=='nearest')throw Error('Unsupported texture sampling')
    this.#rect=new Rect2(new Vector2(),new Vector2(width,height))
    this.#renderWidth=width;this.#renderHeight=height
  }
  resize(width:number,height:number,renderWidth=width,renderHeight=height){
    dimensions(renderWidth,renderHeight)
    const changed=renderWidth!==this.#renderWidth||renderHeight!==this.#renderHeight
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
export class DisplayServer {
  constructor(private readonly viewport:Viewport2D){}
  window_get_position(windowId=0){
    if(windowId!==0)throw RangeError('Only the main window is available')
    return new Vector2i()
  }
  window_get_size(windowId=0){
    if(windowId!==0)throw RangeError('Only the main window is available')
    const vp=this.viewport
    return new Vector2i(vp.display?.pixelWidth??vp.size.x,vp.display?.pixelHeight??vp.size.y)
  }
  mouse_get_position(){
    const vp=this.viewport
    const point=vp.display?.toPixels(vp.mousePosition)??vp.mousePosition
    return new Vector2i(point.x,point.y)
  }
  is_touchscreen_available(){return !!this.viewport.display?.touchscreen}
  screen_get_dpi(screen=-1){
    if(screen!==-1&&screen!==0)throw RangeError('Only the main screen is available')
    const dpi=this.viewport.display?.dpi
    return dpi&&Number.isFinite(dpi)&&dpi>0?Math.round(dpi):96
  }
  get_display_safe_area(){
    const size=this.window_get_size(),area=this.viewport.display?.safeArea
    if(!area||![area.left,area.top,area.width,area.height].every(Number.isFinite))return new Rect2i(new Vector2i(),size)
    const left=Math.max(0,Math.ceil(area.left)),top=Math.max(0,Math.ceil(area.top))
    const right=Math.min(size.x,Math.floor(area.left+area.width)),bottom=Math.min(size.y,Math.floor(area.top+area.height))
    if(left>=right||top>=bottom)return new Rect2i(new Vector2i(),size)
    return new Rect2i(new Vector2i(left,top),new Vector2i(right-left,bottom-top))
  }
}
