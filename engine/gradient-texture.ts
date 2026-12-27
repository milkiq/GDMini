import {Gradient,gradientPixels,type GradientLayout as Layout} from './curve.js'
import {Vector2} from './value.js'
import {Texture2D} from './resources.js'
import type {RuntimePixels} from './ports.js'

let sequence=0
function dimension(n:number){
  if(!Number.isInteger(n)||n<1||n>16384)throw RangeError('Invalid gradient texture dimension')
  return n
}

/** Static imports keep using the shared raster. Each mutable texture has a
 * separate upload key and tracks the last sampled revision of its Gradient. */
abstract class GradientTexture extends Texture2D {
  declare width:number
  #ramp:Gradient|null
  #version:number
  #image?:RuntimePixels
  #width:number
  #height:number
  #repeat:number
  readonly #id:string
  constructor(path:string,asset:string,w:number,h:number,gradient:Gradient|null,repeat=0){
    const id='@gradient/'+(++sequence)
    super(path,asset||id,w,h,repeat)
    this.#id=id
    this.#ramp=gradient;this.#version=asset?0:-1
    this.#width=w;this.#height=h;this.#repeat=repeat
  }
  get gradient(){return this.#ramp}
  set gradient(value:Gradient|null){
    if(value!==null&&!(value instanceof Gradient))throw TypeError('Expected a Gradient')
    if(value!==this.#ramp){this.#ramp=value;this.invalidate()}
  }
  get_gradient(){return this.gradient}
  set_gradient(v:Gradient|null){this.gradient=v}
  set_width(w:number){this.width=dimension(w);this.invalidate()}
  protected invalidate(){this.#version=-1;this.emit_changed?.()}
  protected abstract shape():Layout|null
  override get_image(){
    if(!this.#image)this.#version=-1
    return super.get_image()
  }
  runtimePixels():RuntimePixels|undefined{
    const ramp=this.#ramp,ver=ramp?.colorRevision??0,{width,height,repeat}=this
    if(this.#version===ver&&this.#width===width&&this.#height===height&&this.#repeat===repeat)return this.#image
    dimension(width);dimension(height)
    const data=gradientPixels(ramp,width,height,this.shape())
    this.#width=width;this.#height=height;this.#repeat=repeat;this.#version=ver
    return this.#image={id:this.#id,width,height,data,transient:!this.resource_path}
  }
}

export class GradientTexture2D extends GradientTexture {
  declare height:number
  // Gradient repeat controls stop sampling, independently of canvas UV wrap.
  readonly texture_repeat=0
  declare repeat:number
  #fill:number
  #from:Vector2
  #to:Vector2
  constructor(path='',asset='',width=64,height=64,gradient:Gradient|null=null,layout:Layout=[0,0,0,0,1,0]){
    super(path,asset,width,height,gradient,layout[1])
    this.#fill=layout[0]
    this.#from=new Vector2(layout[2],layout[3])
    this.#to=new Vector2(layout[4],layout[5])
  }
  protected shape():Layout{return [this.fill,this.repeat,this.fill_from.x,this.fill_from.y,this.fill_to.x,this.fill_to.y]}
  set_height(h:number){this.height=dimension(h);this.invalidate()}
  get fill(){return this.#fill}
  set fill(n:number){
    if(!Number.isInteger(n)||n<0||n>3)throw RangeError('Invalid gradient fill')
    this.#fill=n;this.invalidate()
  }
  get fill_from(){return this.#from}
  set fill_from(v:Vector2){this.#from=v;this.invalidate()}
  get fill_to(){return this.#to}
  set fill_to(v:Vector2){this.#to=v;this.invalidate()}
  set_fill(n:number){this.fill=n}
  get_fill(){return this.fill}
  get_repeat(){return this.repeat}
  set_repeat(v:number){this.repeat=v;this.invalidate()}
  get_fill_from(){return this.fill_from}
  get_fill_to(){return this.fill_to}
  set_fill_from(v:Vector2){this.fill_from=v}
  set_fill_to(v:Vector2){this.fill_to=v}
  override duplicate(deep=false):GradientTexture2D{
    return new GradientTexture2D('','',this.width,this.height,deep?this.gradient?.duplicate()??null:this.gradient,this.shape())
  }
}

export class GradientTexture1D extends GradientTexture {
  constructor(path='',asset='',width=256,gradient:Gradient|null=null){super(path,asset,width,1,gradient)}
  protected shape(){return null}
  override duplicate(deep=false):GradientTexture1D{
    return new GradientTexture1D('','',this.width,deep?this.gradient?.duplicate()??null:this.gradient)
  }
}
