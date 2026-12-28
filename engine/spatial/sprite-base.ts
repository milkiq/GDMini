import {Color,Rect2,Vector2,Vector3} from '../value.js'
import {accessors} from './accessors.js'
import {CanvasNode} from './canvas.js'
import {AABB} from './math.js'
import {Geometry3D} from './nodes.js'
import {Material,quad,type Surface,type Texture} from './resources.js'
import {frameRegion,textureRegion} from './texture-region.js'

const flags=['transparent','shaded','double_sided','no_depth_test','fixed_size']
const alphaModes=[1,2,4,3]
const empty=()=>new Rect2(new Vector2(),new Vector2(1,1))
const flipped='flip_h:is_flipped_h flip_v:is_flipped_v'

export class CanvasSprite extends CanvasNode {
  flip_h=false
  flip_v=false
  region_filter_clip_enabled=false
  $spriteTexture():Texture|null{return this.texture}
  override get_rect(){
    const image=this.$spriteTexture()
    if(!image)return empty()
    const frame=frameRegion(this,image)
    const size=new Vector2(Math.trunc(frame.size.x),Math.trunc(frame.size.y))
    return new Rect2(this.centered?this.offset.minus(size.times(.5)):this.offset,
      size.x||size.y?size:new Vector2(1,1))
  }
}
accessors(CanvasSprite,flipped+' offset centered:is_centered region_filter_clip_enabled:is_region_filter_clip_enabled')

type Plane={x:number,y:number,w:number,h:number,axis:number,surface:Surface}
function plane(x:number,y:number,w:number,h:number,axis:number):Plane{
  // Keep the actual vertices in local space. Billboard and fixed-size shaders
  // must transform the offset together with the quad around the node origin.
  const surface=quad(w,h,false,new Vector3(x+w/2,y+h/2,0))
  surface[2]=[]
  for(let i=0;i<12;i+=3){
    const p=surface[0],n=surface[1]!
    if(axis===0){p[i+2]=-p[i];p[i]=0;n[i]=1;n[i+2]=0}
    if(axis===1){p[i+2]=-p[i+1];p[i+1]=0;n[i+1]=1;n[i+2]=0}
    surface[2].push(axis===0?0:1,0,axis===0?-1:0,1)
  }
  return {x,y,w,h,axis,surface}
}

export class SpriteBase3D extends Geometry3D {
  flip_h=false
  flip_v=false
  transparent=true
  double_sided=true
  fixed_size=false
  alpha_cut=0
  alpha_scissor_threshold=.5
  alpha_hash_scale=1
  alpha_antialiasing_mode=0
  alpha_antialiasing_edge=0
  texture_filter=3
  #plane?:Plane
  #material?:Material
  get_draw_flag(i:number){return !!flags[i]&&this[flags[i]]}
  set_draw_flag(i:number,enabled:boolean){if(flags[i])this[flags[i]]=enabled}
  $spriteTexture():Texture|null{return this.texture}
  get_item_rect(){
    const image=this.$spriteTexture()
    if(!image)return empty()
    // Godot reports the full region here, even with a subdivided sheet.
    const size:Vector2=this.region_enabled?this.region_rect.size:frameRegion(this,image).size
    return new Rect2(this.centered?this.offset.minus(size.times(.5)):this.offset,
      size.x||size.y?size:new Vector2(1,1))
  }
  #region(){
    const image=this.$spriteTexture()
    if(!image)return
    const src=frameRegion(this,image),size=src.size
    const pos=this.centered?this.offset.minus(size.times(.5)):this.offset
    return textureRegion(image,new Rect2(pos,size),src,this.flip_h,this.flip_v,true)
  }
  #geometry(region:NonNullable<ReturnType<typeof textureRegion>>){
    const k=this.pixel_size,x=k*region.x,y=k*region.y,w=k*region.w,h=k*region.h
    const prev=this.#plane
    if(prev&&prev.x===x&&prev.y===y&&prev.w===w&&prev.h===h&&prev.axis===this.axis)return prev
    return this.#plane=plane(x,y,w,h,this.axis)
  }
  override get_aabb(){
    const region=this.#region()
    if(!region)return new AABB()
    const {x,y,w,h,axis}=this.#geometry(region)
    const u=Math.max(Math.abs(x),Math.abs(x+w)),v=Math.max(Math.abs(y),Math.abs(y+h))
    const radius=Math.max(u,v)
    if(this.billboard===1)return new AABB(new Vector3(-radius,-radius,-radius),new Vector3(radius*2,radius*2,radius*2))
    if(this.billboard===2){
      const r=axis===1?radius:u
      return new AABB(new Vector3(-r,axis===1?0:y,-r),new Vector3(r*2,axis===1?0:h,r*2))
    }
    if(axis===0)return new AABB(new Vector3(0,y,-x-w),new Vector3(0,h,w))
    if(axis===1)return new AABB(new Vector3(x,0,-y-h),new Vector3(w,0,h))
    return new AABB(new Vector3(x,y,0),new Vector3(w,h,0))
  }
  #color(){
    let {r,g,b,a}=this.modulate
    for(let p=this.get_parent();p instanceof SpriteBase3D;p=p.get_parent()){
      r*=p.modulate.r;g*=p.modulate.g;b*=p.modulate.b;a*=p.modulate.a
    }
    const byte=(c:number)=>Math.trunc(Math.min(1,Math.max(0,c))*255)/255
    return new Color(byte(r),byte(g),byte(b),byte(a))
  }
  $spriteDraw(){
    const region=this.#region()
    if(!region)return
    const m=this.#material??=new Material(this.$world,'StandardMaterial3D')
    m.albedo_texture=region.image
    m.vertex_color_use_as_albedo=true
    m.vertex_color_is_srgb=true
    m.shading_mode=this.shaded?1:0
    m.cull_mode=this.double_sided?2:0
    m.no_depth_test=this.no_depth_test
    m.transparency=this.transparent?alphaModes[this.alpha_cut]:0
    m.alpha_scissor_threshold=this.alpha_scissor_threshold
    m.alpha_hash_scale=this.alpha_hash_scale
    m.render_priority=this.alpha_cut?0:this.render_priority
    m.billboard_mode=this.billboard
    m.billboard_keep_scale=!!this.billboard
    m.fixed_size=this.fixed_size
    m.texture_repeat=region.repeat
    m.texture_filter=this.texture_filter
    return {surface:this.#geometry(region).surface,material:m,texture:region.image,rect:region.rect,tint:this.#color()}
  }
}
accessors(SpriteBase3D,flipped+` billboard:get_billboard_mode:set_billboard_mode
  alpha_cut:get_alpha_cut_mode:set_alpha_cut_mode alpha_scissor_threshold alpha_hash_scale texture_filter
  alpha_antialiasing_mode:get_alpha_antialiasing:set_alpha_antialiasing alpha_antialiasing_edge`)
