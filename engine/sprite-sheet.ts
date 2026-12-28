import type {Node} from './tree.js'
import type {Texture} from './ports.js'
import {Rect2,Vector2i} from './value.js'
import {Signal} from './object.js'

interface Textured<I> {
  get texture():I|null
  set texture(value:I|null)
}

export interface SpriteSheet<I> extends Textured<I> {
  readonly frame_changed:Signal
  readonly texture_changed:Signal
  hframes:number
  vframes:number
  frame:number
  get frame_coords():Vector2i
  set frame_coords(p:{x:number;y:number})
  region_enabled:boolean
  region_rect:Rect2
  set_texture(t:I|null):void
  get_texture():I|null
  set_frame(i:number):void
  get_frame():number
  get_frame_coords():Vector2i
  set_frame_coords(p:{x:number;y:number}):void
  get_hframes():number
  set_hframes(n:number):void
  get_vframes():number
  set_vframes(n:number):void
  set_region_enabled(b:boolean):void
  is_region_enabled():boolean
  set_region_rect(rect:Rect2):void
  get_region_rect():Rect2
}

// Both sprite classes preserve the cell coordinates on a column count change.
// Resizing the grid directly adjusts the index without emitting frame_changed.
export function spriteSheet<T extends new(...args:any[])=>Node & Textured<I>,I=Texture>(
    Base:T,kind='Sprite2D',rectChanged?:(node:InstanceType<T>)=>void):T & (new(...args:any[])=>SpriteSheet<I>){
  return class Sheet extends Base {
    readonly frame_changed=new Signal(this)
    readonly texture_changed=new Signal(this)
    #columns=1
    #rows=1
    #frame=0
    region_enabled=false
    #regionRect=new Rect2()
    get region_rect(){return this.#regionRect}
    set region_rect(value:Rect2){
      if(this.#regionRect.equals(value))return
      this.#regionRect=value
      if(this.region_enabled)rectChanged?.(this as InstanceType<T>)
    }
    override get texture(){return super.texture}
    override set texture(value:I|null){
      if(value===super.texture)return
      super.texture=value
      this.texture_changed.emit()
      rectChanged?.(this as InstanceType<T>)
    }
    set_texture(t:I|null){this.texture=t}
    get_texture(){return this.texture}
    get hframes(){return this.#columns}
    set hframes(columns:number){
      if(!Number.isInteger(columns)||columns<1||columns*this.#rows>2147483647)throw RangeError(kind+'.hframes')
      if(this.#columns===columns)return
      if(this.#rows>1){
        const x=this.#frame%this.#columns
        this.#frame=x>=columns?0:Math.floor(this.#frame/this.#columns)*columns+x
      }
      this.#columns=columns
      if(this.#frame>=columns*this.#rows)this.#frame=0
      rectChanged?.(this as InstanceType<T>)
    }
    get vframes(){return this.#rows}
    set vframes(rows:number){
      if(!Number.isInteger(rows)||rows<1||rows*this.#columns>2147483647)throw RangeError(kind+'.vframes')
      if(this.#rows===rows)return
      this.#rows=rows
      if(this.#frame>=this.#columns*rows)this.#frame=0
      rectChanged?.(this as InstanceType<T>)
    }
    get frame(){return this.#frame}
    set frame(i:number){
      if(!Number.isInteger(i)||i<0||i>=this.#rows*this.#columns)throw RangeError(kind+'.frame')
      if(this.#frame===i)return
      this.#frame=i
      rectChanged?.(this as InstanceType<T>)
      this.frame_changed.emit()
    }
    get frame_coords():Vector2i{return new Vector2i(this.#frame%this.#columns,Math.floor(this.#frame/this.#columns))}
    set frame_coords(p:{x:number;y:number}){
      if(!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<0||p.x>=this.#columns||p.y<0||p.y>=this.#rows)
        throw RangeError(kind+'.frame_coords')
      this.frame=p.y*this.#columns+p.x
    }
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
  }
}
