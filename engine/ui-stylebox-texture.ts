import {StyleBox,content,margin,paint,rgba,side,type FlatBox,type Quad,type Values} from './ui-stylebox-base.js'
import {Color,Rect2,Vector2} from './value.js'
import type {Texture} from './ports.js'

type Spec={
  content?:Quad;slice?:Quad;expand?:Quad;region?:Quad;tint?:Quad;center?:boolean
  horizontal?:number;vertical?:number
}
export class StyleBoxTexture extends StyleBox {
  static readonly AXIS_STRETCH_MODE_STRETCH=0
  static readonly AXIS_STRETCH_MODE_TILE=1
  static readonly AXIS_STRETCH_MODE_TILE_FIT=2
  #texture:Texture|null
  #slice:Values
  #expand:Values
  #region:Rect2
  #tint:Color
  #center:boolean
  #horizontal:number
  #vertical:number
  constructor(path='',spec:Spec={},texture:Texture|null=null){
    super(path,spec)
    this.#texture=texture
    this.#slice=[...spec.slice??[0,0,0,0]]
    this.#expand=[...spec.expand??[0,0,0,0]]
    const [x,y,w,h]=spec.region??[0,0,0,0]
    this.#region=new Rect2(new Vector2(x,y),new Vector2(w,h))
    this.#tint=new Color(...spec.tint??[1,1,1,1])
    this.#center=spec.center??true
    this.#horizontal=spec.horizontal??0
    this.#vertical=spec.vertical??0
  }
  get texture(){return this.#texture}
  set texture(v:Texture|null){if(this.#texture!==v){this.#texture=v;this.emit_changed()}}
  get region_rect(){return this.#region}
  set region_rect(v:Rect2){
    if(this.#region.position.equals(v.position)&&this.#region.size.equals(v.size))return
    this.#region=v
    this.emit_changed()
  }
  get modulate_color(){return this.#tint}
  set modulate_color(v:Color){if(!this.#tint.equals(v)){this.#tint=v;this.emit_changed()}}
  get draw_center(){return this.#center}
  set draw_center(v:boolean){this.#center=v;this.emit_changed()}
  get axis_stretch_horizontal(){return this.#horizontal}
  set axis_stretch_horizontal(v:number){
    if(v>=0&&v<=2){this.#horizontal=v;this.emit_changed()}
  }
  get axis_stretch_vertical(){return this.#vertical}
  set axis_stretch_vertical(v:number){
    if(v>=0&&v<=2){this.#vertical=v;this.emit_changed()}
  }
  set_texture(v:Texture|null){this.texture=v}
  get_texture(){return this.texture}
  set_region_rect(v:Rect2){this.region_rect=v}
  get_region_rect(){return this.region_rect}
  set_modulate(v:Color){this.modulate_color=v}
  get_modulate(){return this.modulate_color}
  set_draw_center(v:boolean){this.draw_center=v}
  is_draw_center_enabled(){return this.draw_center}
  set_h_axis_stretch_mode(v:number){this.axis_stretch_horizontal=v}
  get_h_axis_stretch_mode(){return this.axis_stretch_horizontal}
  set_v_axis_stretch_mode(v:number){this.axis_stretch_vertical=v}
  get_v_axis_stretch_mode(){return this.axis_stretch_vertical}
  get texture_margin_left(){return this.#slice[0]}
  set texture_margin_left(v:number){this.set_texture_margin(0,v)}
  get texture_margin_top(){return this.#slice[1]}
  set texture_margin_top(v:number){this.set_texture_margin(1,v)}
  get texture_margin_right(){return this.#slice[2]}
  set texture_margin_right(v:number){this.set_texture_margin(2,v)}
  get texture_margin_bottom(){return this.#slice[3]}
  set texture_margin_bottom(v:number){this.set_texture_margin(3,v)}
  set_texture_margin(i:number,v:number){this.#slice[side(i)]=Math.fround(v);this.emit_changed()}
  get_texture_margin(i:number){return this.#slice[side(i)]}
  set_texture_margin_all(v:number){this.#slice.fill(Math.fround(v));this.emit_changed()}
  get expand_margin_left(){return this.#expand[0]}
  set expand_margin_left(v:number){this.set_expand_margin(0,v)}
  get expand_margin_top(){return this.#expand[1]}
  set expand_margin_top(v:number){this.set_expand_margin(1,v)}
  get expand_margin_right(){return this.#expand[2]}
  set expand_margin_right(v:number){this.set_expand_margin(2,v)}
  get expand_margin_bottom(){return this.#expand[3]}
  set expand_margin_bottom(v:number){this.set_expand_margin(3,v)}
  set_expand_margin(i:number,v:number){this.#expand[side(i)]=Math.fround(v);this.emit_changed()}
  get_expand_margin(i:number){return this.#expand[side(i)]}
  set_expand_margin_all(v:number){this.#expand.fill(Math.fround(v));this.emit_changed()}
  override [margin](i:number){return this.#slice[i]}
  #patch(){
    const {position:p,size:s}=this.#region
    return {slice:[...this.#slice] as Quad,region:[p.x,p.y,s.x,s.y] as Quad,tint:rgba(this.#tint),
      center:this.#center,horizontal:this.#horizontal,vertical:this.#vertical}
  }
  override [paint]():FlatBox{
    const box=super[paint]()
    if(this.#texture){
      box.patch={...this.#patch(),texture:this.#texture}
      if(this.#expand.some(v=>v!==0))box.expand=[...this.#expand]
    }
    return box
  }
  override duplicate(_deep=false){
    return new StyleBoxTexture('',{content:this[content],expand:this.#expand,...this.#patch()},this.#texture)
  }
}
