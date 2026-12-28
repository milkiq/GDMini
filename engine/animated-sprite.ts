import {Node2D,itemRectChanged} from './canvas.js'
import type {Affine,DrawCommand} from './ports.js'
import {Rect2,Vector2} from './value.js'
import {spriteOrigin} from './sprite-region.js'
import {spritePlayback} from './sprite-playback.js'

export class AnimatedSprite2D extends spritePlayback(Node2D) {
  #centered=true
  get centered(){return this.#centered}
  set centered(v:boolean){
    if(v===this.#centered)return
    this.#centered=v
    itemRectChanged(this)
  }
  flip_h=false
  flip_v=false
  #offset=new Vector2()
  get offset(){return this.#offset}
  set offset(v:Vector2){
    if(this.#offset.equals(v))return
    this.#offset=v
    itemRectChanged(this)
  }
  override anchorRect(){
    const texture=this.$frameTexture()
    if(!texture)return new Rect2()
    const size=new Vector2(texture.width,texture.height)
    return new Rect2(spriteOrigin(this.offset,size,this.centered),size)
  }
  override drawCommands(transform:Affine,out:DrawCommand[]){
    const texture=this.$frameTexture()
    if(!texture)return
    const size=new Vector2(texture.width,texture.height)
    const offset=spriteOrigin(this.offset,size,this.centered,this.is_inside_tree()&&this.get_tree().viewport?.snap)
    out.push({kind:'image',transform,texture,offset,flipH:this.flip_h,flipV:this.flip_v})
  }
  get_offset(){return this.offset}
  set_offset(p:Vector2){this.offset=p}
  set_centered(b:boolean){this.centered=b}
  is_centered(){return this.centered}
  set_flip_h(b:boolean){this.flip_h=b}
  is_flipped_h(){return this.flip_h}
  set_flip_v(b:boolean){this.flip_v=b}
  is_flipped_v(){return this.flip_v}
}
