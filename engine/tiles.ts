import {Node2D,observeTransform} from './canvas.js'
import {entered,leaving} from './tree.js'
import {Signal} from './object.js'
import type {Affine, DrawCommand} from './ports.js'
import {Vector2,Vector2i,Rect2i,markPacked,type Color} from './value.js'
import {TileSet,TileData,H,V,T,none,key,cellAt,centre,type TileSetAtlasSource} from './tile-atlas.js'
import {TileSceneInstances,TileSetScenesCollectionSource} from './tile-scenes.js'
import {TileMapPattern,neighborCell} from './tile-pattern.js'
import {tileClock} from './tile-animation.js'
import {issueRID} from './variants.js'
import type {TileOutline} from './tile-details.js'
import type {TileSurface} from './tile-surface.js'
export {TileSet,TileSetSource,TileSetAtlasSource,TileData} from './tile-atlas.js'
export {TileMapPattern} from './tile-pattern.js'
export {TileSetScenesCollectionSource} from './tile-scenes.js'

declare const GDMINI_TILE_ANIMATION:boolean
declare const GDMINI_TILE_PATTERNS:boolean
declare const GDMINI_TILE_POLYGONS:boolean
declare const GDMINI_TILE_BODIES:boolean
declare const GDMINI_TILE_SURFACES:boolean
declare const GDMINI_TILE_SCENES:boolean

type Cell={p:Vector2i;source:number;uv:Vector2i;alt:number}
type Stamp={x:number;y:number;w:number;h:number;offset:Vector2;transpose:boolean;
  flipH:boolean;flipV:boolean;data:TileData;tint?:Color}
type Quadrant={x:number;y:number;members:Map<string,Cell>;stamps?:Stamp[]}
type Collision={x:number;y:number;width:number;height:number;layer:number;mask:number;points?:Vector2[];rid?:object;surface?:TileSurface}
// Shared snapshots are inputs to the physics index. Keep identity stable
// between edits, including repeated queries of a disabled or empty layer.
const empty:Collision[]=[]
Object.freeze(empty)
type Runs={runs:readonly number[]}
const f=Math.fround
const invalid=(p:Vector2i)=>p.x===-1&&p.y===-1
const index=(n:number)=>Number.isInteger(n)&&n>=0&&n<=32767

// TileData orientation is applied first, the texture origin is subtracted,
// then the cell's own transpose and flips are applied around its centre.
function stamp(cell:Cell,data:TileData,size:Vector2i):Stamp{
  const image=data.region!,origin=data.texture_origin,p=centre(cell.p,size)
  const h=!!(cell.alt&H),v=!!(cell.alt&V),t=!!(cell.alt&T)
  const transpose=t!==data.transpose
  const fh=h!==(t?data.flip_v:data.flip_h),fv=v!==(t?data.flip_h:data.flip_v)
  const width=transpose?image.height:image.width,height=transpose?image.width:image.height
  const x=p.x-width/2+(h?1:-1)*(t?origin.y:origin.x)
  const y=p.y-height/2+(v?1:-1)*(t?origin.x:origin.y)
  // The common image command already has both UV flips. Swapping the affine
  // columns handles transpose without a tile-specific branch in either host.
  const c=data.modulate
  return {x,y,w:width,h:height,transpose,data,
    offset:transpose?new Vector2(y,x):new Vector2(x,y),
    flipH:transpose?fv:fh,flipV:transpose?fh:fv,
    tint:c.r===1&&c.g===1&&c.b===1&&c.a===1?undefined:c}
}

function visible(m:Affine,view:Vector2|undefined,x:number,y:number,w:number,h:number){
  if(!view)return true
  const a=m[0]*w,b=m[1]*w,c=m[2]*h,d=m[3]*h
  const u=m[0]*x+m[2]*y+m[4],v=m[1]*x+m[3]*y+m[5]
  return u+Math.max(0,a)+Math.max(0,c)>0&&v+Math.max(0,b)+Math.max(0,d)>0&&
    u+Math.min(0,a)+Math.min(0,c)<view.x&&v+Math.min(0,b)+Math.min(0,d)<view.y
}

