import {Node,afterReady,internalActive,internalStep} from './tree.js'
import {Signal,dispose} from './object.js'
import type {Texture} from './ports.js'
import type {SpriteFrames} from './sprite-frames.js'

const f=Math.fround
const backwards=(v:number)=>v<0||Object.is(v,-0)
const finite=(v:number)=>{
  const x=f(v)
  if(!Number.isFinite(x))throw RangeError('Non-finite animation parameter')
  return x
}

export interface SpritePlayback<I=Texture> {
  readonly sprite_frames_changed:Signal
  readonly animation_changed:Signal
  readonly animation_finished:Signal
  readonly animation_looped:Signal
  readonly frame_changed:Signal
  sprite_frames:SpriteFrames<I>|null
  animation:string
  autoplay:string
  frame:number
  frame_progress:number
  speed_scale:number
  get_sprite_frames():SpriteFrames<I>|null
  set_sprite_frames(frames:SpriteFrames<I>|null):void
  get_animation():string
  set_animation(key:string):void
  get_autoplay():string
  set_autoplay(key:string):void
  get_frame():number
  set_frame(i:number):void
  get_frame_progress():number
  set_frame_progress(p:number):void
  set_frame_and_progress(i:number,p:number):void
  get_speed_scale():number
  set_speed_scale(scale:number):void
  get_playing_speed():number
  is_playing():boolean
  pause():void
  stop():void
  play(name?:string,customSpeed?:number,fromEnd?:boolean):void
  play_backwards(name?:string):void
  $frameTexture():I|null|undefined
}

