import {Node2D} from './canvas.js'
import {Vector2,Color} from './value.js'
import type {Affine,DrawCommand} from './ports.js'
export class Polygon2D extends Node2D {
  color=new Color(1,1,1)
  polygon:Vector2[]=[]
  drawCommands(transform:Affine,out:DrawCommand[]){
    if(this.polygon.length>=3)out.push({kind:'polygon',points:this.polygon,color:this.color,transform})
  }
}
