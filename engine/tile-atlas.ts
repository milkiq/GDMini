import {GDObject} from './object.js'
import {Resource} from './resource.js'
import type {Texture} from './ports.js'
import {Vector2i, Rect2i, Color} from './value.js'

// Only the low twelve bits address an alternative. Godot stores the three
// cell transforms in the same field, independently of the tile's own flags.
export const H=4096,V=8192,T=16384
export const none=new Vector2i(-1,-1)
export function key(p:Vector2i){return p.x+','+p.y}
type Pair=readonly [number,number]
type Rect=readonly [number,number,number,number,number] // x,y,w,h,physics layer index
type Alternative={
  id:number;flags?:number;origin?:Pair;color?:readonly [number,number,number,number]
  z?:number;rects?:readonly Rect[]
}
type Atlas={
  id:number;margins:Pair;separation:Pair;region:Pair;padding:boolean
  tiles:readonly {coords:Pair;span:Pair;alternatives:readonly Alternative[]}[]
}
type SetSpec={size:Pair;clip:boolean;physics:readonly Pair[];sources:readonly Atlas[]}
type Entry={coords:Vector2i;span:Vector2i;ids:number[];variants:Map<number,TileData>}
const white=new Color(1,1,1,1)

export class TileData extends GDObject {
  readonly texture_origin:Vector2i
  readonly modulate:Color
  readonly flip_h:boolean
  readonly flip_v:boolean
  readonly transpose:boolean
  readonly z_index:number
  readonly rectangles:readonly Rect[]
  constructor(alt:Alternative={id:0},readonly region?:Texture){
    super()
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
  readonly margins:Vector2i
  readonly separation:Vector2i
  readonly texture_region_size:Vector2i
  readonly use_texture_padding:boolean
  readonly drawReach:number=0
  constructor(spec?:Atlas,readonly texture:Texture|null=null,clip=false){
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
      this.entries.set(key(coords),{coords,span,ids,variants})
      this.coords.push(coords)
      const {position:p,size:s}=this.get_tile_texture_region(coords)
      if(p.x<0||p.y<0||s.x<=0||s.y<=0||p.x+s.x>texture.width||p.y+s.y>texture.height)
        throw RangeError('Tile outside source texture')
      // One texture allocation per atlas in the renderer. Edges of each
      // padded region use duplicated edge texels via sampler clamping.
      const region:Texture={asset:texture.asset,width:s.x,height:s.y,
        source:[p.x,p.y,s.x,s.y],filterClip:clip||this.use_texture_padding}
      for(const alt of tile.alternatives){
        ids.push(alt.id)
        const data=new TileData(alt,region)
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
    for(const {coords:c,span:s} of this.entries.values())
      if(p.x>=c.x&&p.y>=c.y&&p.x<c.x+s.x&&p.y<c.y+s.y)return c
    return none
  }
  get_tile_size_in_atlas(p:Vector2i){return this.entries.get(key(p))?.span??new Vector2i()}
  get_tile_texture_region(p:Vector2i,frame=0){
    if(frame!==0)throw RangeError('Only static atlas tiles are supported')
    const tile=this.entries.get(key(p))
    if(!tile)return new Rect2i()
    const m=this.margins,s=this.separation,r=this.texture_region_size
    const x=r.x+s.x,y=r.y+s.y
    return new Rect2i(new Vector2i(m.x+p.x*x,m.y+p.y*y),
      new Vector2i(tile.span.x*x-s.x,tile.span.y*y-s.y))
  }
  get_tile_data(p:Vector2i,id:number){
    if(id<0||id>=32768)return null
    return this.entries.get(key(p))?.variants.get(id&4095)??null
  }
}

export class TileSet extends Resource {
  readonly tile_size:Vector2i
  readonly uv_clipping:boolean
  readonly #ids:number[]=[]
  readonly #sources=new Map<number,TileSetAtlasSource>()
  readonly #physics:readonly Pair[]
  readonly drawReach:number=0
  constructor(spec?:SetSpec,textures:readonly Texture[]=[],path=''){
    super(path)
    this.tile_size=new Vector2i(...(spec?.size??[16,16] as const))
    this.uv_clipping=spec?.clip??false
    this.#physics=spec?.physics??[]
    if(spec)for(const [i,source] of spec.sources.entries()){
      this.#ids.push(source.id)
      const atlas=new TileSetAtlasSource(source,textures[i],this.uv_clipping)
      this.#sources.set(source.id,atlas)
      this.drawReach=Math.max(this.drawReach,atlas.drawReach)
    }
  }
  get_tile_size(){return this.tile_size}
  is_uv_clipping(){return this.uv_clipping}
  get_source_count(){return this.#ids.length}
  get_source_id(i:number){return this.#ids[i]??-1}
  has_source(id:number){return this.#sources.has(id)}
  get_source(id:number){return this.#sources.get(id)??null}
  get_physics_layers_count(){return this.#physics.length}
  get_physics_layer_collision_layer(i:number){return this.#physics[i]?.[0]??0}
  get_physics_layer_collision_mask(i:number){return this.#physics[i]?.[1]??0}
}
