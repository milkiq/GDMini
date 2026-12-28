import {Signal,dispose,matchesClass} from '../object.js'
import {Rect2,Rect2i,Vector2i} from '../value.js'
import {accessors} from './accessors.js'
import {Texture} from './resources.js'
import type {World} from './contracts.js'

export class AtlasTexture extends Texture {
  readonly changed=new Signal(this)
  #atlas:Texture|null=null
  #region=new Rect2()
  #margin=new Rect2()
  #filter=false
  #refresh=()=>this.changed.emit()
  constructor(world:World){super(world,'AtlasTexture')}
  override get_class(){return this.$kind}
  [matchesClass](type:string){return this.$world.is(this,type)}
  override [dispose](){
    this.#atlas?.changed?.disconnect(this.#refresh)
    super[dispose]()
  }
  get atlas(){return this.#atlas}
  set atlas(value:Texture|null){
    if(value===this.#atlas)return
    for(let p=value;p instanceof AtlasTexture;p=p.atlas)if(p===this)throw RangeError('Cyclic atlas')
    this.#atlas?.changed?.disconnect(this.#refresh)
    this.#atlas=value
    this.#atlas?.changed?.connect(this.#refresh)
    this.changed.emit()
  }
  get region(){return this.#region}
  set region(value:Rect2){
    if(this.#region.equals(value))return
    this.#region=value
    this.changed.emit()
  }
  get margin(){return this.#margin}
  set margin(value:Rect2){
    if(this.#margin.equals(value))return
    this.#margin=value
    this.changed.emit()
  }
  get filter_clip(){return this.#filter}
  set filter_clip(value:boolean){this.#filter=value;this.changed.emit()}
  override get_width():number{
    const w=Math.floor(this.region.size.x)
    return w?Math.trunc(w+this.margin.size.x):this.atlas?.get_width()??1
  }
  override get_height():number{
    const h=Math.floor(this.region.size.y)
    return h?Math.trunc(h+this.margin.size.y):this.atlas?.get_height()??1
  }
  override source():any{return this.atlas?.source()}
  override get_image(){
    if(!this.atlas)return null
    const {position:p,size:s}=this.region
    return this.atlas.get_image()?.get_region(new Rect2i(new Vector2i(p.x,p.y),
      new Vector2i(Math.floor(s.x)||this.atlas.get_width(),Math.floor(s.y)||this.atlas.get_height())))??null
  }
  override duplicate(deep=false){
    const copy=new AtlasTexture(this.$world)
    copy.atlas=deep&&this.atlas instanceof AtlasTexture?this.atlas.duplicate(true):this.atlas
    copy.region=this.region
    copy.margin=this.margin
    copy.filter_clip=this.filter_clip
    return copy
  }
}
accessors(AtlasTexture,'atlas region margin filter_clip:has_filter_clip')
