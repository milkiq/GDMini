import {Texture2D} from './resources.js'
import type {Texture} from './ports.js'
import {Rect2,Vector2} from './value.js'
import {cropSprite} from './sprite-region.js'
declare const GDMINI_GRADIENT_TEXTURE:boolean
declare const GDMINI_CANVAS_TEXTURE:boolean

/** Immutable view; all children keep the key of the original image. */
export class AtlasTexture extends Texture2D {
  readonly source?:Texture['source']
  readonly filterClip?:boolean
  declare readonly runtimePixels?:Texture['runtimePixels']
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
  }
  get_atlas(){return this.atlas}
  get_region(){return this.region}
  get_margin(){return this.margin}
  has_filter_clip(){return this.filter_clip}
}
