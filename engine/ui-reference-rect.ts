import {Control} from './control.js'
import {Color,Vector2} from './value.js'
import {compose} from './affine.js'
import type {Affine,DrawCommand} from './ports.js'

export class ReferenceRect extends Control {
  border_color=new Color(1,0,0)
  editor_only=true
  #width=1
  get border_width(){return this.#width}
  set border_width(width:number){this.#width=Math.max(0,Math.fround(width))}
  set_border_color(color:Color){this.border_color=color}
  get_border_color(){return this.border_color}
  set_border_width(width:number){this.border_width=width}
  get_border_width(){return this.border_width}
  set_editor_only(enabled:boolean){this.editor_only=enabled}
  get_editor_only(){return this.editor_only}
  drawCommands(m:Affine,out:DrawCommand[]){
    if(this.editor_only||!this.is_inside_tree()||!this.#width||!this.border_color.a)return
    // The stroke straddles the control edges. Keep translucent corners single-covered.
    const {x:w,y:h}=this.size,b=this.#width,d=b/2
    const paint=(x:number,y:number,width:number,height:number)=>{
      if(width>0&&height>0)out.push({kind:'rect',color:this.border_color,
        transform:compose(m,[1,0,0,1,x,y]),size:new Vector2(width,height)})
    }
    if(b>=Math.min(w,h)){paint(-d,-d,w+b,h+b);return}
    paint(-d,-d,w+b,b)
    paint(-d,h-d,w+b,b)
    paint(-d,d,b,h-b)
    paint(w-d,d,b,h-b)
  }
}
