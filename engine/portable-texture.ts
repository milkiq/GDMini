import {Texture2D} from './resources.js'
import {Vector2} from './value.js'

type Settings={mode:number;format:number;override:readonly [number,number]}

// Godot decoded the saved buffer at export time. Keep its native metadata
// separate from the CPU image format and physical dimensions of the PNG.
export class PortableCompressedTexture2D extends Texture2D {
  static get COMPRESSION_MODE_LOSSLESS(){return 0}
  static get COMPRESSION_MODE_LOSSY(){return 1}
  static get COMPRESSION_MODE_BASIS_UNIVERSAL(){return 2}
  static get COMPRESSION_MODE_S3TC(){return 3}
  static get COMPRESSION_MODE_ETC2(){return 4}
  static get COMPRESSION_MODE_BPTC(){return 5}
  static get COMPRESSION_MODE_ASTC(){return 6}
  readonly dynamicSource=true
  private overrideSize=new Vector2()
  private dimensions?:readonly [number,number]
  constructor(path='',asset='',width=0,height=0,
              private readonly info:Settings={mode:0,format:0,override:[width,height]}){
    super(path,asset,width,height,0,info.format<=5?info.format:5)
    this.size_override=new Vector2(...info.override)
  }
  get_compression_mode(){return this.info.mode}
  override get_format(){return this.info.format}
  override has_alpha(){return this.info.format===1||this.info.format===5}
  get size_override(){return this.overrideSize}
  set size_override(value:Vector2){
    this.overrideSize=new Vector2(Math.fround(value.x),Math.fround(value.y))
    // The resource reports the exact Vector2. GLES3 accepts only valid
    // integer overrides and normalizes region coordinates against them.
    const x=Math.trunc(this.overrideSize.x),y=Math.trunc(this.overrideSize.y)
    if(x>0&&y>0&&x<=16384&&y<=16384)
      this.dimensions=x===this.width&&y===this.height?undefined:[x,y]
  }
  get regionSize(){return this.dimensions}
  get_size_override(){return this.size_override}
  set_size_override(size:Vector2){this.size_override=size}
  override duplicate(){
    const copy=new PortableCompressedTexture2D('',this.asset,this.width,this.height,this.info)
    copy.overrideSize=this.overrideSize
    copy.dimensions=this.dimensions
    copy.imageFormat=this.imageFormat
    copy.readPixels=this.readPixels
    return copy
  }
}
