import {Texture2D} from './resources.js'
import {Vector2} from './value.js'
import type {Texture,RuntimePixels} from './ports.js'
import type {Image} from './image.js'

declare const GDMINI_IMAGE_TEXTURE:boolean
const placeholderId='@placeholder/2d'
let pixels:RuntimePixels|undefined
function placeholder(){
  if(pixels)return pixels
  // The GLES3 placeholder is a single shared 4x4 magenta/black checker.
  const data=new Uint8Array(64)
  for(let i=0;i<16;i++){
    const color=((i%4+(i>>2))&1)?0:255
    data[4*i]=data[4*i+2]=color
    data[4*i+3]=255
  }
  return pixels={id:placeholderId,width:4,height:4,data}
}

export class PlaceholderTexture2D extends Texture2D {
  private extent:Vector2
  readonly source=[0,0,4,4] as const
  constructor(path='',width=1,height=1){
    super(path,placeholderId)
    this.extent=new Vector2(Math.trunc(width),Math.trunc(height))
    Object.defineProperties(this,{
      width:{get:()=>this.extent.x},height:{get:()=>this.extent.y}
    })
  }
  get size(){return this.extent}
  set size(value:Vector2){
    this.extent=new Vector2(Math.trunc(value.x),Math.trunc(value.y))
    this.emit_changed?.()
  }
  set_size(value:Vector2){this.size=value}
  runtimePixels(){return placeholder()}
  override has_alpha(){return false}
  override get_image(){return null}
  override duplicate(){return new PlaceholderTexture2D('',this.width,this.height)}
}

// One unscaled clock per game. A resource remembers its first pre-draw tick,
// and then catches up on access, so unused textures need no global registry.
export class TextureClock {
  elapsed=0
  draws=0
  private fresh:AnimatedTexture[]=[]
  _attach(texture:AnimatedTexture){this.fresh.push(texture)}
  advance(seconds:number){
    this.elapsed+=seconds
    this.draws++
    for(const texture of this.fresh)texture._firstDraw()
    this.fresh.length=0
  }
}

