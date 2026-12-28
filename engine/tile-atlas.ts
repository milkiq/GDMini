import {GDObject} from './object.js'
import {Resource} from './resource.js'
import type {Texture} from './ports.js'
import {Vector2, Vector2i, Rect2i, Color} from './value.js'
import {TileAnimation,type AnimationSpec} from './tile-animation.js'
import {TileDetails,type CustomLayer,type TileMetadata,type TileTerrain} from './tile-details.js'
import type {TileMapPattern} from './tile-pattern.js'
declare const GDMINI_TILE_ANIMATION:boolean
declare const GDMINI_TILE_METADATA:boolean
declare const GDMINI_TILE_SCENES:boolean
const sourceOwner=/* @__PURE__ */Symbol('sourceOwner')

// Only the low twelve bits address an alternative. Godot stores the three
// cell transforms in the same field, independently of the tile's own flags.
export const H=4096,V=8192,T=16384
export const none=new Vector2i(-1,-1)
export function key(p:Vector2i){return p.x+','+p.y}
// Both map APIs use the TileSet's grid, even a TileMap with zero layers.
const f=Math.fround
const grid=(value:number,pitch:number)=>Math.floor(f(f(value/pitch)+f(.00005)))
export function cellAt(p:Vector2,s:Vector2i){return new Vector2i(grid(p.x,s.x),grid(p.y,s.y))}
export function centre(p:Vector2i,s:Vector2i){
  return new Vector2(f(f(p.x)+.5)*s.x,f(f(p.y)+.5)*s.y)
}
type Pair=readonly [number,number]
type Rect=readonly [number,number,number,number,number] // x,y,w,h,physics layer index
type Alternative=TileMetadata&{
  id:number;flags?:number;origin?:Pair;color?:readonly [number,number,number,number]
  z?:number;rects?:readonly Rect[]
}
type Atlas={
  id:number;margins:Pair;separation:Pair;region:Pair;padding:boolean
  tiles:readonly {coords:Pair;span:Pair;alternatives:readonly Alternative[];animation?:AnimationSpec;next?:number}[]
}
type SetSpec={size:Pair;clip:boolean;physics:readonly Pair[];priorities?:readonly number[];sources:readonly (Atlas|{id:number})[];next?:number
  layout?:number;axis?:number;custom?:readonly CustomLayer[];terrains?:readonly TileTerrain[]}
type Entry={coords:Vector2i;span:Vector2i;ids:number[];variants:Map<number,TileData>;animation?:TileAnimation;next?:number}
const white=new Color(1,1,1,1)

const DetailsBase=(typeof GDMINI_TILE_METADATA==='undefined'||GDMINI_TILE_METADATA?TileDetails:GDObject) as typeof TileDetails
export class TileData extends DetailsBase {
  readonly texture_origin:Vector2i
  readonly modulate:Color
  readonly flip_h:boolean
  readonly flip_v:boolean
  readonly transpose:boolean
  readonly z_index:number
  readonly rectangles:readonly Rect[]
  constructor(alt:Alternative={id:0},readonly region?:Texture,readonly animation?:TileAnimation,custom:readonly CustomLayer[]=[]){
    super(alt,custom)
    const flags=alt.flags??0
    this.flip_h=!!(flags&H);this.flip_v=!!(flags&V);this.transpose=!!(flags&T)
    this.texture_origin=new Vector2i(...(alt.origin??[0,0] as const))
    this.modulate=alt.color?new Color(...alt.color):white
    this.z_index=alt.z??0
    this.rectangles=alt.rects??[]
  }
  get_flip_h(){return this.flip_h}
  get_flip_v(){return this.flip_v}
  get_transpose(){return this.transpose}
  get_texture_origin(){return this.texture_origin}
  get_modulate(){return this.modulate}
  get_z_index(){return this.z_index}
}

export class TileSetSource extends Resource {
  declare [sourceOwner]?:TileSet
  protected readonly entries=new Map<string,Entry>()
  protected readonly coords:Vector2i[]=[]
  get_tiles_count(){return this.coords.length}
  get_tile_id(i:number){return this.coords[i]??none}
  has_tile(p:Vector2i){return this.entries.has(key(p))}
  get_alternative_tiles_count(p:Vector2i){return this.entries.get(key(p))?.ids.length??-1}
  get_alternative_tile_id(p:Vector2i,i:number){return this.entries.get(key(p))?.ids[i]??-1}
  has_alternative_tile(p:Vector2i,id:number){
    return id>=0&&id<32768&&!!this.entries.get(key(p))?.variants.has(id&4095)
  }
}

