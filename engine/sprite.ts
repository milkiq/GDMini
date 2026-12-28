import {Node2D,itemRectChanged,repeatInTree} from './canvas.js'
import {Rect2,Vector2} from './value.js'
import {spriteSheet} from './sprite-sheet.js'
import {cropSprite,spriteOrigin} from './sprite-region.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
declare const GDMINI_PORTABLE_TEXTURE:boolean
const wholeOrigin=Symbol('wholeOrigin')
/** Build-only specialization for projects proven to use only whole images. */
export class WholeSprite2D extends Node2D {
  #texture:Texture|null=null
  #originCache?:{w:number;h:number;offset:Vector2;centered:boolean;snap:boolean;origin:Vector2}
  get texture(){return this.#texture}
  set texture(value:Texture|null){this.#texture=value}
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
  [wholeOrigin](w:number,h:number){
    const snap=!!(this.is_inside_tree()&&this.get_tree().viewport?.snap)
    const c=this.#originCache
    if(c&&c.w===w&&c.h===h&&c.offset===this.offset&&c.centered===this.centered&&c.snap===snap)return c.origin
    const origin=spriteOrigin(this.offset,new Vector2(w,h),this.centered,snap)
    this.#originCache={w,h,offset:this.offset,centered:this.centered,snap,origin}
    return origin
  }
  get_rect(){
    const tex=this.texture
    if(!tex)return new Rect2(new Vector2(),new Vector2(1,1))
    const size=new Vector2(tex.width,tex.height)
    return new Rect2(this[wholeOrigin](tex.width,tex.height),size)
  }
  anchorRect(){return this.get_rect()}
  drawCommands(transform:Affine,out:DrawCommand[]){
    const t=this.texture
    if(t&&t.width&&t.height)out.push({kind:'image',transform,texture:t,offset:this[wholeOrigin](t.width,t.height),
                   flipH:this.flip_h,flipV:this.flip_v})
  }
}

export class Sprite2D extends /* @__PURE__ */spriteSheet(WholeSprite2D,'Sprite2D',itemRectChanged) {
  #sheetCache?:{t:Texture;w:number;h:number;src:Texture['source'];cols:number;rows:number;frame:number;reg:boolean;rect:Rect2;clip:boolean;
    offset:Vector2;centered:boolean;snap:boolean;texture:Texture;drawOffset:Vector2}
  region_filter_clip_enabled=false
  override get_rect(){
    if(!this.texture)return super.get_rect()
    // Godot returns an integer frame extent for this query, even if the
    // divided frame used by drawing has fractional texels.
    const size=this.region_enabled?this.region_rect.size:{x:this.texture.width,y:this.texture.height}
    const extent=new Vector2(Math.trunc(Math.trunc(size.x)/this.hframes),Math.trunc(Math.trunc(size.y)/this.vframes))
    const origin=spriteOrigin(this.offset,extent,this.centered,this.is_inside_tree()&&this.get_tree().viewport?.snap)
    return new Rect2(origin,extent.x===0&&extent.y===0?new Vector2(1,1):extent)
  }
  override drawCommands(transform:Affine,out:DrawCommand[]){
    const t=this.texture
    if(!t||!t.width||!t.height)return
    if(!this.region_enabled&&this.hframes===1&&this.vframes===1){
      out.push({kind:'image',transform,texture:t,offset:this[wholeOrigin](Math.trunc(t.width),Math.trunc(t.height)),
                flipH:this.flip_h,flipV:this.flip_v})
      return
    }
    const snap=!!(this.is_inside_tree()&&this.get_tree().viewport?.snap)
    const clip=this.region_enabled&&this.region_filter_clip_enabled
    const c=this.#sheetCache
    if(c&&c.t===t&&!((typeof GDMINI_PORTABLE_TEXTURE==='undefined'||GDMINI_PORTABLE_TEXTURE)&&t.dynamicSource)&&
       c.texture.asset===t.asset&&c.w===t.width&&c.h===t.height&&c.src===t.source&&
       c.cols===this.hframes&&c.rows===this.vframes&&c.frame===this.frame&&
       c.reg===this.region_enabled&&(!this.region_enabled||c.rect===this.region_rect)&&c.clip===clip&&
       c.offset===this.offset&&c.centered===this.centered&&c.snap===snap){
      out.push({kind:'image',transform,texture:c.texture,offset:c.drawOffset,flipH:this.flip_h,flipV:this.flip_v})
      return
    }
    const box=this.region_enabled?this.region_rect:null
    const width=(box?.size.x??t.width)/this.hframes,height=(box?.size.y??t.height)/this.vframes
    const x=(box?.position.x??0)+(this.frame%this.hframes)*width
    const y=(box?.position.y??0)+Math.floor(this.frame/this.hframes)*height
    const texture=cropSprite(t,x,y,width,height,clip,repeatInTree(this))
    const drawOffset=spriteOrigin(this.offset,new Vector2(width,height),this.centered,snap)
    this.#sheetCache={t,w:t.width,h:t.height,src:t.source,cols:this.hframes,rows:this.vframes,frame:this.frame,reg:this.region_enabled,
      rect:this.region_rect,clip,offset:this.offset,centered:this.centered,snap,texture,drawOffset}
    out.push({kind:'image',transform,texture,offset:drawOffset,flipH:this.flip_h,flipV:this.flip_v})
  }
  is_pixel_opaque(point:Vector2){
    const t=this.texture
    if(!t||!t.width||!t.height)return false
    const box=this.region_enabled?this.region_rect:null
    const width=(box?.size.x??t.width)/this.hframes,height=(box?.size.y??t.height)/this.vframes
    if(width<=0||height<=0)return false
    const origin=this[wholeOrigin](width,height),u=point.x-origin.x,v=point.y-origin.y
    if(u<0||v<0||u>=width||v>=height)return false
    const x=(box?.position.x??0)+(this.frame%this.hframes)*width+(this.flip_h?width-u:u)
    const y=(box?.position.y??0)+Math.floor(this.frame/this.hframes)*height+(this.flip_v?height-v:v)
    // Sprite2D's CPU opacity query uses the CanvasItem cache, signed fmod
    // and then integer truncation. GPU sampling instead wraps texel centres.
    const repeat=repeatInTree(this,false)
    const pixel=(p:number,n:number)=>{
      if(repeat<2)return Math.min(n-1,Math.trunc(p))
      const mirror=repeat===3&&Math.trunc(p/n)%2===1
      return Math.trunc(mirror?n-p%n-1:p%n)
    }
    return t.opaqueAt?.(pixel(x,t.width),pixel(y,t.height))??true
  }
  set_region_filter_clip_enabled(b:boolean){this.region_filter_clip_enabled=b}
  is_region_filter_clip_enabled(){return this.region_filter_clip_enabled}
  get_offset(){return this.offset}
  set_offset(p:Vector2){this.offset=p}
  set_centered(b:boolean){this.centered=b}
  is_centered(){return this.centered}
  set_flip_h(b:boolean){this.flip_h=b}
  is_flipped_h(){return this.flip_h}
  set_flip_v(b:boolean){this.flip_v=b}
  is_flipped_v(){return this.flip_v}
}
