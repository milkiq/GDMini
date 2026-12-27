import {Texture2D} from './resources.js'
import {Color} from './value.js'
import type {Texture,RuntimePixels} from './ports.js'
import {accessors} from './accessors.js'

const emptyId='@canvas/white'
let blank:RuntimePixels|undefined,registered=false
function check(t:Texture2D|null){
  if(t instanceof CanvasTexture||(t as Texture|null)?.source)
    throw TypeError('CanvasTexture needs full, non-nested maps')
  return t
}

/** A material view over the diffuse image. All layers retain their own
 * resource identities and normal/specular maps use the same UV rectangle. */
export class CanvasTexture extends Texture2D {
  #diffuse:Texture2D|null=null
  #normal:Texture2D|null=null
  #specular:Texture2D|null=null
  #repeat=0
  #filter=0
  specular_color=new Color(1,1,1)
  specular_shininess=1
  constructor(path=''){
    super(path,emptyId,1,1)
    Object.defineProperties(this,{
      asset:{get:()=>this.#diffuse?.asset??emptyId},
      width:{get:()=>this.#diffuse?.width??1},
      height:{get:()=>this.#diffuse?.height??1},
      repeat:{get:()=>this.#repeat}
    })
    if(!registered){
      registered=true
      accessors(CanvasTexture,'diffuse_texture normal_texture specular_texture specular_color specular_shininess texture_filter texture_repeat')
    }
  }
  get canvasMaps(){return this}
  get diffuse_texture(){return this.#diffuse}
  set diffuse_texture(v:Texture2D|null){this.#diffuse=check(v);this.emit_changed?.()}
  get normal_texture(){return this.#normal}
  set normal_texture(v:Texture2D|null){this.#normal=check(v);this.emit_changed?.()}
  get specular_texture(){return this.#specular}
  set specular_texture(v:Texture2D|null){this.#specular=check(v);this.emit_changed?.()}
  get texture_repeat(){return this.#repeat}
  set texture_repeat(n:number){
    if(![0,1,2].includes(n))throw RangeError('Mirrored CanvasTexture repeat is unavailable')
    this.#repeat=n
  }
  get texture_filter(){return this.#filter}
  set texture_filter(n:number){
    if(!Number.isInteger(n)||n<0||n>6)throw RangeError('Invalid CanvasTexture filter')
    this.#filter=n
  }
  runtimePixels(){
    if(this.#diffuse)return (this.#diffuse as Texture).runtimePixels?.()
    return blank??={id:emptyId,width:1,height:1,data:new Uint8Array([255,255,255,255])}
  }
  override get_image(){return this.#diffuse?.get_image()??null}
  override has_alpha(){return !!this.#diffuse?.has_alpha()}
  override duplicate():CanvasTexture{
    return Object.assign(new CanvasTexture(),{diffuse_texture:this.#diffuse,normal_texture:this.#normal,
      specular_texture:this.#specular,specular_color:this.specular_color,specular_shininess:this.specular_shininess,
      texture_filter:this.#filter,texture_repeat:this.#repeat})
  }
}
