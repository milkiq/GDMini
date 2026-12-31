import type {Color} from '../value.js'
import type {DrawOp} from './canvas.js'
import type {Surface} from './resources.js'

// Adjacent untextured shapes within one CanvasItem share model and tint
// uniforms. Keep their local positions and per-command colors in draw order.
export class CanvasBatch {
  readonly primitive=3
  private points=new Float32Array(0)
  private elements=new Uint32Array(0)
  private first?:DrawOp
  private length=0
  private used=0
  count=0
  revision=0
  get vertices(){return this.points.subarray(0,this.used)}
  get 12(){return this.elements.subarray(0,this.count)}
  begin(first:DrawOp,length:number){
    // CanvasNode rebuilds the entire command list on queue_redraw().
    if(first===this.first&&length===this.length)return false
    this.first=first;this.length=length
    this.used=this.count=0
    this.revision++
    return true
  }
  append(surface:Surface,color:Color){
    const pos=surface[0],indices=surface[12],offset=this.used/6
    if(!color.a||!indices?.length)return
    if(this.points.length<this.used+pos.length*2){
      const next=new Float32Array(Math.max(96,this.points.length*2,this.used+pos.length*2))
      next.set(this.points)
      this.points=next
    }
    if(this.elements.length<this.count+indices.length){
      const next=new Uint32Array(Math.max(24,this.elements.length*2,this.count+indices.length))
      next.set(this.elements)
      this.elements=next
    }
    for(let i=0;i<pos.length;i+=3){
      const k=this.used,p=this.points
      p[k]=pos[i];p[k+1]=pos[i+1]
      p[k+2]=color.r;p[k+3]=color.g;p[k+4]=color.b;p[k+5]=color.a
      this.used+=6
    }
    for(const i of indices)this.elements[this.count++]=offset+i
  }
}
