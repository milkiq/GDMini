import {Texture2D} from './resources.js'

type Settings={
  generate_mipmaps?:boolean;seamless?:boolean;seamless_blend_skirt?:number;invert?:boolean;
  in_3d_space?:boolean;normalize?:boolean;bump_strength?:number
}

// Authored noise is rasterized by the pinned native importer. Expose the
// settings that describe those exact pixels, with no runtime regeneration.
export class NoiseTexture2D extends Texture2D {
  constructor(path='',asset='',width=512,height=512,private readonly settings:Settings={}){
    super(path,asset,width,height)
  }
  get generate_mipmaps(){return this.settings.generate_mipmaps??true}
  get seamless(){return this.settings.seamless??false}
  get seamless_blend_skirt(){return Math.fround(this.settings.seamless_blend_skirt??.1)}
  get invert(){return this.settings.invert??false}
  get in_3d_space(){return this.settings.in_3d_space??false}
  get normalize(){return this.settings.normalize??true}
  get as_normal_map(){return false}
  get bump_strength(){return this.settings.bump_strength??8}
  is_generating_mipmaps(){return this.generate_mipmaps}
  get_seamless(){return this.seamless}
  get_seamless_blend_skirt(){return this.seamless_blend_skirt}
  get_invert(){return this.invert}
  is_in_3d_space(){return this.in_3d_space}
  is_normalized(){return this.normalize}
  is_normal_map(){return this.as_normal_map}
  get_bump_strength(){return this.bump_strength}
  override has_alpha(){return false}
}
