import {Color} from '../value.js'
import type {GL} from './graphics-port.js'
import {BitmapImage,Texture} from './resources.js'

// The paired PNG loader returns straight RGBA8 bytes. These are the bits of
// Godot's RGBE9995 pixels, not a color + opacity texture.
function words(bytes:Uint8Array){
  if(!bytes?.byteLength||bytes.byteLength%4)throw Error('Invalid RGB9_E5 image')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(bytes.byteOffset%4===0&&new Uint8Array(new Uint32Array([1]).buffer)[0]===1)
    return new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
  const out=new Uint32Array(bytes.byteLength/4)
  for(let i=0;i<out.length;i++)out[i]=view.getUint32(i*4,true)
  return out
}

export function uploadHDR(gl:GL,texture:Texture,bytes:Uint8Array){
  const data=words(bytes)
  let width=texture.width,height=texture.height,offset=0
  for(let level=0;;level++){
    const next=offset+width*height
    if(next>data.length||!width||!height)throw Error('Incomplete RGB9_E5 mip chain')
    gl.texImage2D(gl.TEXTURE_2D,level,gl.RGB9_E5,width,height,0,gl.RGB,gl.UNSIGNED_INT_5_9_9_9_REV,
      data.subarray(offset,next))
    if(width===1&&height===1)break
    width=Math.max(1,width>>1);height=Math.max(1,height>>1)
    offset=next
  }
}

function unpack(word:number){
  const k=2**((word>>>27)-24)
  return new Color((word&511)*k,((word>>>9)&511)*k,((word>>>18)&511)*k)
}

class HDRImage extends BitmapImage {
  private $words?:Uint32Array
  initHDR(width:number,height:number,bytes:Uint8Array){
    this.$width=width;this.$height=height
    this.$words=words(bytes).slice(0,width*height)
    return this
  }
  get_format(){return this.$words?16:super.get_format()}
  get_pixel(x:number,y:number){
    if(!this.$words)return super.get_pixel(x,y)
    return unpack(this.$words[Math.trunc(x)+Math.trunc(y)*this.$width])
  }
  set_pixel(x:number,y:number,c:Color){
    if(!this.$words)return super.set_pixel(x,y,c)
    const top=Math.min(65408,Math.max(0,c.r,c.g,c.b))
    const exp=Math.min(31,Math.max(0,Math.floor(Math.log2(top))+16))
    const e=exp<31&&Math.round(top*2**(24-exp))>511?exp+1:exp
    const component=(v:number)=>Math.min(511,Math.max(0,Math.round(v*2**(24-e))))
    this.$words[Math.trunc(x)+Math.trunc(y)*this.$width]=
      (e<<27)|(component(c.b)<<18)|(component(c.g)<<9)|component(c.r)
  }
  convert(format:number){
    if(!this.$words)return super.convert(format)
    if(format===16)return
    if(format!==5)throw Error('Expected RGBE9995 or RGBA8')
    const rgba8=new Uint8Array(this.$words.length*4)
    for(let i=0;i<this.$words.length;i++){
      const c=unpack(this.$words[i]),k=4*i
      rgba8[k]=Math.min(255,Math.round(255*c.r))
      rgba8[k+1]=Math.min(255,Math.round(255*c.g))
      rgba8[k+2]=Math.min(255,Math.round(255*c.b))
      rgba8[k+3]=255
    }
    this.$words=undefined
    this.init(this.$width,this.$height,{rgba8})
    if(!this.$canvas){
      for(let i=0;i<rgba8.length/4;i++){
        const k=4*i
        super.set_pixel(i%this.$width,Math.floor(i/this.$width),new Color(rgba8[k]/255,rgba8[k+1]/255,rgba8[k+2]/255))
      }
    }
  }
  pixels(){
    if(this.$words)this.convert(5)
    return super.pixels()
  }
}

export class HDRTexture extends Texture {
  get_image(){
    const bytes=this.source()?.rgba8
    if(!bytes)throw Error('RGB9_E5 image requires a mounted host texture')
    return new HDRImage(this.$world,'Image').initHDR(this.width,this.height,bytes)
  }
  duplicate(){
    return Object.assign(new HDRTexture(this.$world,this.$kind),{
      width:this.width,height:this.height,file:this.file,alpha_file:this.alpha_file})
  }
}
