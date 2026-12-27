import {Resource} from './resource.js'
import {Color,Rect2i,Vector2i} from './value.js'
import {packedBytes} from './bytes.js'
import {Pixels,layout,resample} from './image-codec.js'

const f=Math.fround
const basePoint=new Vector2i()
function region(x:number,y:number,w:number,h:number){
  return new Rect2i(new Vector2i(x,y),new Vector2i(w,h))
}
function over(dst:Color,src:Color){
  const sa=f(1-src.a),alpha=f(f(dst.a*sa)+src.a)
  if(alpha===0)return new Color(0,0,0,0)
  const channel=(a:number,b:number)=>f(f(f(a*dst.a)*sa)+f(b*src.a))/alpha
  return new Color(channel(dst.r,src.r),channel(dst.g,src.g),channel(dst.b,src.b),alpha)
}
export const rgbaPixels=/* @__PURE__ */Symbol('rgbaPixels')

// The image owns its data. Packed arrays, regions and uploaded texture levels
// are snapshots so scripts can continue painting without changing a prior copy.
export class Image extends Resource {
  #pixels=new Pixels(0,0)
  #width=0
  #height=0
  #mipmaps=false
  #offsets=[0]
  static create_empty(width:number,height:number,mipmaps:boolean,format:number){
    const image=new Image()
    image.#init(width,height,mipmaps,format)
    return image
  }
  static create(width:number,height:number,mipmaps:boolean,format:number){
    return Image.create_empty(width,height,mipmaps,format)
  }
  static create_from_data(width:number,height:number,mipmaps:boolean,format:number,data:ArrayLike<number>){
    const image=new Image()
    image.set_data(width,height,mipmaps,format,data)
    return image
  }
  #init(w:number,h:number,mipmaps:boolean,format:number,data?:ArrayLike<number>){
    const {count,offsets}=layout(w,h,format,mipmaps)
    this.#pixels=new Pixels(format,count,data)
    this.#width=w;this.#height=h;this.#mipmaps=mipmaps;this.#offsets=offsets
  }
  #replace(other:Image){
    this.#pixels=other.#pixels
    this.#width=other.#width;this.#height=other.#height
    this.#mipmaps=other.#mipmaps;this.#offsets=other.#offsets
  }
  set_data(width:number,height:number,mipmaps:boolean,format:number,data:ArrayLike<number>){
    this.#init(width,height,mipmaps,format,data)
  }
  get_width(){return this.#width}
  get_height(){return this.#height}
  get_size(){return new Vector2i(this.#width,this.#height)}
  get_format(){return this.#pixels.format}
  get_data(){return packedBytes(this.#pixels.bytes)}
  get_data_size(){return this.#pixels.bytes.length}
  is_empty(){return this.#width===0}
  is_compressed(){return false}
  has_mipmaps(){return this.#mipmaps}
  get_mipmap_count(){return this.#offsets.length-1}
  get_mipmap_offset(mipmap:number){
    if(this.#offsets[mipmap]===undefined)throw RangeError('Invalid mipmap level')
    return this.#offsets[mipmap]*this.#pixels.step
  }
  override duplicate(_deep=false):Image{
    return this.is_empty()?new Image():Image.create_from_data(this.#width,this.#height,this.#mipmaps,
      this.get_format(),this.#pixels.bytes)
  }
  copy_from(other:Image){if(this!==other)this.#replace(other.duplicate())}
  [rgbaPixels](){
    const count=this.#width*this.#height
    return this.get_format()===5?this.#pixels.bytes.subarray(0,count*4):this.#pixels.convert(5,count).bytes
  }
  convert(format:number){
    if(!this.is_empty()&&format!==this.get_format())this.#pixels=this.#pixels.convert(format)
  }
  #index(x:number,y:number){
    if(x<0||y<0||x>=this.#width||y>=this.#height||!Number.isInteger(x)||!Number.isInteger(y))
      throw RangeError('Pixel outside image')
    return y*this.#width+x
  }
  set_pixel(x:number,y:number,color:Color){this.#pixels.set(this.#index(x,y),color)}
  get_pixel(x:number,y:number){return this.#pixels.get(this.#index(x,y))}
  set_pixelv(p:Vector2i,color:Color){this.set_pixel(p.x,p.y,color)}
  get_pixelv(p:Vector2i){return this.get_pixel(p.x,p.y)}
  #fill(at:number,count:number,color:Color){
    if(count<=0)return
    const p=this.#pixels,start=at*p.step,size=count*p.step
    p.set(at,color)
    for(let n=p.step;n<size;n*=2)p.bytes.copyWithin(start+n,start,start+Math.min(n,size-n))
  }
  fill(color:Color){this.#fill(0,this.#pixels.count,color)}
  fill_rect(rect:Rect2i,color:Color){
    const x=Math.max(rect.position.x,0),y=Math.max(rect.position.y,0)
    const w=Math.min(rect.end.x,this.#width)-x,h=Math.min(rect.end.y,this.#height)-y
    if(w<1||h<1)return
    const p=this.#pixels,a=(y*this.#width+x)*p.step
    this.#fill(y*this.#width+x,w,color)
    for(let i=1;i<h;i++)p.bytes.copyWithin(a+i*this.#width*p.step,a,a+w*p.step)
  }
  #copy(src:Image,mask:Image|null,rect:Rect2i,point:Vector2i,blend:boolean){
    if(this.get_format()!==src.get_format())throw RangeError('Image formats must match')
    if(mask&&(mask.#width!==src.#width||mask.#height!==src.#height))throw RangeError('Mask dimensions must match source')
    const x=Math.max(0,-rect.position.x,-point.x),y=Math.max(0,-rect.position.y,-point.y)
    const w=Math.min(rect.size.x,src.#width-rect.position.x,this.#width-point.x)-x
    const h=Math.min(rect.size.y,src.#height-rect.position.y,this.#height-point.y)-y
    if(w<1||h<1)return
    const first=(rect.position.y+y)*src.#width+rect.position.x+x,dest=(point.y+y)*this.#width+point.x+x
    const target=this.#pixels,origin=src===this?src.duplicate().#pixels:src.#pixels
    const coverage=mask===this?(src===this?origin:this.duplicate().#pixels):mask?mask.#pixels:null
    for(let row=0;row<h;row++){
      const from=first+row*src.#width,to=dest+row*this.#width
      if(!blend&&!coverage){
        const stride=target.step
        target.bytes.set(origin.bytes.subarray(from*stride,(from+w)*stride),to*stride)
        continue
      }
      for(let col=0;col<w;col++){
        const i=from+col,j=to+col
        if(coverage&&coverage.get(i).a===0)continue
        if(blend){
          const color=origin.get(i)
          if(color.a!==0)target.set(j,over(target.get(j),color))
        }else{
          const n=target.step
          target.bytes.set(origin.bytes.subarray(i*n,(i+1)*n),j*n)
        }
      }
    }
  }
  blit_rect(src:Image,rect:Rect2i,point:Vector2i){this.#copy(src,null,rect,point,false)}
  blend_rect(src:Image,rect:Rect2i,point:Vector2i){this.#copy(src,null,rect,point,true)}
  blit_rect_mask(src:Image,mask:Image,rect:Rect2i,point:Vector2i){this.#copy(src,mask,rect,point,false)}
  blend_rect_mask(src:Image,mask:Image,rect:Rect2i,point:Vector2i){this.#copy(src,mask,rect,point,true)}
  get_region(rect:Rect2i){
    const out=Image.create_empty(rect.size.x,rect.size.y,this.#mipmaps,this.get_format())
    out.blit_rect(this,rect,basePoint)
    return out
  }
  crop(width:number,height:number){
    const out=this.get_region(region(0,0,width,height))
    if(out.#mipmaps)out.generate_mipmaps()
    this.#replace(out)
  }
  resize_to_po2(square=false,interpolation=1){
    const w=2**Math.ceil(Math.log2(this.#width)),h=2**Math.ceil(Math.log2(this.#height))
    this.resize(square?Math.max(w,h):w,square?Math.max(w,h):h,interpolation)
  }
  resize(width:number,height:number,interpolation=1){
    if(this.is_empty())throw Error('Cannot resize an empty image')
    if(![0,1,2,3,4].includes(interpolation))throw RangeError('Unsupported image interpolation')
    const w=this.#width,h=this.#height,format=this.get_format()
    if(w===width&&h===height)return
    layout(width,height,format,this.#mipmaps)
    const source=format===6||format===7?this.#pixels.convert(5):this.#pixels
    const sample=(level:number)=>resample(source,this.#offsets[level],Math.max(1,w>>level),Math.max(1,h>>level),
      width,height,interpolation===3?1:interpolation)
    const scale=f(f(f(width/w)+f(height/h))/2)
    const lod=interpolation===3&&scale<1?Math.min(this.get_mipmap_count(),f(Math.log2(1/scale))):0
    const lo=Math.floor(lod),hi=Math.ceil(lod)
    const result=sample(lo)
    if(hi!==lo){
      const next=sample(hi).bytes,weight=Math.floor(f(1-(lod-lo))*256)
      for(let i=0;i<result.bytes.length;i++)result.bytes[i]=(result.bytes[i]*weight+next[i]*(256-weight))>>8
    }
    const out=new Image()
    out.#width=width;out.#height=height;out.#pixels=result
    if(this.#mipmaps)out.generate_mipmaps()
    out.convert(format)
    this.#replace(out)
  }
  shrink_x2(){
    if(this.is_empty()||this.#width===1&&this.#height===1)return
    const preserve=this.#mipmaps
    if(!preserve)this.generate_mipmaps()
    const w=Math.max(1,this.#width>>1),h=Math.max(1,this.#height>>1)
    const start=this.get_mipmap_offset(1),p=this.#pixels
    this.#init(w,h,preserve,p.format,p.bytes.subarray(start,preserve?p.bytes.length:start+w*h*p.step))
  }
  #permute(mode:number){
    if(this.is_empty())return
    const w=this.#width,h=this.#height,turn=mode>=3
    const out=Image.create_empty(turn?h:w,turn?w:h,false,this.get_format())
    const {step,bytes}=this.#pixels,dst=out.#pixels.bytes
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const src=(y*w+x)*step
      const index=mode===0?y*w+w-1-x:mode===1?(h-1-y)*w+x:mode===2?w*h-1-y*w-x:
        mode===3?x*h+h-1-y:(w-1-x)*h+y
      for(let c=0;c<step;c++)dst[index*step+c]=bytes[src+c]
    }
    if(this.#mipmaps)out.generate_mipmaps()
    this.#replace(out)
  }
  flip_x(){this.#permute(0)}
  flip_y(){this.#permute(1)}
  rotate_180(){this.#permute(2)}
  rotate_90(direction:number){
    if(direction!==0&&direction!==1)throw RangeError('Invalid rotation direction')
    this.#permute(3+direction)
  }
  get_used_rect(){
    const w=this.#width,h=this.#height
    if(![1,5,6,11,15].includes(this.get_format()))return region(0,0,w,h)
    let l=w,t=h,r=-1,b=-1
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(this.#pixels.get(y*w+x).a>0){
      if(x<l)l=x;if(y<t)t=y;if(x>r)r=x;if(y>b)b=y
    }
    return r<0?new Rect2i():region(l,t,r-l+1,b-t+1)
  }
  is_invisible(){
    if(this.is_empty())return true
    if(![1,5,6,11,15].includes(this.get_format()))return false
    for(let i=0;i<this.#width*this.#height;i++)if(this.#pixels.get(i).a!==0)return false
    return true
  }
  detect_alpha(){
    const {format,step,bytes}=this.#pixels
    if(format!==1&&format!==5)return 0
    let bit=false
    for(let i=step-1;i<this.#width*this.#height*step;i+=step){
      if(bytes[i]<2)bit=true
      else if(bytes[i]<254)return 2
    }
    return bit?1:0
  }
  detect_used_channels(source=0){
    if(this.is_empty())return 5
    if(source===2)return 3
    if(this.get_format()===0)return 0
    if([2,8,12].includes(this.get_format()))return 2
    let green=false,blue=false,alpha=false,color=false
    for(let i=0;i<this.#width*this.#height;i++){
      const c=this.#pixels.get(i)
      green||=c.g>.001;blue||=c.b>.001;alpha||=c.a<.999
      color||=c.r!==c.g||c.r!==c.b
      if(color&&alpha)return 5
    }
    return !color?(alpha?1:0):blue||source===1?4:green?3:2
  }
  premultiply_alpha(){
    const p=this.#pixels
    if(p.format!==5)return
    const b=p.bytes
    for(let i=0;i<this.#width*this.#height*4;i+=4)
      for(let j=i;j<i+3;j++)b[j]=(b[j]*b[i+3]+255)>>8
  }
  fix_alpha_edges(){
    const p=this.#pixels,w=this.#width,h=this.#height
    if(p.format!==5)return
    const src=p.bytes.slice(0,w*h*4)
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4
      if(src[i+3]>=20)continue
      let best=-1,dist=Infinity
      for(let v=Math.max(0,y-4);v<=Math.min(y+4,h-1);v++)
        for(let u=Math.max(0,x-4);u<=Math.min(x+4,w-1);u++){
          const d=(u-x)**2+(v-y)**2,j=(v*w+u)*4
          if(d<dist&&src[j+3]>=20){best=j;dist=d}
        }
      if(best>=0)for(let k=0;k<3;k++)p.bytes[i+k]=src[best+k]
    }
  }
  adjust_bcs(brightness:number,contrast:number,saturation:number){
    const p=this.#pixels
    const bc=(v:number)=>f(.5+f(f(contrast)*f(f(v*f(brightness))-.5)))
    for(let i=0;i<p.count;i++){
      const c=p.get(i),r=bc(c.r),g=bc(c.g),b=bc(c.b)
      const center=f(f(f(r+g)+b)/3),sat=(v:number)=>center+f(f(v-center)*f(saturation))
      p.set(i,new Color(sat(r),sat(g),sat(b),c.a))
    }
  }
  #transfer(transform:(x:number)=>number){
    const p=this.#pixels
    if(p.format===4||p.format===5){
      const lut=new Uint8Array(256)
      for(let i=0;i<256;i++)lut[i]=Math.min(255,Math.floor(transform(i/255)*255+1e-7))
      for(let i=0;i<p.bytes.length;i+=p.step)for(let k=0;k<3;k++)p.bytes[i+k]=lut[p.bytes[i+k]]
    }else if(p.format===14||p.format===15){
      for(let i=0;i<p.count;i++){
        const c=p.get(i)
        p.set(i,new Color(transform(c.r),transform(c.g),transform(c.b),c.a))
      }
    }else throw RangeError('Expected RGB8, RGBA8, RGBH or RGBAH')
  }
  srgb_to_linear(){this.#transfer(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)}
  linear_to_srgb(){this.#transfer(x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055)}
  clear_mipmaps(){
    if(!this.#mipmaps)return
    this.#pixels=this.#pixels.convert(this.get_format(),this.#width*this.#height)
    this.#mipmaps=false;this.#offsets=[0]
  }
  generate_mipmaps(renormalize=false,preserve=false,_threshold=.5):number{
    if(this.is_empty())return 31
    if(preserve)throw RangeError('Alpha coverage preservation is not supported')
    const {count,offsets}=layout(this.#width,this.#height,this.get_format(),true)
    const previous=this.#pixels,p=new Pixels(previous.format,count)
    p.bytes.set(previous.bytes.subarray(0,this.#width*this.#height*p.step))
    let w=this.#width,h=this.#height
    for(let l=1;l<offsets.length;l++){
      const xstep=w>1?1:0,ystep=h>1?w:0,nw=Math.max(w>>1,1),nh=Math.max(h>>1,1)
      for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
        const i=offsets[l-1]+y*2*w+x*2,j=offsets[l]+y*nw+x
        if(p.format<=5){
          const b=p.bytes,step=p.step
          for(let k=0;k<step;k++){
            const a=i*step+k,c=a+ystep*step
            b[j*step+k]=(b[a]+b[a+xstep*step]+b[c]+b[c+xstep*step]+2)>>2
          }
        }else{
          const a=p.get(i),b=p.get(i+xstep),c=p.get(i+ystep),d=p.get(i+ystep+xstep)
          const mean=(k:'r'|'g'|'b'|'a')=>f(f(f(a[k]+b[k])+c[k])+d[k])/4
          p.set(j,new Color(mean('r'),mean('g'),mean('b'),mean('a')))
        }
        if(renormalize&&[4,5,10,11,14,15].includes(p.format)){
          const value=p.get(j),r=2*value.r-1,g=2*value.g-1,b=2*value.b-1
          const length=Math.hypot(r,g,b)||1
          p.set(j,new Color((r/length+1)/2,(g/length+1)/2,(b/length+1)/2,value.a))
        }
      }
      w=nw;h=nh
    }
    this.#pixels=p;this.#offsets=offsets;this.#mipmaps=true
    return 0
  }
}
