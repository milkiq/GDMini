import {Image,rgbaPixels} from './image.js'
import {Texture2D} from './resources.js'
import type {RuntimePixels,Texture} from './ports.js'
import type {Vector2i} from './value.js'

let nextImage=0

/** An upload copies the image. Each revision keeps the same renderer key
 * and a fresh pixel record. Merely editing the CPU image never uploads it. */
export class ImageTexture extends Texture2D {
  declare width:number
  declare height:number
  source?:Texture['source']
  #image?:Image
  #pixels?:RuntimePixels
  constructor(){super('','@image/'+(++nextImage),0,0,0,0)}
  static create_from_image(image:Image){
    const result=new ImageTexture()
    result.set_image(image)
    return result
  }
  set_image(image:Image){
    if(!image||image.is_empty())throw RangeError('Cannot upload an empty image')
    this.#image=image.duplicate()
    this.width=image.get_width();this.height=image.get_height()
    this.imageFormat=image.get_format();this.source=undefined;this.#pixels=undefined
    this.emit_changed()
  }
  update(image:Image){
    if(!this.#image)throw Error('ImageTexture needs an initial image')
    if(image.get_width()!==this.width||image.get_height()!==this.height||
        image.get_format()!==this.get_format()||image.has_mipmaps()!==this.has_mipmaps())
      throw RangeError('ImageTexture.update needs matching dimensions, format and mipmaps')
    this.set_image(image)
  }
  set_size_override(size:Vector2i){
    if(size.x<0||size.y<0)throw RangeError('ImageTexture size must be nonnegative')
    if(size.x)this.width=size.x
    if(size.y)this.height=size.y
    if(this.#image)this.source=[0,0,this.#image.get_width(),this.#image.get_height()]
  }
  override get_image(){return this.#image?.duplicate()??null}
  override get_mipmap_count(){return this.#image?.get_mipmap_count()??0}
  override has_mipmaps(){return this.#image?.has_mipmaps()??false}
  override opaqueAt(x:number,y:number){
    const img=this.#image
    if(!img)return false
    const u=Math.min(img.get_width()-1,Math.max(0,Math.floor(x*img.get_width()/this.width)))
    const v=Math.min(img.get_height()-1,Math.max(0,Math.floor(y*img.get_height()/this.height)))
    return img.get_pixel(u,v).a>.1
  }
  runtimePixels(){
    const img=this.#image
    if(!img)return undefined
    return this.#pixels??={id:this.asset,width:img.get_width(),height:img.get_height(),data:img[rgbaPixels](),transient:true}
  }
}