// AnimatedSprite2D and AnimatedSprite3D use the same playback clock and signals.
// Only the spatial or canvas subclass decides how a frame is rendered.
export function spritePlayback<T extends new(...args:any[])=>Node,I=Texture>(Base:T):T & (new(...args:any[])=>SpritePlayback<I>){
  return class SpritePlayback extends Base {
    readonly sprite_frames_changed=new Signal(this)
    readonly animation_changed=new Signal(this)
    readonly animation_finished=new Signal(this)
    readonly animation_looped=new Signal(this)
    readonly frame_changed=new Signal(this)
    #frames:SpriteFrames<I>|null=null
    #animation='default'
    #playing=false
    #index=0
    #scale=1
    #playScale=1
    #frameRate=1
    #progress=0
    autoplay=''
    #refresh=()=>this.set_frame_and_progress(this.#index,this.#progress)
    get sprite_frames(){return this.#frames}
    set sprite_frames(value:SpriteFrames<I>|null){
      if(value===this.#frames)return
      this.#frames?.changed.disconnect(this.#refresh)
      this.#frames=value
      if(value){
        value.changed.connect(this.#refresh)
        if(!value.has_animation(this.#animation))this.animation=value.firstAnimation()
        if(!value.has_animation(this.autoplay))this.autoplay=''
      }
      this.stop()
      this.sprite_frames_changed.emit()
    }
    override [dispose](){
      this.#frames?.changed.disconnect(this.#refresh)
      super[dispose]()
    }
    override [afterReady](){
      super[afterReady]()
      if(this.#frames?.has_animation(this.autoplay))this.play(this.autoplay)
    }
    override [internalActive](physics:boolean){return !physics&&this.#playing}
    #rate(){
      this.#frameRate=f(1/(this.#frames?.get_frame_duration(this.#animation,this.#index)??1))
    }
    get frame(){return this.#index}
    set frame(i:number){this.set_frame_and_progress(i,backwards(this.get_playing_speed())?1:0)}
    get frame_progress(){return this.#progress}
    set frame_progress(p:number){this.#progress=finite(p)}
    set_frame_and_progress(i:number,p:number){
      if(!this.#frames)return
      if(!Number.isInteger(i))throw RangeError('Invalid animation frame')
      const changed=this.#index!==i
      const max=this.#frames.has_animation(this.#animation)?Math.max(0,this.#frames.get_frame_count(this.#animation)-1):i
      this.#index=Math.max(0,Math.min(max,i))
      this.#rate()
      this.frame_progress=p
      if(changed)this.frame_changed.emit()
    }
    get speed_scale(){return this.#scale}
    set speed_scale(scale:number){this.#scale=finite(scale)}
    get_playing_speed(){return this.#playing?f(this.#scale*this.#playScale):0}
    get animation(){return this.#animation}
    set animation(key:string){
      if(key===this.#animation)return
      this.#animation=key
      this.animation_changed.emit()
      if(!this.#frames)this.#animation=''
      const count=this.#frames?.get_frame_count(this.#animation)??0
      if(!this.#animation||!count){this.stop();return}
      if(backwards(this.get_playing_speed()))this.set_frame_and_progress(count-1,1)
      else this.set_frame_and_progress(0,0)
    }
    is_playing(){return this.#playing}
    pause(){this.#playing=false}
    stop(){
      this.pause()
      this.#playScale=1
      this.set_frame_and_progress(0,0)
    }
    play(name='',customSpeed=1,fromEnd=false){
      const key=name||this.#animation
      const count=this.#frames?.get_frame_count(key)??0
      if(!count)return
      this.#playScale=finite(customSpeed)
      this.#playing=true
      const last=count-1
      if(this.#animation!==key){
        this.#animation=key
        this.set_frame_and_progress(fromEnd?last:0,fromEnd?1:0)
        this.animation_changed.emit()
      }else if(fromEnd&&backwards(this.get_playing_speed())){
        if(this.#index===0&&this.#progress<=0)this.set_frame_and_progress(last,1)
      }else if(!fromEnd&&!backwards(this.get_playing_speed())&&this.#index===last&&this.#progress>=1){
        this.set_frame_and_progress(0,0)
      }
    }
    play_backwards(name=''){this.play(name,-1,true)}
    override [internalStep](physics:boolean,delta:number){
      if(physics||!this.#playing)return
      let remaining=delta
      for(let i=0;remaining>0;i++){
        // Clip, speed and frame count can change synchronously inside a signal.
        const frames=this.#frames
        if(!frames?.has_animation(this.#animation))return
        const count=frames.get_frame_count(this.#animation)
        const rate=frames.get_animation_speed(this.#animation)*this.#scale*this.#playScale*this.#frameRate
        if(!rate||!count)return
        const reverse=rate<0
        if(reverse?this.#progress<=0:this.#progress>=1){
          const endpoint=reverse?0:count-1
          if(reverse?this.#index<=0:this.#index>=endpoint){
            const mode=frames.get_animation_loop_mode(this.#animation)
            this.#index=endpoint
            if(mode===0){
              this.pause()
              this.animation_finished.emit()
              return
            }
            if(mode===2)this.#playScale=-this.#playScale
            else this.#index=reverse?count-1:0
            this.animation_looped.emit()
          }else this.#index+=reverse?-1:1
          this.#rate()
          this.#progress=reverse?1:0
          this.frame_changed.emit()
        }
        // 4.8 consumes this slice at the rate computed before the boundary.
        // Internal progress is real_t. Remaining process time stays a double.
        const duration=Math.min((reverse?this.#progress:1-this.#progress)/Math.abs(rate),remaining)
        this.#progress=f(this.#progress+duration*rate)
        remaining-=duration
        if(i>=count)return
      }
    }
    $frameTexture(){return this.#frames?.get_frame_texture(this.#animation,this.#index)}
    get_sprite_frames(){return this.sprite_frames}
    set_sprite_frames(frames:SpriteFrames<I>|null){this.sprite_frames=frames}
    get_animation(){return this.animation}
    set_animation(key:string){this.animation=key}
    get_autoplay(){return this.autoplay}
    set_autoplay(key:string){this.autoplay=key}
    get_frame(){return this.frame}
    set_frame(i:number){this.frame=i}
    get_frame_progress(){return this.frame_progress}
    set_frame_progress(p:number){this.frame_progress=p}
    get_speed_scale(){return this.speed_scale}
    set_speed_scale(scale:number){this.speed_scale=scale}
  }
}
