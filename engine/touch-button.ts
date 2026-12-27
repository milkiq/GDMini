import {Node2D} from './canvas.js'
import {entered,leaving,nodeViewport,processingChanged,viewportInput,nativeInput} from './tree.js'
import {InputEventAction,InputEventScreenTouch,InputEventScreenDrag,
  type InputEvent,type Affine,type DrawCommand,type Texture} from './ports.js'
import {Signal} from './object.js'
import {Vector2,Rect2} from './value.js'
import {Transform2D} from './affine.js'
import {RectangleShape2D,type Shape2D} from './rectangle.js'
import type {BitMap} from './bit-map.js'

declare const GDMINI_SHAPE_TESTS:boolean
const origin=new Vector2()
let unit:RectangleShape2D|undefined

// A Node2D observes viewport input independently of Control GUI focus. Each
// button may have one owner, and a contact can press overlapping buttons.
export class TouchScreenButton extends Node2D {
  readonly pressed=new Signal(this)
  readonly released=new Signal(this)
  texture_normal:Texture|null=null
  texture_pressed:Texture|null=null
  shape:Shape2D|null=null
  bitmask:BitMap|null=null
  shape_centered=true
  shape_visible=true
  passby_press=false
  visibility_mode=0
  action=''
  #finger=-1
  constructor(){
    super()
    this.visibility_changed.connect(()=>{
      if(!this.is_inside_tree())return
      const visible=this.is_visible_in_tree()&&this.#available()
      this.set_process_input(visible)
      if(!visible)this.#release()
    })
  }
  #available(){
    return this.visibility_mode===0||!!nodeViewport(this)?.display?.touchscreen||
      !!this.get_tree().services.emulateTouchFromMouse
  }
  #processing=()=>{if(!this.can_process())this.#release()}
  override [entered](){
    super[entered]()
    const tree=this.get_tree()
    ;(tree[processingChanged]??=new Set()).add(this.#processing)
    this.set_process_input(this.is_visible_in_tree()&&this.#available())
  }
  override [leaving](){
    this.get_tree()[processingChanged]?.delete(this.#processing)
    this.#release(true)
    super[leaving]()
  }
  #inside(point:Vector2){
    const p=this.make_canvas_position_local(point)
    if((typeof GDMINI_SHAPE_TESTS==='undefined'||GDMINI_SHAPE_TESTS)&&this.shape){
      // Godot collides the shape with a 1x1 rectangle beginning at the
      // local coordinate. Centering uses the normal texture, if present.
      const center=this.shape_centered?this.anchorRect().size.times(.5):origin
      unit??=new RectangleShape2D(new Vector2(1,1))
      if(this.shape.collide(new Transform2D(0,center),unit,new Transform2D(0,p.plus(new Vector2(.5,.5)))))return true
    }
    if(this.bitmask)return this.bitmask.get_bit(Math.floor(p.x),Math.floor(p.y))
    return !this.shape&&this.anchorRect().has_point(p)
  }
  override [nativeInput](event:InputEvent){
    // The touchscreen-only mode gates initial registration and drawing.
    // Switching it mid-contact must still let the owner release its action.
    if(!this.is_visible_in_tree()||(!this.is_pressed()&&!this.#available()))return
    if(event instanceof InputEventScreenTouch){
      if(!event.is_pressed()){
        if(this.#finger===event.index)this.#release()
        return
      }
    }else if(!this.passby_press||!(event instanceof InputEventScreenDrag))return
    if(this.is_pressed()&&(!this.passby_press||event.index!==this.#finger))return
    if(!this.#inside(event.position)){if(this.passby_press)this.#release();return}
    if(this.is_pressed())return
    this.#finger=event.index
    this.#send(true)
    this.pressed.emit()
  }
  #send(pressed:boolean,exiting=false){
    if(!this.action)return
    const tree=this.get_tree()
    tree.input.set(this.action,pressed)
    // push_input enters the owning viewport directly. parse_input_event
    // would count the event as a second physical source for this action.
    if(!exiting)tree[viewportInput](new InputEventAction(this.action,pressed),nodeViewport(this))
  }
  #release(exiting=false){
    if(!this.is_pressed())return
    this.#finger=-1
    this.#send(false,exiting)
    if(!exiting)this.released.emit()
  }
  override anchorRect(){
    const t=this.texture_normal
    return new Rect2(origin,t?new Vector2(t.width,t.height):origin)
  }
  override drawCommands(transform:Affine,out:DrawCommand[]){
    if(!this.is_inside_tree()||!this.#available())return
    const texture=this.is_pressed()?this.texture_pressed??this.texture_normal:this.texture_normal
    if(texture?.width&&texture.height)out.push({kind:'image',transform,texture,offset:origin})
  }
  is_pressed(){return this.#finger!==-1}
  get_action(){return this.action}
  set_action(v:string){this.action=v}
  get_texture_normal(){return this.texture_normal}
  set_texture_normal(v:Texture|null){this.texture_normal=v}
  get_texture_pressed(){return this.texture_pressed}
  set_texture_pressed(v:Texture|null){this.texture_pressed=v}
  set_shape(v:Shape2D|null){this.shape=v}
  get_shape(){return this.shape}
  set_bitmask(v:BitMap|null){this.bitmask=v}
  get_bitmask(){return this.bitmask}
  set_shape_centered(v:boolean){this.shape_centered=v}
  is_shape_centered(){return this.shape_centered}
  set_shape_visible(v:boolean){this.shape_visible=v}
  is_shape_visible(){return this.shape_visible}
  set_passby_press(v:boolean){this.passby_press=v}
  is_passby_press_enabled(){return this.passby_press}
  set_visibility_mode(v:number){this.visibility_mode=v}
  get_visibility_mode(){return this.visibility_mode}
}
