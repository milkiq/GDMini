import {Gradient} from './curve.js'
import {Texture2D} from './resources.js'
import type {RuntimePixels} from './ports.js'

type Layout=readonly [fill:number,repeat:number,x0:number,y0:number,x1:number,y1:number]
const f=Math.fround
function byte(x:number){return Math.max(0,Math.min(255,Math.round(f(x*255))))}
function offset(shape:Layout,x:number,y:number){
  const [fill,repeat,x0,y0,x1,y1]=shape
  const u=f(x-f(x0)),v=f(y-f(y0)),dx=f(f(x1)-f(x0)),dy=f(f(y1)-f(y0))
  if(!dx&&!dy)return 0
  let t:number
  if(fill===3){
    const a=f(Math.atan2(f(f(dx*v)-f(dy*u)),f(f(dx*u)+f(dy*v))))
    t=f((a<0?2*Math.PI+a:a)/(2*Math.PI))
  }else if(fill===2){
    t=f(Math.max(Math.abs(u),Math.abs(v))/Math.max(Math.abs(dx),Math.abs(dy)))
  }else{
    const d=f(f(dx*dx)+f(dy*dy))
    if(fill===1)t=f(f(Math.sqrt(f(f(u*u)+f(v*v))))/f(Math.sqrt(d)))
    else{
      const projection=f(f(f(dx*u)+f(dy*v))/d)
      const a=f(f(f(x0)+f(dx*projection))-f(x0)),b=f(f(f(y0)+f(dy*projection))-f(y0))
      t=f(f(Math.sqrt(f(f(a*a)+f(b*b))))/f(Math.sqrt(d)))
      if(a*dx+b*dy<0)t=-t
    }
  }
  if(repeat===1)return t<0?f(1+t%1)%1:t%1
  if(repeat===2){
    const v=Math.abs(t)%2
    return v>1?2-v:v
  }
  return Math.max(0,Math.min(1,t))
}

/** The original .png remains shared by hash. A mutation materializes an
 * instance-specific RGBA buffer lazily. A shared Gradient can drive multiple
 * texture layouts, so each texture tracks its own last sampled revision. */
export class GradientTexture2D extends Texture2D {
  #ramp:Gradient
  #version=0
  #image?:RuntimePixels
  constructor(path='',asset='',width=64,height=64,gradient=new Gradient(),
              private readonly layout:Layout=[0,0,0,0,1,0]){
    super(path,asset,width,height)
    this.#ramp=gradient
  }
  get gradient(){return this.#ramp}
  set gradient(value:Gradient){
    if(!(value instanceof Gradient))throw TypeError('GradientTexture2D needs a Gradient')
    if(value!==this.#ramp){this.#ramp=value;this.#version=-1}
  }
  get_gradient(){return this.gradient}
  set_gradient(v:Gradient){this.gradient=v}
  runtimePixels():RuntimePixels|undefined{
    const ramp=this.#ramp
    if(ramp.colorRevision===this.#version)return this.#image
    const {width,height}=this,data=new Uint8Array(width*height*4)
    const single=ramp.get_point_count()<=1?ramp.sample(0):undefined
    let i=0
    for(let y=0;y<height;y++){
      const v=height===1?0:f(y/(height-1))
      for(let x=0;x<width;x++){
        const c=single??ramp.sample(offset(this.layout,width===1?0:f(x/(width-1)),v))
        data[i++]=byte(c.r);data[i++]=byte(c.g);data[i++]=byte(c.b);data[i++]=byte(c.a)
      }
    }
    this.#version=ramp.colorRevision
    return this.#image={id:'@gradient/'+this.resource_path,width,height,data}
  }
}

export class GradientTexture1D extends Texture2D {
  #ramp:Gradient
  #version=0
  #image?:RuntimePixels
  constructor(path='',asset='',width=256,gradient=new Gradient()){
    super(path,asset,width,1)
    this.#ramp=gradient
  }
  get gradient(){return this.#ramp}
  set gradient(value:Gradient){
    if(!(value instanceof Gradient))throw TypeError('GradientTexture1D needs a Gradient')
    if(value!==this.#ramp){this.#ramp=value;this.#version=-1}
  }
  get_gradient(){return this.gradient}
  set_gradient(v:Gradient){this.gradient=v}
  runtimePixels():RuntimePixels|undefined{
    const ramp=this.#ramp
    if(ramp.colorRevision===this.#version)return this.#image
    const w=this.width,data=new Uint8Array(w*4)
    const single=ramp.get_point_count()<=1?ramp.sample(0):undefined
    let i=0
    for(let x=0;x<w;x++){
      const t=w<=1?0:f(x/(w-1))
      const c=single??ramp.sample(t)
      data[i++]=byte(c.r);data[i++]=byte(c.g);data[i++]=byte(c.b);data[i++]=byte(c.a)
    }
    this.#version=ramp.colorRevision
    return this.#image={id:'@gradient1d/'+this.resource_path,width:w,height:1,data}
  }
}
