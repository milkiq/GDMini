import {Node2D} from './canvas.js'
import {Rect2,Vector2,Vector2i} from './value.js'
import {Signal} from './object.js'
import {cropSprite,spriteOrigin} from './sprite-region.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
const wholeOrigin=Symbol('wholeOrigin')
/** Build-only specialization for projects proven to use only whole images. */
export class WholeSprite2D extends Node2D {
  #texture:Texture|null=null
  #originCache?:{w:number;h:number;offset:Vector2;centered:boolean;snap:boolean;origin:Vector2}
  get texture(){return this.#texture}
  set texture(value:Texture|null){this.#texture=value}
  centered=true
  flip_h=false
  flip_v=false
  offset=new Vector2();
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

export class Sprite2D extends WholeSprite2D {
  readonly frame_changed=new Signal(this)
  readonly texture_changed=new Signal(this)
  #columns=1
  #rows=1
  #frame=0
  #sheetCache?:{t:Texture;w:number;h:number;src:Texture['source'];cols:number;rows:number;frame:number;reg:boolean;rect:Rect2;clip:boolean;
    offset:Vector2;centered:boolean;snap:boolean;texture:Texture;drawOffset:Vector2}
  region_enabled=false
  region_rect=new Rect2()
  region_filter_clip_enabled=false
  override get texture(){return super.texture}
  override set texture(value:Texture|null){
    if(value===super.texture)return
    super.texture=value
    this.texture_changed.emit()
  }
  get hframes(){return this.#columns}
  set hframes(columns:number){
    if(!Number.isInteger(columns)||columns<1||columns*this.#rows>2147483647)throw RangeError('Sprite2D.hframes')
    if(this.#rows>1){
      const x=this.#frame%this.#columns
      this.#frame=x>=columns?0:Math.floor(this.#frame/this.#columns)*columns+x
    }
    this.#columns=columns
    if(this.#frame>=columns*this.#rows)this.#frame=0
  }
  get vframes(){return this.#rows}
  set vframes(rows:number){
    if(!Number.isInteger(rows)||rows<1||rows*this.#columns>2147483647)throw RangeError('Sprite2D.vframes')
    this.#rows=rows
    if(this.#frame>=this.#columns*rows)this.#frame=0
  }
  get frame(){return this.#frame}
  set frame(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.#rows*this.#columns)throw RangeError('Sprite2D.frame')
    if(this.#frame===i)return
    this.#frame=i
    this.frame_changed.emit()
  }
  get frame_coords(){return new Vector2i(this.#frame%this.#columns,Math.floor(this.#frame/this.#columns))}
  set frame_coords(p:{x:number;y:number}){
    if(!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<0||p.x>=this.#columns||p.y<0||p.y>=this.#rows)
      throw RangeError('Sprite2D.frame_coords')
    this.frame=p.y*this.#columns+p.x
  }
  override get_rect(){
    if(!this.texture)return super.get_rect()
    // Godot returns an integer frame extent for this query, even if the
    // divided frame used by drawing has fractional texels.
    const size=this.region_enabled?this.region_rect.size:{x:this.texture.width,y:this.texture.height}
    const extent=new Vector2(Math.trunc(Math.trunc(size.x)/this.#columns),Math.trunc(Math.trunc(size.y)/this.#rows))
    const origin=spriteOrigin(this.offset,extent,this.centered,this.is_inside_tree()&&this.get_tree().viewport?.snap)
    return new Rect2(origin,extent.x===0&&extent.y===0?new Vector2(1,1):extent)
  }
  override drawCommands(transform:Affine,out:DrawCommand[]){
    const t=this.texture
    if(!t||!t.width||!t.height)return
    if(!this.region_enabled&&this.#columns===1&&this.#rows===1){
      out.push({kind:'image',transform,texture:t,offset:this[wholeOrigin](Math.trunc(t.width),Math.trunc(t.height)),
                flipH:this.flip_h,flipV:this.flip_v})
      return
    }
    const snap=!!(this.is_inside_tree()&&this.get_tree().viewport?.snap)
    const clip=this.region_enabled&&this.region_filter_clip_enabled
    const c=this.#sheetCache
    if(c&&c.t===t&&c.texture.asset===t.asset&&c.w===t.width&&c.h===t.height&&c.src===t.source&&
       c.cols===this.#columns&&c.rows===this.#rows&&c.frame===this.#frame&&
       c.reg===this.region_enabled&&(!this.region_enabled||c.rect===this.region_rect)&&c.clip===clip&&
       c.offset===this.offset&&c.centered===this.centered&&c.snap===snap){
      out.push({kind:'image',transform,texture:c.texture,offset:c.drawOffset,flipH:this.flip_h,flipV:this.flip_v})
      return
    }
    const box=this.region_enabled?this.region_rect:null
    const width=(box?.size.x??t.width)/this.#columns,height=(box?.size.y??t.height)/this.#rows
    const x=(box?.position.x??0)+(this.#frame%this.#columns)*width
    const y=(box?.position.y??0)+Math.floor(this.#frame/this.#columns)*height
    const texture=cropSprite(t,x,y,width,height,clip)
    const drawOffset=spriteOrigin(this.offset,new Vector2(width,height),this.centered,snap)
    this.#sheetCache={t,w:t.width,h:t.height,src:t.source,cols:this.#columns,rows:this.#rows,frame:this.#frame,reg:this.region_enabled,
      rect:this.region_rect,clip,offset:this.offset,centered:this.centered,snap,texture,drawOffset}
    out.push({kind:'image',transform,texture,offset:drawOffset,flipH:this.flip_h,flipV:this.flip_v})
  }
  set_texture(t:Texture|null){this.texture=t}
  is_pixel_opaque(point:Vector2){
    const t=this.texture
    if(!t||!t.width||!t.height)return false
    const box=this.region_enabled?this.region_rect:null
    const width=(box?.size.x??t.width)/this.#columns,height=(box?.size.y??t.height)/this.#rows
    if(width<=0||height<=0)return false
    const origin=this[wholeOrigin](width,height),u=point.x-origin.x,v=point.y-origin.y
    if(u<0||v<0||u>=width||v>=height)return false
    const x=(box?.position.x??0)+(this.#frame%this.#columns)*width+(this.flip_h?width-u:u)
    const y=(box?.position.y??0)+Math.floor(this.#frame/this.#columns)*height+(this.flip_v?height-v:v)
    return t.opaqueAt?.(Math.min(t.width-1,Math.floor(x)),Math.min(t.height-1,Math.floor(y)))??true
  }
  get_texture(){return this.texture}
  set_frame(i:number){this.frame=i}
  get_frame(){return this.frame}
  get_frame_coords(){return this.frame_coords}
  set_frame_coords(p:{x:number;y:number}){this.frame_coords=p}
  get_hframes(){return this.hframes}
  set_hframes(n:number){this.hframes=n}
  get_vframes(){return this.vframes}
  set_vframes(n:number){this.vframes=n}
  set_region_enabled(b:boolean){this.region_enabled=b}
  is_region_enabled(){return this.region_enabled}
  set_region_rect(rect:Rect2){this.region_rect=rect}
  get_region_rect(){return this.region_rect}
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
