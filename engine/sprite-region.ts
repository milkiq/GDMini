import type {DrawCommand,Texture} from './ports.js'
import {Vector2} from './value.js'
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_CANVAS_TEXTURE:boolean
declare const GDMINI_CANVAS_REPEAT:boolean
declare const GDMINI_PORTABLE_TEXTURE:boolean

export function spriteOrigin(offset:Vector2,size:Vector2,centered:boolean,snap=false){
  const p=centered?offset.minus(size.times(.5)):offset
  return snap?new Vector2(Math.floor(p.x+.5),Math.floor(p.y+.5)):p
}

// A sprite, a child atlas or both can cut an existing texture. Crop in its
// logical coordinates, then map both edges once into backing-image pixels.
export function cropSprite(texture:Texture,x:number,y:number,w:number,h:number,clip:boolean,mode?:number):Texture {
  const {asset}=texture
  const region=typeof GDMINI_PORTABLE_TEXTURE==='undefined'||GDMINI_PORTABLE_TEXTURE?texture.regionSize:undefined
  const width=region?.[0]??texture.width,height=region?.[1]??texture.height
  // Match the import check for decimal real_t origins and extents. Keep
  // the logical destination untouched, clamp just the sampled far edge.
  const right=x+w,bottom=y+h
  const inside=x>=0&&y>=0&&x<width&&y<height&&
       right-width<=Math.min(.001,5e-7*width)&&bottom-height<=Math.min(.001,5e-7*height)
  // Only explicit draw regions of whole textures can address texels across
  // the image edge. Never relax the atlas constructor or nested cut checks.
  // An exported repeat-capable script may reset its mode to PARENT_NODE
  // while keeping the region. The unconfigured SDK retains strict cuts.
  const extended=!inside&&!texture.source&&mode!==undefined&&(typeof GDMINI_CANVAS_REPEAT==='undefined'?
    mode||(texture.texture_repeat??texture.repeat):GDMINI_CANVAS_REPEAT)
  if(!(w>0&&h>0&&Number.isFinite(right+bottom)&&(inside||extended)))
    throw RangeError('Sprite region outside its texture')
  const [u,v,sw,sh]=texture.source??[0,0,texture.width,texture.height]
  const l=u+sw*x/width,t=v+sh*y/height
  const r=u+sw*Math.min(right,width)/width,b=v+sh*Math.min(bottom,height)/height
  const result:Texture={asset,width:w,height:h,source:extended?[x,y,w,h]:[l,t,r-l,b-t],filterClip:texture.filterClip??clip}
  if(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT){
    if(extended){
      result.wrapSize=[texture.width,texture.height]
      if(region)result.source=[l,t,sw*w/width,sh*h/height]
    }
    const override=texture.texture_repeat??texture.repeat
    if(override&&!texture.canvasMaps)result.texture_repeat=override
  }
  if((typeof GDMINI_CANVAS_TEXTURE==='undefined'||GDMINI_CANVAS_TEXTURE)&&texture.canvasMaps)
    result.canvasMaps=texture.canvasMaps
  if((typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE)&&texture.runtimePixels)
    result.runtimePixels=texture.runtimePixels.bind(texture)
  return result
}

type Tile=Extract<DrawCommand,{kind:'image'}>&{size:Vector2}
// A tile draw forces repeat on its own command only. An atlas needs real
// cuts at the last row and column, otherwise it would expose adjacent cells.
export function tileTexture(out:DrawCommand[],item:Tile){
  const {size,offset,texture,flipH,flipV}=item
  const {x:w,y:h}=size,{width:tw,height:th}=texture
  if(!(tw>0&&th>0&&w>0&&h>0&&Number.isFinite(w+h)))throw RangeError('Invalid tiled texture extent')
  if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&!texture.source){
    out.push({...item,texture:cropSprite(texture,0,0,w,h,false,2),repeat:2})
    return
  }
  const cols=Math.ceil(w/tw),rows=Math.ceil(h/th)
  if(cols*rows>65536)throw RangeError('Invalid tiled texture extent')
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const x=col*tw,y=row*th,width=Math.min(tw,w-x),height=Math.min(th,h-y)
    const cut=width===tw&&height===th?texture:cropSprite(texture,0,0,width,height,true)
    out.push({...item,texture:cut,size:new Vector2(width,height),
      offset:new Vector2(offset.x+(flipH?w-x-width:x),offset.y+(flipV?h-y-height:y))})
  }
}
