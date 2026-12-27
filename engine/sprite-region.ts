import type {Texture} from './ports.js'
import {Vector2} from './value.js'
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_CANVAS_TEXTURE:boolean

export function spriteOrigin(offset:Vector2,size:Vector2,centered:boolean,snap=false){
  const p=centered?offset.minus(size.times(.5)):offset
  return snap?new Vector2(Math.floor(p.x+.5),Math.floor(p.y+.5)):p
}

// A sprite, a child atlas or both can cut an existing texture. Crop in its
// logical coordinates, then map both edges once into backing-image pixels.
export function cropSprite(texture:Texture,x:number,y:number,w:number,h:number,clip:boolean):Texture {
  const {width,height,asset}=texture
  // Match the import check for decimal real_t origins and extents. Keep
  // the logical destination untouched, clamp just the sampled far edge.
  const right=x+w,bottom=y+h
  if(!(x>=0&&y>=0&&x<width&&y<height&&w>0&&h>0&&Number.isFinite(right+bottom)&&
       right-width<=Math.min(.001,5e-7*width)&&bottom-height<=Math.min(.001,5e-7*height)))
    throw RangeError('Sprite region outside its texture')
  const [u,v,sw,sh]=texture.source??[0,0,width,height]
  const l=u+sw*x/width,t=v+sh*y/height
  const r=u+sw*Math.min(right,width)/width,b=v+sh*Math.min(bottom,height)/height
  const result:Texture={asset,width:w,height:h,source:[l,t,r-l,b-t],filterClip:texture.filterClip??clip}
  if((typeof GDMINI_CANVAS_TEXTURE==='undefined'||GDMINI_CANVAS_TEXTURE)&&texture.canvasMaps)
    result.canvasMaps=texture.canvasMaps
  if((typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE)&&texture.runtimePixels)
    result.runtimePixels=texture.runtimePixels.bind(texture)
  return result
}