export class TileMapLayer extends Node2D {
  constructor(){super();observeTransform(this)}
  readonly changed=new Signal(this)
  #set:TileSet|null=null
  #enabled=true
  #collision=true
  #side=16
  #physicsSide=16
  #clock?:{elapsed:number}
  #bodies=new Map<string,object>()
  #coords=new Map<object,Vector2i>()
  // Map insertion order is script-visible. Rendering has its own ordering
  // and is rebuilt only for the quadrants affected by edits.
  readonly #cells=new Map<string,Cell>()
  #pending?:Set<string>
  readonly #quadrants=new Map<string,Quadrant>()
  #order?:Quadrant[]
  #bounds?:Rect2i
  #colliders?:Collision[]
  #scenes?:TileSceneInstances

  override [entered](){
    super[entered]()
    this.#syncClock()
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES){
      this.#scenes??=new TileSceneInstances(this,this.#cells)
      this.#set?.changed.connect(this.#sourceChanged)
      this.#scenes.request()
    }
    if(this.#pending)this.#flushLater(this.#pending)
  }
  override [leaving](){
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES){
      this.#set?.changed.disconnect(this.#sourceChanged)
      this.#scenes?.flush(true)
    }
    super[leaving]()
  }
  #syncClock(){
    if(typeof GDMINI_TILE_ANIMATION==='undefined'||GDMINI_TILE_ANIMATION)
      this.#clock=this.#set?.animated&&this.is_inside_tree()?tileClock(this.get_tree()):undefined
  }

  get enabled(){return this.#enabled}
  set enabled(value:boolean){
    if(this.#enabled===value)return
    this.#enabled=value
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.request(undefined,false)
    this.changed.emit()
  }
  is_enabled(){return this.enabled}
  set_enabled(v:boolean){this.enabled=v}
  get collision_enabled(){return this.#collision}
  set collision_enabled(value:boolean){if(this.#collision!==value){this.#collision=value;this.changed.emit()}}
  is_collision_enabled(){return this.collision_enabled}
  set_collision_enabled(v:boolean){this.collision_enabled=v}
  get tile_set(){return this.#set}
  set tile_set(value:TileSet|null){
    if(value===this.#set)return
    if(value)for(const cell of this.#used())this.#resolve(cell,value)
    if((typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)&&this.is_inside_tree()){
      this.#set?.changed.disconnect(this.#sourceChanged)
      value?.changed.connect(this.#sourceChanged)
    }
    this.#set=value
    this.#sourceChanged()
  }
  #sourceChanged=()=>{
    this.#syncClock()
    this.#bodies.clear();this.#coords.clear()
    this.#colliders=undefined
    for(const q of this.#quadrants.values())q.stamps=undefined
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.request()
    this.changed.emit()
  }
  get_tile_set(){return this.tile_set}
  set_tile_set(v:TileSet|null){this.tile_set=v}
  get rendering_quadrant_size(){return this.#side}
  set rendering_quadrant_size(size:number){
    if(!Number.isInteger(size)||size<=0)throw RangeError('Quadrant size must be a positive integer')
    if(size===this.#side)return
    this.#side=size
    this.#quadrants.clear()
    this.#order=undefined
    for(const [id,c] of this.#cells)if(c.source!==-1)this.#edit(id,c.p,c)
    this.changed.emit()
  }
  get_rendering_quadrant_size(){return this.rendering_quadrant_size}
  set_rendering_quadrant_size(v:number){this.rendering_quadrant_size=v}
  get physics_quadrant_size(){return this.#physicsSide}
  set physics_quadrant_size(value:number){
    if(!Number.isInteger(value)||value<1)throw RangeError('Invalid physics quadrant size')
    if(value===this.#physicsSide)return
    this.#physicsSide=value
    this.#colliders=undefined
    this.#bodies.clear();this.#coords.clear()
    this.changed.emit()
  }
  get_physics_quadrant_size(){return this.physics_quadrant_size}
  set_physics_quadrant_size(value:number){this.physics_quadrant_size=value}

  #edit(id:string,p:Vector2i,c?:Cell){
    const x=Math.floor(p.x/this.#side),y=Math.floor(p.y/this.#side),k=x+','+y
    let q=this.#quadrants.get(k)
    if(!q){
      q={x,y,members:new Map()}
      this.#quadrants.set(k,q)
      this.#order=undefined
    }
    if(c)q.members.set(id,c)
    else q.members.delete(id)
    if(c)this.#pending?.delete(id)
    if(!q.members.size){this.#quadrants.delete(k);this.#order=undefined}
    q.stamps=undefined
    this.#bounds=undefined
    this.#colliders=undefined
  }
  #resolve(c:Cell,set:TileSet,strict=true){
    const source=set.get_source(c.source)
    if((typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)&&source instanceof TileSetScenesCollectionSource)return null
    const data=(source as TileSetAtlasSource|null)?.get_tile_data(c.uv,c.alt)
    if((typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)&&!strict&&!data)return null
    if(!data)throw RangeError('Unknown cell '+key(c.p)+': source '+c.source+
      ', atlas '+key(c.uv)+', alternative '+(c.alt&4095))
    return data
  }
  set_cell(p:Vector2i,source=-1,uv=none,alt=0){
    if(source===-1||invalid(uv)||alt===-1){this.erase_cell(p);return}
    if(!index(source)||!index(uv.x)||!index(uv.y)||!index(alt))throw RangeError('Invalid tile index')
    const id=key(p),old=this.#cells.get(id)
    if(old&&old.source===source&&old.uv.x===uv.x&&old.uv.y===uv.y&&old.alt===alt)return
    const cell={p,source,uv,alt}
    if(this.#set)this.#resolve(cell,this.#set)
    this.#cells.set(id,cell)
    this.#edit(id,p,cell)
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.request(id)
  }
  erase_cell(p:Vector2i){
    const id=key(p),cell=this.#cells.get(id)
    if(!cell||cell.source===-1)return
    this.#markErased(id,cell)
    this.#edit(id,p)
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.request(id)
  }
  // Godot immediately removes an erased cell from get_used_cells(), but
  // keeps its slot (and insertion order on re-paint) until deferred update.
  // Track just the dirty keys to keep erasing one cell independent of map size.
  #markErased(id:string,cell:Cell){
    if(!this.#pending){
      this.#pending=new Set()
      if(this.is_inside_tree())this.#flushLater(this.#pending)
    }
    this.#pending.add(id)
    cell.source=cell.alt=-1
    cell.uv=none
  }
  *#used(){
    for(const c of this.#cells.values())if(c.source!==-1)yield c
  }
  #flush(){
    if(!this.#pending)return
    for(const id of this.#pending)this.#cells.delete(id)
    this.#pending=undefined
  }
  #flushLater(entries:Set<string>){
    this.get_tree().defer(()=>{if(this.#pending===entries)this.#flush()})
  }
  clear(){
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.request()
    for(const [id,c] of this.#cells)if(c.source!==-1)this.#markErased(id,c)
    this.#quadrants.clear()
    this.#order=undefined
    this.#bounds=undefined
    this.#colliders=undefined
    this.#bodies.clear();this.#coords.clear()
  }
  fix_invalid_tiles(){
    for(const {p,source,uv,alt} of this.#used())
      if(!this.#set?.get_source(source)?.has_alternative_tile(uv,alt))this.erase_cell(p)
  }
  update_internals(){
    this.#flush()
    this.staticRectangles()
    if(typeof GDMINI_TILE_SCENES==='undefined'||GDMINI_TILE_SCENES)this.#scenes?.flush()
  }
  notify_runtime_tile_data_update(){
    this.#colliders=undefined
    for(const q of this.#quadrants.values())q.stamps=undefined
  }
  get_cell_source_id(p:Vector2i){return this.#cells.get(key(p))?.source??-1}
  get_cell_atlas_coords(p:Vector2i){return this.#cells.get(key(p))?.uv??none}
  get_cell_alternative_tile(p:Vector2i){return this.#cells.get(key(p))?.alt??-1}
  get_cell_tile_data(p:Vector2i){
    const cell=this.#cells.get(key(p))
    return cell&&cell.source!==-1&&this.#set?this.#resolve(cell,this.#set,false):null
  }
  is_cell_flipped_h(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&H)}
  is_cell_flipped_v(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&V)}
  is_cell_transposed(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&T)}
  get_used_cells(){return Array.from(this.#used(),c=>c.p)}
  get_used_cells_by_id(source=-1,uv=none,alt=-1){
    const result:Vector2i[]=[]
    for(const c of this.#used()){
      if(source!==-1&&source!==c.source)continue
      if(!invalid(uv)&&(uv.x!==c.uv.x||uv.y!==c.uv.y))continue
      if(alt!==-1&&alt!==c.alt)continue
      result.push(c.p)
    }
    return result
  }
  get_used_rect(){
    if(this.#bounds)return this.#bounds
    let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
    for(const {p} of this.#used()){
      x=Math.min(x,p.x);y=Math.min(y,p.y)
      right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
    }
    return this.#bounds=x!==Infinity?
      new Rect2i(new Vector2i(x,y),new Vector2i(right-x+1,bottom-y+1)):new Rect2i()
  }
  local_to_map(p:Vector2){
    const s=this.#set?.tile_size
    return s?cellAt(p,s):new Vector2i()
  }
  map_to_local(p:Vector2i){return this.#set?centre(p,this.#set.tile_size):new Vector2()}
  get_surrounding_cells(p:Vector2i){return [0,4,8,12].map(side=>this.get_neighbor_cell(p,side))}
  get_neighbor_cell(p:Vector2i,side:number){
    if(typeof GDMINI_TILE_PATTERNS==='undefined'||GDMINI_TILE_PATTERNS)return neighborCell(p,side)
    throw Error('Tile neighbors not linked')
  }
  map_pattern(position:Vector2i,coords:Vector2i,_pattern:TileMapPattern){return position.plus(coords)}
  get_pattern(cells:Vector2i[]){
    if(typeof GDMINI_TILE_PATTERNS==='undefined'||GDMINI_TILE_PATTERNS){
      const pattern=new TileMapPattern()
      let x=Infinity,y=Infinity
      for(const p of cells){x=Math.min(x,p.x);y=Math.min(y,p.y)}
      for(const p of cells){
        const src=this.#cells.get(key(p))
        pattern.set_cell(new Vector2i(p.x-x,p.y-y),src?.source,src?.uv,src?.alt)
      }
      return pattern
    }
    throw Error('Tile patterns not linked')
  }
  set_pattern(position:Vector2i,pattern:TileMapPattern){
    for(const p of pattern.get_used_cells()){
      this.set_cell(position.plus(p),pattern.get_cell_source_id(p),pattern.get_cell_atlas_coords(p),pattern.get_cell_alternative_tile(p))
    }
  }

  get tile_map_data(){return this.get_tile_map_data_as_array()}
  set tile_map_data(input:Uint8Array|number[]|Runs){
    if(!('runs' in input)){this.set_tile_map_data_from_array(input);return}
    const {runs}=input
    this.clear()
    for(let i=0;i<runs.length;i+=7){
      const uv=new Vector2i(runs[i+4],runs[i+5])
      for(let j=0;j<runs[i+2];j++)
        this.set_cell(new Vector2i(runs[i]+j,runs[i+1]),runs[i+3],uv,runs[i+6])
    }
  }
  get_tile_map_data_as_array(){
    const count=this.#cells.size
    if(!count)return markPacked<number>([],29)
    const bytes=new Uint8Array(2+12*count),v=new DataView(bytes.buffer)
    let i=2
    for(const cell of this.#cells.values()){
      const {p}=cell
      v.setInt16(i,p.x,true);v.setInt16(i+2,p.y,true)
      v.setInt16(i+4,cell.source,true);v.setInt16(i+6,cell.uv.x,true)
      v.setInt16(i+8,cell.uv.y,true);v.setInt16(i+10,cell.alt,true)
      i+=12
    }
    return markPacked(Array.from(bytes),29)
  }
  set_tile_map_data_from_array(input:Uint8Array|number[]){
    if(!input.length){this.clear();return}
    if(Array.isArray(input))input=Uint8Array.from(input)
    const view=new DataView(input.buffer,input.byteOffset,input.byteLength)
    if(input.length<2||(input.length-2)%12!==0||view.getUint16(0,true)!==0)
      throw RangeError('Unsupported or malformed TileMapLayer data')
    this.clear()
    for(let i=2;i<input.length;i+=12){
      const p=new Vector2i(view.getInt16(i,true),view.getInt16(i+2,true))
      const uv=new Vector2i(view.getInt16(i+6,true),view.getInt16(i+8,true))
      this.set_cell(p,view.getInt16(i+4,true),uv,view.getInt16(i+10,true))
    }
  }

  has_body_rid(body:object|null){
    this.staticRectangles()
    return !!body&&this.#enabled&&this.#collision&&this.#coords.has(body)
  }
  get_coords_for_body_rid(body:object|null){
    return body&&this.has_body_rid(body)?this.#coords.get(body)!:new Vector2i()
  }
  #body(p:Vector2i,layer:number,used:Set<string>,surface?:TileSurface){
    const x=Math.floor(p.x/this.#physicsSide),y=Math.floor(p.y/this.#physicsSide)
    let id=x+','+y+','+layer
    if((typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES)&&surface){
      id+=','+[surface.linear.x,surface.linear.y,surface.angular,+surface.oneWay,surface.margin].join(',')
    }
    let rid=this.#bodies.get(id)
    if(!rid){
      rid=issueRID()
      this.#bodies.set(id,rid)
      this.#coords.set(rid,new Vector2i(x,y))
    }
    used.add(id)
    return rid
  }

  staticRectangles():Collision[]{
    const set=this.#set
    if(!this.#enabled||!this.#collision||!set?.get_physics_layers_count())return empty
    if(this.#colliders)return this.#colliders
    const result:Collision[]=[]
    const used=new Set<string>()
    const add=(cell:Cell,data:TileData,layer:number,x:number,y:number,width:number,height:number,
               points?:Vector2[],outline?:TileOutline)=>{
      const item:Collision={x,y,width,height,layer:set.get_physics_layer_collision_layer(layer),
        mask:set.get_physics_layer_collision_mask(layer)}
      if(points)item.points=points
      if(typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES){
        const linear=data.get_constant_linear_velocity(layer),angular=data.get_constant_angular_velocity(layer)
        const margin=outline?.margin??1,oneWay=outline?.oneWay??false
        if(oneWay||margin!==1||linear.x||linear.y||angular){
          const n=this.#physicsSide
          const corner=new Vector2i(Math.floor(cell.p.x/n)*n,Math.floor(cell.p.y/n)*n)
          item.surface={linear,angular,origin:this.map_to_local(corner),oneWay,margin}
        }
      }
      if(typeof GDMINI_TILE_BODIES==='undefined'||GDMINI_TILE_BODIES)item.rid=this.#body(cell.p,layer,used,item.surface)
      result.push(item)
    }
    for(const cell of this.#used()){
      const data=this.#resolve(cell,set,false)
      if(!data)continue
      if(!data.rectangles.length&&!((typeof GDMINI_TILE_POLYGONS==='undefined'||GDMINI_TILE_POLYGONS)&&data.outlines?.length))continue
      const p=this.map_to_local(cell.p)
      let contour=0
      for(const rect of data.rectangles){
        let [x,y,w,h,layer]=rect
        // Physics data is already expressed around the tile origin. Texture
        // offset and the authored visual orientation do not move a shape.
        if(cell.alt&T){[x,y,w,h]=[y,x,h,w]}
        if(cell.alt&H)x=-x-w
        if(cell.alt&V)y=-y-h
        let outline:TileOutline|undefined
        if(typeof GDMINI_TILE_SURFACES==='undefined'||GDMINI_TILE_SURFACES){
          while(data.outlines[contour]?.pieces)contour++
          outline=data.outlines[contour++]
        }
        add(cell,data,layer,f(p.x+x),f(p.y+y),w,h,undefined,outline)
      }
      if(typeof GDMINI_TILE_POLYGONS==='undefined'||GDMINI_TILE_POLYGONS){
        for(const poly of data.outlines)for(const part of poly.pieces??[]){
          let x=Infinity,y=Infinity,u=-Infinity,v=-Infinity
          const points=part.map(index=>{
            let [a,b]=poly.points[index]
            if(cell.alt&T)[a,b]=[b,a]
            const q=new Vector2(p.x+(cell.alt&H?-a:a),p.y+(cell.alt&V?-b:b))
            x=Math.min(x,q.x);y=Math.min(y,q.y);u=Math.max(u,q.x);v=Math.max(v,q.y)
            return q
          })
          if((!!(cell.alt&T)!==!!(cell.alt&H))!==!!(cell.alt&V))points.reverse()
          add(cell,data,poly.layer,x,y,u-x,v-y,points,poly)
        }
      }
    }
    if(typeof GDMINI_TILE_BODIES==='undefined'||GDMINI_TILE_BODIES){
      for(const [id,rid] of this.#bodies)if(!used.has(id)){this.#bodies.delete(id);this.#coords.delete(rid)}
    }
    return this.#colliders=result.length?result:empty
  }

  drawCommands(m:Affine,out:DrawCommand[]){
    const set=this.#set
    if(!set||!this.#enabled||!this.#cells.size)return
    const view=this.is_inside_tree()?this.get_tree().viewport?.size:undefined
    let transposed:Affine|undefined
    const w=this.#side*set.tile_size.x,h=this.#side*set.tile_size.y,r=set.drawReach
    this.#order??=Array.from(this.#quadrants.values()).sort((a,b)=>a.y-b.y||b.x-a.x)
    for(const q of this.#order){
      // Include overhanging multi-cell and offset textures in coarse bounds.
      if(!visible(m,view,q.x*w-r,q.y*h-r,w+r*2,h+r*2))continue
      if(!q.stamps){
        q.stamps=[]
        for(const c of Array.from(q.members.values()).sort((a,b)=>a.p.x-b.p.x||a.p.y-b.p.y)){
          const data=this.#resolve(c,set,false)
          if(data)q.stamps.push(stamp(c,data,set.tile_size))
        }
      }
      for(const s of q.stamps){
        if(!visible(m,view,s.x,s.y,s.w,s.h))continue
        const {z_index:z,region}=s.data
        const texture=(typeof GDMINI_TILE_ANIMATION==='undefined'||GDMINI_TILE_ANIMATION)&&s.data.animation?
          s.data.animation.textureAt(this.#clock?.elapsed??0):region!
        out.push({kind:'image',transform:s.transpose?(transposed??=[m[2],m[3],m[0],m[1],m[4],m[5]]):m,texture,
          offset:s.offset,flipH:s.flipH,flipV:s.flipV,z,tint:s.tint})
      }
    }
  }
}
