import {Resource} from './resource.js'
import {Vector2i,type Rect2i} from './value.js'
import type {Image} from './image.js'

// BitMap uses tightly packed rows, with the low bit first across row
// boundaries. Keep these bytes independent from the source Image.
export class BitMap extends Resource {
  #size=new Vector2i()
  #data=new Uint8Array()
  constructor(path='',width=0,height=0,hex=''){
    super(path)
    if(width&&height){
      this.create(new Vector2i(width,height))
      for(let i=0;i<this.#data.length;i++)this.#data[i]=Number.parseInt(hex.slice(i*2,i*2+2),16)
      const remainder=width*height%8
      if(remainder)this.#data[this.#data.length-1]&=(1<<remainder)-1
    }
  }
  create(size:Vector2i){
    if(size.x<=0||size.y<=0||!Number.isSafeInteger(size.x*size.y)||size.x*size.y>0x7fffffff)
      throw RangeError('Invalid BitMap size')
    this.#size=size
    this.#data=new Uint8Array(Math.ceil(size.x*size.y/8))
  }
  create_from_image_alpha(image:Image,threshold=.1){
    const size=image.get_size()
    this.create(size)
    for(let y=0;y<size.y;y++)for(let x=0;x<size.x;x++)
      if(image.get_pixel(x,y).a>threshold)this.set_bit(x,y,true)
  }
  get_size(){return this.#size}
  get_bitv(p:Vector2i){return this.get_bit(p.x,p.y)}
  set_bitv(p:Vector2i,v:boolean){this.set_bit(p.x,p.y,v)}
  get_bit(x:number,y:number){
    const size=this.#size,i=y*size.x+x
    return x>=0&&x<size.x&&y>=0&&y<size.y&&!!(this.#data[i>>>3]&(1<<(i&7)))
  }
  set_bit(x:number,y:number,v:boolean){
    const size=this.#size
    if(x<0||y<0||x>=size.x||y>=size.y)return
    const i=y*size.x+x
    if(v)this.#data[i>>>3]|=1<<(i&7)
    else this.#data[i>>>3]&=~(1<<(i&7))
  }
  set_bit_rect(rect:Rect2i,v:boolean){
    const right=Math.min(rect.position.x+rect.size.x,this.#size.x)
    const bottom=Math.min(rect.position.y+rect.size.y,this.#size.y)
    for(let y=Math.max(0,rect.position.y);y<bottom;y++)
      for(let x=Math.max(0,rect.position.x);x<right;x++)this.set_bit(x,y,v)
  }
  get_true_bit_count(){
    let count=0
    for(let b of this.#data)while(b){b&=b-1;count++}
    return count
  }
}
