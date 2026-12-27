import {accessors} from './accessors.js'
import {Curve} from './curve.js'
import {Texture2D} from './resources.js'
import {Vector3} from './value.js'
import type {RuntimePixels} from './ports.js'

let id=0,registered=false
function sample(curve:Curve|null,t:number){
  return curve?.sample_baked(t)??0
}
function byte(v:number){return Math.round(Math.max(0,Math.min(1,v))*255)}

abstract class CurveStrip extends Texture2D {
  declare width:number
  #image?:RuntimePixels
  #source?:readonly unknown[]
  constructor(path='',width=256){
    super(path,'@curve/'+(++id),width,1)
    if(!registered){
      registered=true
      accessors(CurveTexture,'curve texture_mode')
      accessors(CurveXYZTexture,'curve_x curve_y curve_z')
    }
  }
  set_width(n:number){
    if(!Number.isInteger(n)||n<32||n>4096)throw RangeError('Invalid curve texture width')
    this.width=n
  }
  protected abstract inputs():readonly unknown[]
  abstract sample(t:number):number|Vector3
  // Particles use the unbounded floating-point result above. A canvas texture
  // needs an RGBA8 preview, generated only when a sprite requests it.
  runtimePixels(){
    const current=this.inputs()
    if(this.#image&&this.#image.width===this.width&&current.every((v,i)=>this.#source?.[i]===v))return this.#image
    this.set_width(this.width)
    const data=new Uint8Array(this.width*4)
    for(let i=0;i<this.width;i++){
      // Godot samples CurveTexture at i / width, while GradientTexture1D
      // includes both end points. Their final texels differ on a linear ramp.
      const value=this.sample(i/this.width)
      const red=value instanceof Vector3?value.x:value
      const mono=this instanceof CurveTexture&&this.texture_mode===1
      data[4*i]=byte(red)
      data[4*i+1]=byte(value instanceof Vector3?value.y:mono?0:red)
      data[4*i+2]=byte(value instanceof Vector3?value.z:mono?0:red)
      data[4*i+3]=255
    }
    this.#source=current
    return this.#image={id:this.asset,width:this.width,height:1,data,transient:true}
  }
}
export class CurveTexture extends CurveStrip {
  curve:Curve|null=null
  texture_mode=0
  protected inputs(){return [this.curve,this.curve?.points,this.texture_mode]}
  sample(t:number){return sample(this.curve,t)}
  override duplicate(deep=false){
    return Object.assign(new CurveTexture('',this.width),{curve:deep?this.curve?.duplicate()??null:this.curve,
      texture_mode:this.texture_mode})
  }
}
export class CurveXYZTexture extends CurveStrip {
  curve_x:Curve|null=null
  curve_y:Curve|null=null
  curve_z:Curve|null=null
  protected inputs(){
    return [this.curve_x,this.curve_y,this.curve_z,this.curve_x?.points,this.curve_y?.points,this.curve_z?.points]
  }
  sample(t:number){
    return new Vector3(sample(this.curve_x,t),sample(this.curve_y,t),sample(this.curve_z,t))
  }
  override duplicate(deep=false){
    const copy=(c:Curve|null)=>deep?c?.duplicate()??null:c
    return Object.assign(new CurveXYZTexture('',this.width),
      {curve_x:copy(this.curve_x),curve_y:copy(this.curve_y),curve_z:copy(this.curve_z)})
  }
}
