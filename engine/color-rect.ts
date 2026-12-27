import {Control} from './control.js'
import {Color} from './value.js'
import type {Affine,DrawCommand} from './ports.js'

export class ColorRect extends Control {
  color=new Color(1,1,1)
  set_color(v:Color){this.color=v}
  get_color(){return this.color}
  drawCommands(transform:Affine,out:DrawCommand[]){
    const size=this.size
    if(size.x>0&&size.y>0)out.push({kind:'rect',size,color:this.color,transform})
  }
}