export class TileSetAtlasSource extends TileSetSource {
  static readonly TRANSFORM_FLIP_H=H
  static readonly TRANSFORM_FLIP_V=V
  static readonly TRANSFORM_TRANSPOSE=T
  static readonly TILE_ANIMATION_MODE_DEFAULT=0
  static readonly TILE_ANIMATION_MODE_RANDOM_START_TIMES=1
  readonly margins:Vector2i
  readonly separation:Vector2i
  readonly texture_region_size:Vector2i
  readonly use_texture_padding:boolean
  readonly drawReach:number=0
  readonly animated:boolean=false
  constructor(spec?:Atlas,readonly texture:Texture|null=null,clip=false,custom:readonly CustomLayer[]=[]){
    super()
    this.margins=new Vector2i(...(spec?.margins??[0,0] as const))
    this.separation=new Vector2i(...(spec?.separation??[0,0] as const))
    this.texture_region_size=new Vector2i(...(spec?.region??[16,16] as const))
    this.use_texture_padding=spec?.padding??true
    if(!spec)return
    if(!texture||texture.source)throw Error('Tile atlas requires a base texture')
    for(const tile of spec.tiles){
      const coords=new Vector2i(...tile.coords),span=new Vector2i(...tile.span)
      const variants=new Map<number,TileData>(),ids:number[]=[]
      let animation:TileAnimation|undefined
      if((typeof GDMINI_TILE_ANIMATION==='undefined'||GDMINI_TILE_ANIMATION)&&tile.animation){
        animation=new TileAnimation(tile.animation)
        this.animated=true
      }
      this.entries.set(key(coords),{coords,span,ids,variants,animation,next:tile.next})
      this.coords.push(coords)
      const {position:p,size:s}=this.get_tile_texture_region(coords)
      if(p.x<0||p.y<0||s.x<=0||s.y<=0||p.x+s.x>texture.width||p.y+s.y>texture.height)
        throw RangeError('Tile outside source texture')
      // One texture allocation per atlas in the renderer. Edges of each
      // padded region use duplicated edge texels via sampler clamping.
      const region:Texture={asset:texture.asset,width:s.x,height:s.y,
        source:[p.x,p.y,s.x,s.y],filterClip:clip||this.use_texture_padding}
      if((typeof GDMINI_TILE_ANIMATION==='undefined'||GDMINI_TILE_ANIMATION)&&animation){
        animation.frames.push(region)
        for(let i=1;i<animation.ends.length;i++){
          const {position:frame}=this.get_tile_texture_region(coords,i)
          if(frame.x+s.x>texture.width||frame.y+s.y>texture.height)throw RangeError('Animated tile outside texture')
          animation.frames.push({...region,source:[frame.x,frame.y,s.x,s.y]})
        }
      }
      for(const alt of tile.alternatives){
        ids.push(alt.id)
        const data=new TileData(alt,region,animation,custom)
        variants.set(alt.id,data)
        this.drawReach=Math.max(this.drawReach,Math.max(s.x,s.y)*.5+
          Math.max(Math.abs(data.texture_origin.x),Math.abs(data.texture_origin.y)))
      }
    }
  }
  get_texture(){return this.texture}
  get_margins(){return this.margins}
  get_separation(){return this.separation}
  get_texture_region_size(){return this.texture_region_size}
  get_use_texture_padding(){return this.use_texture_padding}
  get_atlas_grid_size(){
    if(!this.texture)return new Vector2i()
    const x=this.texture.width-this.margins.x,y=this.texture.height-this.margins.y
    const r=this.texture_region_size,s=this.separation
    return x<r.x||y<r.y?new Vector2i():new Vector2i((x+s.x)/(r.x+s.x),(y+s.y)/(r.y+s.y))
  }
  get_tile_at_coords(p:Vector2i){
    for(const tile of this.entries.values()){
      const s=tile.span
      for(let i=0;i<(tile.animation?.ends.length??1);i++){
        const c=this.#frame(tile,i)
        if(p.x>=c.x&&p.y>=c.y&&p.x<c.x+s.x&&p.y<c.y+s.y)return tile.coords
      }
    }
    return none
  }
  #frame(tile:Entry,frame:number){
    if(!frame)return tile.coords
    const data=tile.animation?.data
    if(!data||!Number.isInteger(frame)||frame<0||frame>=data.durations.length)throw RangeError('Invalid tile animation frame')
    const col=data.columns?frame%data.columns:frame,row=data.columns?Math.floor(frame/data.columns):0
    return new Vector2i(tile.coords.x+col*(tile.span.x+data.separation[0]),tile.coords.y+row*(tile.span.y+data.separation[1]))
  }
  get_tile_size_in_atlas(p:Vector2i){return this.entries.get(key(p))?.span??new Vector2i()}
  get_tile_texture_region(p:Vector2i,frame=0){
    const tile=this.entries.get(key(p))
    if(!tile)return new Rect2i()
    p=this.#frame(tile,frame)
    const m=this.margins,s=this.separation,r=this.texture_region_size
    const x=r.x+s.x,y=r.y+s.y
    return new Rect2i(new Vector2i(m.x+p.x*x,m.y+p.y*y),
      new Vector2i(tile.span.x*x-s.x,tile.span.y*y-s.y))
  }
  get_next_alternative_tile_id(p:Vector2i){
    const entry=this.entries.get(key(p))
    if(!entry)return -1
    if(entry.next!==undefined)return entry.next
    let id=1
    while(entry.variants.has(id))id++
    return id
  }
  get_tile_animation_columns(p:Vector2i){return this.entries.get(key(p))?.animation?.data.columns??0}
  get_tile_animation_separation(p:Vector2i){
    const separation=this.entries.get(key(p))?.animation?.data.separation
    return separation?new Vector2i(...separation):new Vector2i()
  }
  get_tile_animation_frames_count(p:Vector2i){return this.entries.get(key(p))?.animation?.ends.length??1}
  get_tile_animation_frame_duration(p:Vector2i,i:number){return this.entries.get(key(p))?.animation?.data.durations[i]??1}
  get_tile_animation_total_duration(p:Vector2i){return this.entries.get(key(p))?.animation?.total??1}
  get_tile_animation_speed(p:Vector2i){return this.entries.get(key(p))?.animation?.data.speed??1}
  get_tile_animation_mode(_p:Vector2i){return 0}
  get_tile_data(p:Vector2i,id:number){
    if(id<0||id>=32768)return null
    return this.entries.get(key(p))?.variants.get(id&4095)??null
  }
}

