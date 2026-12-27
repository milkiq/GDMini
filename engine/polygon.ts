import {Node2D} from './canvas.js'
import {Vector2,Color} from './value.js'
import type {Affine,DrawCommand} from './ports.js'
export class Polygon2D extends Node2D {
  color=new Color(1,1,1)
  polygon:Vector2[]=[]
  #uv:Vector2[]=[]
  get uv(){return this.#uv.slice()}
  set uv(value:Vector2[]){this.#uv=value.slice()}
  get_uv(){return this.uv}
  set_uv(value:Vector2[]){this.uv=value}
  drawCommands(transform:Affine,out:DrawCommand[]){
    if(this.polygon.length>=3)out.push({kind:'polygon',points:this.polygon,color:this.color,transform,
      ...(this.#uv.length===this.polygon.length?{uv:this.#uv}:{})})
  }
}
