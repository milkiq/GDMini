import {Color} from './value.js'
import {fromHalf,toHalf} from './bytes.js'

const f=Math.fround
const strides=[1,2,1,2,3,4,2,2,4,8,12,16,2,4,6,8]
function quantize(value:number,scale=255){
  return Math.trunc(Math.max(0,Math.min(scale,f(f(value*scale)+.5))))
}
export function stride(format:number){
  if(!Number.isInteger(format)||!strides[format])throw RangeError('Unsupported uncompressed Image format '+format)
  return strides[format]
}
export function layout(width:number,height:number,format:number,mipmaps:boolean){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>16384||height>16384)
    throw RangeError('Image dimensions must be in 1..16384')
  const offsets=[0]
  let count=width*height
  if(mipmaps)while(width>1||height>1){
    offsets.push(count)
    width=Math.max(width>>1,1);height=Math.max(height>>1,1)
    count+=width*height
  }
  if(count*stride(format)>268435456)throw RangeError('Image exceeds 256 MiB')
  return {offsets,count}
}

// Pixel offsets include any mip levels and are measured in texels. Channels
// use little-endian storage, independent of the host's native byte order.
export class Pixels{
  readonly bytes:Uint8Array
  readonly step:number
  readonly #view:DataView
  readonly #half?:DataView
  constructor(readonly format:number,readonly count:number,source?:ArrayLike<number>){
    this.step=stride(format)
    const size=count*this.step
    if(size>268435456)throw RangeError('Image exceeds 256 MiB')
    if(source&&source.length!==size)throw RangeError('Image data does not match its dimensions and format')
    this.bytes=source?new Uint8Array(source):new Uint8Array(size)
    this.#view=new DataView(this.bytes.buffer)
    if(format>=12)this.#half=new DataView(new ArrayBuffer(4))
  }
  get(index:number){
    const i=index*this.step,b=this.bytes
    switch(this.format){
      case 0:case 1:{
        const value=b[i]/255
        return new Color(value,value,value,this.format?b[i+1]/255:1)
      }
      case 2:return new Color(b[i]/255)
      case 3:return new Color(b[i]/255,b[i+1]/255)
      case 4:return new Color(b[i]/255,b[i+1]/255,b[i+2]/255)
      case 5:return new Color(b[i]/255,b[i+1]/255,b[i+2]/255,b[i+3]/255)
      case 6:{
        const v=this.#view.getUint16(i,true)
        return new Color((v>>12)/15,((v>>8)&15)/15,((v>>4)&15)/15,(v&15)/15)
      }
      case 7:{
        const v=this.#view.getUint16(i,true)
        return new Color((v>>11)/31,((v>>5)&63)/63,(v&31)/31)
      }
      default:{
        const count=(this.format&3)+1
        const channel=(n:number)=>this.#half?fromHalf(this.#view.getUint16(i+2*n,true)):
          this.#view.getFloat32(i+4*n,true)
        return new Color(channel(0),count>=2?channel(1):0,count>=3?channel(2):0,count===4?channel(3):1)
      }
    }
  }
  set(index:number,c:Color){
    const i=index*this.step,b=this.bytes
    if(this.format<=1){
      // set_pixel uses HSV value. convert between byte formats instead
      // reduces to luminance, so these two operations deliberately differ.
      b[i]=quantize(Math.max(c.r,c.g,c.b))
      if(this.format===1)b[i+1]=quantize(c.a)
    }else if(this.format<=5){
      b[i]=quantize(c.r)
      if(this.step>1)b[i+1]=quantize(c.g)
      if(this.step>2)b[i+2]=quantize(c.b)
      if(this.step>3)b[i+3]=quantize(c.a)
    }else if(this.format===6){
      this.#view.setUint16(i,(quantize(c.r,15)<<12)|(quantize(c.g,15)<<8)|(quantize(c.b,15)<<4)|quantize(c.a,15),true)
    }else if(this.format===7){
      this.#view.setUint16(i,(quantize(c.r,31)<<11)|(quantize(c.g,63)<<5)|quantize(c.b,31),true)
    }else{
      for(let n=0;n<=(this.format&3);n++){
        const x=n===0?c.r:n===1?c.g:n===2?c.b:c.a
        if(this.#half)this.#view.setUint16(i+2*n,toHalf(x,this.#half),true)
        else this.#view.setFloat32(i+4*n,x,true)
      }
    }
  }
  convert(format:number,count=this.count){
    if(this.format===format)return new Pixels(format,count,this.bytes.subarray(0,count*this.step))
    const target=new Pixels(format,count)
    if(this.format>5||format>5){
      for(let i=0;i<count;i++)target.set(i,this.get(i))
    }else{
      const src=this.bytes,dst=target.bytes
      for(let i=0,j=0;j<dst.length;i+=this.step,j+=target.step){
        const r=src[i],g=this.format<2?r:this.format>=3?src[i+1]:0,b=this.format<2?r:this.format>=4?src[i+2]:0
        const a=this.format===1?src[i+1]:this.format===5?src[i+3]:255
        if(format<2){
          dst[j]=(13938*r+46869*g+4729*b+32768)>>16
          if(format)dst[j+1]=a
        }else{
          dst[j]=r
          if(format>=3)dst[j+1]=g
          if(format>=4)dst[j+2]=b
          if(format===5)dst[j+3]=a
        }
      }
    }
    return target
  }
}

function cubic(x:number){
  x=Math.abs(x)
  return x<=1?(1.5*x-2.5)*x*x+1:x<2?((-.5*x+2.5)*x-4)*x+2:0
}
function sinc(x:number){
  const p=f(x*Math.PI)
  return p===0?1:f(f(Math.sin(p))/p)
}
function weights(inSize:number,outSize:number,mode:number){
  const result:{at:number;weight:number}[][]=[]
  for(let i=0;i<outSize;i++){
    const samples:{at:number;weight:number}[]=[]
    const center=(i+.5)*inSize/outSize-.5
    if(mode===1){
      const fp=Math.floor(center*256),left=fp>>8,t=(fp&255)/256
      samples.push({at:Math.max(0,left),weight:1-t},{at:Math.min(left+1,inSize-1),weight:t})
    }else if(mode===2){
      const at=Math.trunc(center)
      for(let j=at-1;j<=at+2;j++)samples.push({at:Math.max(0,Math.min(inSize-1,j)),weight:cubic(center-j)})
    }else{
      const ratio=f(inSize/outSize),scale=Math.max(ratio,1),radius=Math.trunc(3*scale)
      const x=f((i+.5)*ratio),at=Math.trunc(x)
      let sum=0
      for(let j=Math.max(at-radius+1,0);j<=Math.min(at+radius,inSize-1);j++){
        const d=f(f(j+.5-x)/scale),w=Math.abs(d)>=3?0:f(sinc(d)*sinc(f(d/3)))
        sum=f(sum+w)
        samples.push({at:j,weight:w})
      }
      for(const sample of samples)sample.weight/=sum
    }
    result.push(samples)
  }
  return result
}
export function resample(src:Pixels,offset:number,w:number,h:number,width:number,height:number,mode:number){
  const dst=new Pixels(src.format,width*height),step=src.step
  if(mode===0){
    for(let y=0;y<height;y++){
      const row=offset+Math.floor((y+.5)*h/height)*w
      for(let x=0;x<width;x++){
        const from=(row+Math.floor((x+.5)*w/width))*step,to=(y*width+x)*step
        for(let k=0;k<step;k++)dst.bytes[to+k]=src.bytes[from+k]
      }
    }
    return dst
  }
  const bx=weights(w,width,mode),by=weights(h,height,mode)
  const bytes=src.format<=5,channels=bytes?step:4
  // Use one horizontally filtered row at a time. Very thin source images
  // can otherwise require a temporary buffer larger than either image.
  const line=new Float64Array(width*channels)
  const horizontal=new Float64Array(line.length)
  let cached=-1
  for(let y=0;y<height;y++){
    line.fill(0)
    for(const sy of by[y]){
      if(!sy.weight)continue
      if(sy.at!==cached){
        cached=sy.at
        horizontal.fill(0)
        for(let x=0;x<width;x++)for(const sx of bx[x]){
          const start=x*channels,from=offset+sy.at*w+sx.at
          if(bytes){
            for(let k=0;k<channels;k++)horizontal[start+k]+=src.bytes[from*step+k]*sx.weight
          }else{
            const c=src.get(from)
            horizontal[start]+=c.r*sx.weight;horizontal[start+1]+=c.g*sx.weight
            horizontal[start+2]+=c.b*sx.weight;horizontal[start+3]+=c.a*sx.weight
          }
        }
      }
      for(let j=0;j<line.length;j++)line[j]+=horizontal[j]*sy.weight
    }
    if(bytes){
      for(let j=0;j<line.length;j++){
        const v=mode===1?Math.floor(line[j]):Math.round(line[j])
        dst.bytes[y*line.length+j]=Math.max(0,Math.min(255,v))
      }
    }else for(let j=0;j<width;j++){
      const k=j*4
      dst.set(y*width+j,new Color(line[k],line[k+1],line[k+2],line[k+3]))
    }
  }
  return dst
}