type Frame=[Texture2D|null,number]
type Options={pause:boolean;one_shot:boolean;speed_scale:number}
const valid=(index:number)=>Number.isInteger(index)&&index>=0&&index<256
const f=Math.fround
export class AnimatedTexture extends Texture2D {
  static get MAX_FRAMES(){return 256}
  readonly dynamicSource=true
  private count=1
  private selected=0
  private paused=false
  private once=false
  private speed=1
  private time=0
  private last=0
  private draw=-1
  private proxy:Texture2D|null=null
  private readonly textures:(Texture2D|null)[]=[]
  private readonly durations:number[]=[]
  constructor(path='',private readonly clock?:TextureClock,frames:Frame[]=[],settings?:Options){
    super(path)
    this.frames=frames.length
    for(let i=0;i<this.count&&i<frames.length;i++){
      this.textures[i]=frames[i][0]
      this.durations[i]=f(frames[i][1])
    }
    if(settings){
      this.paused=settings.pause;this.once=settings.one_shot
      this.speed_scale=settings.speed_scale
    }
    Object.defineProperties(this,{
      asset:{get:()=>this.rendered()?.asset??placeholderId},
      width:{get:()=>this.frame()?.width??1},height:{get:()=>this.frame()?.height??1},
      repeat:{get:()=>this.rendered()?.repeat??0}
    })
    clock?._attach(this)
  }
  _firstDraw(){
    this.draw=this.clock!.draws-1
    this.last=this.clock!.elapsed
    this.sync()
  }
  private sync(){
    const clock=this.clock
    if(!clock||this.draw<0||clock.draws===this.draw)return
    const ticks=clock.draws-this.draw
    this.time=f(this.time+f(clock.elapsed-this.last))
    this.last=clock.elapsed
    this.draw=clock.draws
    // Godot accumulates time while paused. Limit transitions to one pass
    // through all slots per draw, including zero-duration frames.
    if(!this.paused){
      const speed=this.speed===0?0:f(Math.abs(1/this.speed))
      let remaining=this.count*ticks
      while(remaining-->0){
        const limit=f((this.durations[this.selected]??1)*speed)
        if(this.time<=limit)break
        this.selected+=this.speed>0?1:-1
        if(this.selected>=this.count)this.selected=this.once?this.count-1:0
        else if(this.selected<0)this.selected=this.once?0:this.count-1
        this.time=f(this.time-limit)
      }
    }
    this.proxy=this.textures[this.selected]??this.proxy
  }
  private frame():Texture2D|null{
    this.sync()
    return this.textures[this.selected]??null
  }
  // A blank frame reports a logical 1x1 image, while the rendering proxy
  // retains the last valid RID until another nonempty frame is selected.
  private rendered():Texture|undefined{
    const texture=this.frame()
    if(texture)this.proxy=texture
    return this.proxy??undefined
  }
  get source():Texture['source']{
    const image=this.rendered()
    return image?image.source:[0,0,4,4]
  }
  get filterClip():boolean|undefined{return this.rendered()?.filterClip}
  get canvasMaps():Texture['canvasMaps']{return this.rendered()?.canvasMaps}
  get texture_repeat():number|undefined{return this.rendered()?.texture_repeat}
  get regionSize():Texture['regionSize']{return this.rendered()?.regionSize}
  runtimePixels():RuntimePixels|undefined{
    const image=this.rendered()
    return image?image.runtimePixels?.():placeholder()
  }
  override get_image():Image|null{
    return typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE?this.frame()?.get_image()??null:null
  }
  override has_alpha(){
    return (typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&!!this.frame()?.has_alpha()
  }
  override opaqueAt(x:number,y:number):boolean{return this.frame()?.opaqueAt?.(x,y)??true}
  get frames(){return this.count}
  set frames(value:number){if(Number.isInteger(value)&&value>=1&&value<=256){this.sync();this.count=value}}
  get current_frame(){this.sync();return this.selected}
  set current_frame(value:number){
    if(valid(value)&&value<this.count){this.sync();this.selected=value;this.time=0}
  }
  get pause(){return this.paused}
  set pause(value:boolean){this.sync();this.paused=value}
  get one_shot(){return this.once}
  set one_shot(value:boolean){this.sync();this.once=value}
  get speed_scale(){return this.speed}
  set speed_scale(value:number){
    value=f(value)
    if(value>=-1000&&value<1000){this.sync();this.speed=value}
  }
  set_frames(value:number){this.frames=value}
  get_frames(){return this.frames}
  set_current_frame(value:number){this.current_frame=value}
  get_current_frame(){return this.current_frame}
  set_pause(value:boolean){this.pause=value}
  get_pause(){return this.pause}
  set_one_shot(value:boolean){this.one_shot=value}
  get_one_shot(){return this.one_shot}
  set_speed_scale(value:number){this.speed_scale=value}
  get_speed_scale(){return this.speed_scale}
  set_frame_duration(index:number,seconds:number){
    if(valid(index)&&Number.isFinite(seconds)){this.sync();this.durations[index]=f(seconds)}
  }
  get_frame_duration(index:number){return valid(index)?this.durations[index]??1:0}
  private contains(texture:Texture2D,visited=new Set<Texture2D>()):boolean{
    if(texture===this)return true
    if(visited.has(texture))return false
    visited.add(texture)
    if(texture instanceof AnimatedTexture)
      return !!texture.proxy&&this.contains(texture.proxy,visited)||
        texture.textures.some(child=>!!child&&this.contains(child,visited))
    const atlas=(texture as Texture2D&{atlas?:Texture2D}).atlas
    return !!atlas&&this.contains(atlas,visited)
  }
  set_frame_texture(index:number,texture:Texture2D|null){
    if(!valid(index)||texture&&this.contains(texture))return
    this.sync()
    this.textures[index]=texture
  }
  get_frame_texture(index:number){return valid(index)?this.textures[index]??null:null}
  override duplicate(){
    const frames=Array.from({length:this.count},(_,i):Frame=>[this.get_frame_texture(i),this.get_frame_duration(i)])
    return new AnimatedTexture('',this.clock,frames,this)
  }
}