export class TileSet extends Resource {
  static readonly TILE_SHAPE_SQUARE=0
  static readonly CELL_NEIGHBOR_RIGHT_SIDE=0
  static readonly CELL_NEIGHBOR_BOTTOM_RIGHT_CORNER=3
  static readonly CELL_NEIGHBOR_BOTTOM_SIDE=4
  static readonly CELL_NEIGHBOR_BOTTOM_LEFT_CORNER=7
  static readonly CELL_NEIGHBOR_LEFT_SIDE=8
  static readonly CELL_NEIGHBOR_TOP_LEFT_CORNER=11
  static readonly CELL_NEIGHBOR_TOP_SIDE=12
  static readonly CELL_NEIGHBOR_TOP_RIGHT_CORNER=15
  readonly tile_shape=0
  readonly tile_layout:number
  readonly tile_offset_axis:number
  #size:Vector2i
  readonly uv_clipping:boolean
  animated=false
  readonly #ids:number[]=[]
  readonly #sources=new Map<number,TileSetSource>()
  readonly #physics:readonly Pair[]
  readonly #priorities?:readonly number[]
  readonly #custom:readonly CustomLayer[]
  readonly #terrains:readonly TileTerrain[]
  #next?:number
  drawReach=0
  constructor(spec?:SetSpec,textures:readonly (Texture|TileSetSource)[]=[],path='',private readonly patterns:TileMapPattern[]=[]){
    super(path)
    this.#size=new Vector2i(...(spec?.size??[16,16] as const))
    this.uv_clipping=spec?.clip??false
    this.tile_layout=spec?.layout??0
    this.tile_offset_axis=spec?.axis??0
    this.#next=spec?.next
    this.#physics=spec?.physics??[]
    this.#priorities=spec?.priorities
    this.#custom=spec?.custom??[]
    this.#terrains=spec?.terrains??[]
    if(spec)for(const [i,source] of spec.sources.entries()){
      this.#ids.push(source.id)
      const input=textures[i]
      if((typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)&&input instanceof TileSetSource){
        this.#sources.set(source.id,input)
        this.#watch(input)
        continue
      }
      const atlas=new TileSetAtlasSource(source as Atlas,input as Texture,this.uv_clipping,this.#custom)
      if(atlas.animated)this.animated=true
      this.#sources.set(source.id,atlas)
      if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#watch(atlas)
      this.drawReach=Math.max(this.drawReach,atlas.drawReach)
    }
  }
  get tile_size(){return this.#size}
  set tile_size(v:Vector2i){
    if((typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)&&v.x>=1&&v.y>=1){this.#size=v;this.emit_changed()}
  }
  set_tile_size(v:Vector2i){this.tile_size=v}
  get_tile_size(){return this.tile_size}
  get_tile_shape(){return this.tile_shape}
  get_tile_layout(){return this.tile_layout}
  get_tile_offset_axis(){return this.tile_offset_axis}
  get_next_source_id(){
    if(this.#next!==undefined)return this.#next
    let id=0
    while(this.#sources.has(id))id++
    return id
  }
  is_uv_clipping(){return this.uv_clipping}
  get_source_count(){return this.#ids.length}
  get_source_id(i:number){return this.#ids[i]??-1}
  has_source(id:number){return this.#sources.has(id)}
  get_source(id:number){return this.#sources.get(id)??null}
  #forward=()=>this.emit_changed()
  #watch(source:TileSetSource){
    if(typeof GDMINI_TILE_SCENES!=='undefined'&&!GDMINI_TILE_SCENES)return
    const previous=source[sourceOwner]
    if(previous&&previous!==this){
      for(const [id,entry] of previous.#sources)if(entry===source)previous.remove_source(id)
    }
    source[sourceOwner]=this
    source.changed.connect(this.#forward)
  }
  #reindex(){
    if(typeof GDMINI_TILE_SCENES!=='undefined'&&!GDMINI_TILE_SCENES)return
    this.#ids.sort((a,b)=>a-b)
    this.#next??=0
    while(this.#sources.has(this.#next))this.#next++
    this.animated=false
    this.drawReach=0
    for(const source of this.#sources.values())if(source instanceof TileSetAtlasSource){
      if(source.animated)this.animated=true
      this.drawReach=Math.max(this.drawReach,source.drawReach)
    }
    this.emit_changed()
  }
  add_source(source:TileSetSource,id=-1){
    if((typeof GDMINI_TILE_SCENES!=='undefined'&&!GDMINI_TILE_SCENES)||!source||source[sourceOwner]===this)return -1
    if(id===-1)id=this.get_next_source_id()
    if(!Number.isInteger(id)||id<0||id>32767||this.has_source(id))return -1
    this.#watch(source)
    this.#sources.set(id,source)
    this.#ids.push(id)
    this.#reindex()
    return id
  }
  remove_source(id:number){
    if(typeof GDMINI_TILE_SCENES!=='undefined'&&!GDMINI_TILE_SCENES)return
    const source=this.#sources.get(id)
    if(!source)return
    source.changed.disconnect(this.#forward)
    source[sourceOwner]=undefined
    this.#sources.delete(id)
    this.#ids.splice(this.#ids.indexOf(id),1)
    this.#reindex()
  }
  set_source_id(id:number,next:number){
    if((typeof GDMINI_TILE_SCENES!=='undefined'&&!GDMINI_TILE_SCENES)||!Number.isInteger(next)||next<0||next>32767||this.has_source(next))return
    const source=this.#sources.get(id)
    if(!source)return
    this.#sources.delete(id)
    this.#sources.set(next,source)
    this.#ids[this.#ids.indexOf(id)]=next
    this.#reindex()
  }
  get_physics_layers_count(){return this.#physics.length}
  get_physics_layer_collision_layer(i:number){return this.#physics[i]?.[0]??0}
  get_physics_layer_collision_mask(i:number){return this.#physics[i]?.[1]??0}
  get_physics_layer_collision_priority(i:number){return this.#priorities?.[i]??1}
  get_custom_data_layers_count(){return this.#custom.length}
  get_custom_data_layer_name(i:number){return this.#custom[i]?.[0]??''}
  get_custom_data_layer_type(i:number){return this.#custom[i]?.[1]??0}
  get_custom_data_layer_by_name(name:string){return this.#custom.findIndex(([key])=>key===name)}
  has_custom_data_layer_by_name(name:string){return this.get_custom_data_layer_by_name(name)>=0}
  get_terrain_sets_count(){return this.#terrains.length}
  get_terrain_set_mode(index:number){return this.#terrains[index]?.mode??0}
  get_terrains_count(index:number){return this.#terrains[index]?.items.length??0}
  get_terrain_name(index:number,terrain:number){return this.#terrains[index]?.items[terrain]?.name??''}
  get_terrain_color(index:number,terrain:number){
    const value=this.#terrains[index]?.items[terrain]?.color
    return value?new Color(...value):new Color()
  }
  get_patterns_count(){return this.patterns.length}
  get_pattern(index=-1){return this.patterns[index<0?this.patterns.length+index:index]??null}
  add_pattern(pattern:TileMapPattern,index=-1){
    if(index===-1)index=this.patterns.length
    if(index<0||index>this.patterns.length)throw RangeError('Invalid tile pattern index')
    this.patterns.splice(index,0,pattern)
    return index
  }
  remove_pattern(index:number){
    if(index<0||index>=this.patterns.length)throw RangeError('Invalid tile pattern index')
    this.patterns.splice(index,1)
  }
}
