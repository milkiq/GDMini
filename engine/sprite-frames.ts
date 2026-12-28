import {Resource} from './resource.js'
import {Signal} from './object.js'
import type {Texture} from './ports.js'

export type SpriteLoopMode=0|1|2
export type SpriteClip<T=Texture>=readonly [
  name:string,speed:number,loop:SpriteLoopMode,
  frames:readonly (readonly [texture:T|null,duration:number])[]
]
type Frame<T>={texture:T|null;duration:number}
type Clip<T>={speed:number;loop:SpriteLoopMode;frames:Frame<T>[]}
const frameRecord=<T>(texture:T|null,duration:number):Frame<T>=>{
  if(!Number.isFinite(Math.fround(duration)))throw RangeError('Non-finite frame duration')
  return {texture,duration:Math.fround(Math.max(.01,duration))}
}

export class SpriteFrames<T=Texture> extends Resource {
  static readonly LOOP_NONE=0
  static readonly LOOP_LINEAR=1
  static readonly LOOP_PINGPONG=2
  readonly changed=new Signal(this)
  #clips=new Map<string,Clip<T>>()
  constructor(animations:readonly SpriteClip<T>[]=[['default',5,1,[]]],path=''){
    super(path)
    for(const [name,speed,loop,frames] of animations){
      this.add_animation(name)
      this.set_animation_speed(name,speed)
      this.set_animation_loop_mode(name,loop)
      this.#clip(name).frames=frames.map(([texture,time])=>frameRecord(texture,time))
    }
  }
  #clip(key:string){
    const item=this.#clips.get(key)
    if(!item)throw Error('Missing sprite animation '+key)
    return item
  }
  /** get_animation_names sorts. The initial selection follows stored order. */
  firstAnimation(){return this.#clips.keys().next().value??''}
  get_animation_names(){return [...this.#clips.keys()].sort()}
  has_animation(key:string){return this.#clips.has(key)}
  add_animation(key:string){
    if(!key||this.#clips.has(key))throw Error('Invalid or duplicate animation '+key)
    this.#clips.set(key,{speed:5,loop:1,frames:[]})
  }
  remove_animation(key:string){this.#clips.delete(key)}
  duplicate_animation(from:string,to:string){
    const clip=this.#clip(from)
    if(!to||this.#clips.has(to))throw Error('Invalid or duplicate animation '+to)
    this.#clips.set(to,{...clip,frames:clip.frames.slice()})
  }
  rename_animation(from:string,to:string){
    this.duplicate_animation(from,to)
    this.remove_animation(from)
  }
  set_animation_speed(key:string,speed:number){
    if(!Number.isFinite(speed)||speed<0)throw RangeError('Sprite animation speed')
    this.#clip(key).speed=speed
  }
  get_animation_speed(key:string){return this.#clips.get(key)?.speed??0}
  set_animation_loop_mode(key:string,mode:SpriteLoopMode){
    if(mode!==0&&mode!==1&&mode!==2)throw RangeError('Sprite animation loop mode')
    this.#clip(key).loop=mode
  }
  get_animation_loop_mode(key:string){return this.#clips.get(key)?.loop??0}
  set_animation_loop(key:string,loop:boolean){this.set_animation_loop_mode(key,loop?1:0)}
  get_animation_loop(key:string){return this.get_animation_loop_mode(key)===1}
  get_frame_count(key:string){return this.#clips.get(key)?.frames.length??0}
  get_frame_texture(key:string,index:number){return this.#clips.get(key)?.frames[index]?.texture??null}
  get_frame_duration(key:string,index:number){return this.#clips.get(key)?.frames[index]?.duration??1}
  add_frame(key:string,texture:T|null,duration=1,at=-1){
    const frames=this.#clip(key).frames
    const entry=frameRecord(texture,duration)
    if(at>=0&&at<frames.length)frames.splice(at,0,entry)
    else frames.push(entry)
    this.changed.emit()
  }
  set_frame(key:string,index:number,texture:T|null,duration=1){
    const frames=this.#clip(key).frames
    if(!Number.isInteger(index)||index<0||index>=frames.length)return
    frames[index]=frameRecord(texture,duration)
    this.changed.emit()
  }
  remove_frame(key:string,index:number){
    const frames=this.#clip(key).frames
    if(!Number.isInteger(index)||index<0||index>=frames.length)return
    frames.splice(index,1)
    this.changed.emit()
  }
  clear(key:string){
    this.#clip(key).frames.length=0
    this.changed.emit()
  }
  clear_all(){
    this.#clips.clear()
    this.add_animation('default')
  }
}
