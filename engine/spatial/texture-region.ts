import {Rect2,Vector2} from '../value.js'
import type {Texture} from './resources.js'
import type {CanvasNode} from './canvas.js'
import type {Geometry3D} from './nodes.js'
declare const GDMINI_SPATIAL_ATLAS:boolean

export function frameRegion(n:CanvasNode|Geometry3D,texture:Texture){
  const region:Rect2|undefined=n.region_enabled?n.region_rect:undefined
  const cols=n.hframes??1,rows=n.vframes??1,index=cols>1||rows>1?n.frame:0
  const w=(region?.size.x??texture.get_width())/cols,h=(region?.size.y??texture.get_height())/rows
  return new Rect2(new Vector2((region?.position.x??0)+(index%cols)*w,
    (region?.position.y??0)+Math.floor(index/cols)*h),new Vector2(w,h))
}

// Resolve from logical texture coordinates to the backing image. Margins trim
// the destination, too. Canvas flips the destination before clipping, while
// SpriteBase3D flips the sampled UVs after clipping and uses a Y-up plane.
export function textureRegion(image:Texture,dst:Rect2,src?:Rect2,flipH=false,flipV=false,spatial=false,clip=false){
  let x=dst.position.x,y=dst.position.y,w=dst.size.x,h=dst.size.y
  let u=src?.position.x??0,v=src?.position.y??0
  let sw=src?.size.x??image.get_width(),sh=src?.size.y??image.get_height()
  if(!w||!h||!sw||!sh)return
  if(typeof GDMINI_SPATIAL_ATLAS==='undefined'||GDMINI_SPATIAL_ATLAS){
    while(image.$kind==='AtlasTexture'){
      const {atlas,region,margin}=image
      if(!atlas)return
      clip=image.filter_clip
      const left=region.position.x,top=region.position.y
      u+=left-margin.position.x
      v+=top-margin.position.y
      const l=Math.max(left,u),t=Math.max(top,v)
      const r=Math.min(left+(Math.floor(region.size.x)||atlas.get_width()),u+sw)
      const b=Math.min(top+(Math.floor(region.size.y)||atlas.get_height()),v+sh)
      if(l>=r||t>=b)return
      x+=(!spatial&&flipH?u+sw-r:l-u)*w/sw
      y+=(spatial||flipV?v+sh-b:t-v)*h/sh
      w*=(r-l)/sw
      h*=(b-t)/sh
      u=l;v=t;sw=r-l;sh=b-t
      image=atlas
    }
  }
  const iw=image.get_width(),ih=image.get_height()
  if(!iw||!ih)return
  const repeat=u<0||v<0||u+sw>iw||v+sh>ih
  if(flipH){u+=sw;sw=-sw}
  if(image.$viewport){v=ih-v;sh=-sh}
  if(flipV){v+=sh;sh=-sh}
  return {image,x,y,w,h,rect:[u/iw,v/ih,sw/iw,sh/ih],repeat,clip}
}
