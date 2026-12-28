import {SpriteFrames,type SpriteClip} from '../sprite-frames.js'
import {spritePlayback} from '../sprite-playback.js'
import {matchesClass} from '../object.js'
import {CanvasSprite,SpriteBase3D} from './sprite-base.js'
import type {World} from './contracts.js'
import {array} from './containers.js'
import type {Texture} from './resources.js'

export class AnimatedSprite3D extends /* @__PURE__ */spritePlayback<typeof SpriteBase3D,Texture>(SpriteBase3D){
  override $spriteTexture(){return this.$frameTexture()??null}
}
export class AnimatedSprite2D extends /* @__PURE__ */spritePlayback<typeof CanvasSprite,Texture>(CanvasSprite){
  override $spriteTexture(){return this.$frameTexture()??null}
}

export class SpatialSpriteFrames extends SpriteFrames<Texture> {
  readonly $kind='SpriteFrames'
  constructor(readonly $world:World,clips?:readonly SpriteClip<Texture>[],path=''){
    super(clips,path)
  }
  override get_class(){return this.$kind}
  [matchesClass](type:string){return this.$world.is(this,type)}
  override get_animation_names(){return array('PackedStringArray',super.get_animation_names())}
  override duplicate(deep=false){
    const names=this.get_animation_names(),first=this.firstAnimation()
    const copies=new Map<Texture,Texture>()
    const copy=new SpatialSpriteFrames(this.$world,[])
    if(first)names.unshift(...names.splice(names.indexOf(first),1))
    for(const name of names){
      copy.add_animation(name)
      copy.set_animation_speed(name,this.get_animation_speed(name))
      copy.set_animation_loop_mode(name,this.get_animation_loop_mode(name))
      for(let i=0;i<this.get_frame_count(name);i++){
        let image=this.get_frame_texture(name,i)
        if(deep&&image?.$kind==='AtlasTexture'&&(!image.resource_path||image.resource_path.includes('::'))){
          if(!copies.has(image))copies.set(image,image.duplicate(true) as Texture)
          image=copies.get(image)!
        }
        copy.add_frame(name,image,this.get_frame_duration(name,i))
      }
    }
    return copy
  }
}

export function loadFrames(world:World,path:string,clips:SpriteClip<string>[]){
  return new SpatialSpriteFrames(world,clips.map(([name,speed,loop,frames])=>[
    name,speed,loop,frames.map(([key,time])=>[key===null?null:world.load(key),time])
  ]),path)
}
