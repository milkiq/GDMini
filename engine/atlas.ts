import {Texture2D} from './resources.js'
import type {Texture} from './ports.js'
import {Rect2,Vector2,Rect2i,Vector2i} from './value.js'
import {cropSprite} from './sprite-region.js'
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_CANVAS_TEXTURE:boolean
declare const GDMINI_ANIMATED_TEXTURE:boolean
declare const GDMINI_PORTABLE_TEXTURE:boolean
declare const GDMINI_IMAGE_TEXTURE:boolean

/** The cut is immutable. A parent can change the backing image or UV scale. */
export class AtlasTexture extends Texture2D {
  readonly source?:Texture['source']
  readonly filterClip?:boolean
  declare readonly runtimePixels?:Texture['runtimePixels']
  declare readonly dynamicSource?:boolean
  declare readonly canvasMaps?:Texture['canvasMaps']
  readonly region:Rect2
  readonly margin=new Rect2()
  constructor(readonly atlas:Texture|null=null,region:readonly [number,number,number,number]=[0,0,0,0],
              readonly filter_clip=false,path=''){
    if(!region.every(n=>Number.isInteger(n)&&n>=0))throw RangeError('Expected integer atlas texels')
    const [x,y,w,h]=region
    const view=atlas?cropSprite(atlas,x,y,w||atlas.width,h||atlas.height,filter_clip):null
    const source=atlas instanceof Texture2D?atlas:undefined
    super(path,view?.asset??'',view?.width??1,view?.height??1,0,source?.imageFormat,source?.readPixels)
    this.source=view?.source
    this.filterClip=view?.filterClip
    if(typeof GDMINI_CANVAS_TEXTURE==='undefined'||GDMINI_CANVAS_TEXTURE)this.canvasMaps=view?.canvasMaps
    if((typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE)&&view?.runtimePixels)
      this.runtimePixels=view.runtimePixels
    this.region=new Rect2(new Vector2(x,y),new Vector2(w,h))
    if((typeof GDMINI_ANIMATED_TEXTURE==='undefined'||GDMINI_ANIMATED_TEXTURE||
        typeof GDMINI_PORTABLE_TEXTURE==='undefined'||GDMINI_PORTABLE_TEXTURE)&&atlas?.dynamicSource){
      const frame=()=>cropSprite(atlas,x,y,w||atlas.width,h||atlas.height,filter_clip)
      this.dynamicSource=true
      Object.defineProperties(this,{
        asset:{get:()=>atlas.asset},width:{get:()=>w||atlas.width},height:{get:()=>h||atlas.height},
        source:{get:()=>frame().source},filterClip:{get:()=>atlas.filterClip??filter_clip},
        canvasMaps:{get:()=>atlas.canvasMaps}
      })
      this.runtimePixels=()=>atlas.runtimePixels?.()
      if((typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&source){
        this.get_image=()=>source.get_image()?.get_region(
          new Rect2i(new Vector2i(x,y),new Vector2i(this.width,this.height)))??null
        this.has_alpha=()=>source.has_alpha()
      }
    }
  }
  get_atlas(){return this.atlas}
  get_region(){return this.region}
  get_margin(){return this.margin}
  has_filter_clip(){return this.filter_clip}
}
