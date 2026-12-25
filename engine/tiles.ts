import {Node2D} from './canvas.js'
import {Signal} from './object.js'
import type {Affine, DrawCommand} from './ports.js'
import {Vector2,Vector2i,Rect2i,type Color} from './value.js'
import {TileSet,TileData,H,V,T,none,key} from './tile-atlas.js'
export {TileSet,TileSetSource,TileSetAtlasSource,TileData} from './tile-atlas.js'

type Cell={p:Vector2i;source:number;uv:Vector2i;alt:number}
type Stamp={x:number;y:number;w:number;h:number;offset:Vector2;transpose:boolean;
  flipH:boolean;flipV:boolean;data:TileData;tint?:Color}
type Quadrant={x:number;y:number;members:Map<string,Cell>;stamps?:Stamp[]}
type Collision={x:number;y:number;width:number;height:number;layer:number;mask:number}
// Shared snapshots are inputs to the physics index. Keep identity stable
// between edits, including repeated queries of a disabled or empty layer.
const empty:Collision[]=[]
Object.freeze(empty)
type Runs={runs:readonly number[]}
const f=Math.fround
const invalid=(p:Vector2i)=>p.x===-1&&p.y===-1
const index=(n:number)=>Number.isInteger(n)&&n>=0&&n<=32767
const grid=(value:number,pitch:number)=>Math.floor(f(f(value/pitch)+f(.00005)))

function centre(p:Vector2i,s:Vector2i){
  return new Vector2(f(f(p.x)+.5)*s.x,f(f(p.y)+.5)*s.y)
}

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
  readonly changed=new Signal(this)
  #set:TileSet|null=null
  #enabled=true
  #collision=true
  #side=16
  // Map insertion order is script-visible. Rendering has its own ordering
  // and is rebuilt only for the quadrants affected by edits.
  readonly #cells=new Map<string,Cell>()
  readonly #quadrants=new Map<string,Quadrant>()
  #order?:Quadrant[]
  #bounds?:Rect2i
  #colliders?:Collision[]

  get enabled(){return this.#enabled}
  set enabled(value:boolean){if(this.#enabled!==value){this.#enabled=value;this.changed.emit()}}
  is_enabled(){return this.enabled}
  set_enabled(v:boolean){this.enabled=v}
  get collision_enabled(){return this.#collision}
  set collision_enabled(value:boolean){if(this.#collision!==value){this.#collision=value;this.changed.emit()}}
  is_collision_enabled(){return this.collision_enabled}
  set_collision_enabled(v:boolean){this.collision_enabled=v}
  get tile_set(){return this.#set}
  set tile_set(value:TileSet|null){
    if(value===this.#set)return
    if(value)for(const cell of this.#cells.values())this.#resolve(cell,value)
    this.#set=value
    this.#colliders=undefined
    for(const q of this.#quadrants.values())q.stamps=undefined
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
    for(const [id,c] of this.#cells)this.#edit(id,c.p,c)
    this.changed.emit()
  }
  get_rendering_quadrant_size(){return this.rendering_quadrant_size}
  set_rendering_quadrant_size(v:number){this.rendering_quadrant_size=v}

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
    if(!q.members.size){this.#quadrants.delete(k);this.#order=undefined}
    q.stamps=undefined
    this.#bounds=undefined
    this.#colliders=undefined
  }
  #resolve(c:Cell,set:TileSet){
    const data=set.get_source(c.source)?.get_tile_data(c.uv,c.alt)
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
  }
  erase_cell(p:Vector2i){
    const id=key(p)
    if(this.#cells.delete(id))this.#edit(id,p)
  }
  clear(){
    this.#cells.clear()
    this.#quadrants.clear()
    this.#order=undefined
    this.#bounds=undefined
    this.#colliders=undefined
  }
  get_cell_source_id(p:Vector2i){return this.#cells.get(key(p))?.source??-1}
  get_cell_atlas_coords(p:Vector2i){return this.#cells.get(key(p))?.uv??none}
  get_cell_alternative_tile(p:Vector2i){return this.#cells.get(key(p))?.alt??-1}
  get_cell_tile_data(p:Vector2i){
    const cell=this.#cells.get(key(p))
    return cell&&this.#set?this.#resolve(cell,this.#set):null
  }
  is_cell_flipped_h(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&H)}
  is_cell_flipped_v(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&V)}
  is_cell_transposed(p:Vector2i){return !!(this.get_cell_alternative_tile(p)&T)}
  get_used_cells(){return Array.from(this.#cells.values(),c=>c.p)}
  get_used_cells_by_id(source=-1,uv=none,alt=-1){
    const result:Vector2i[]=[]
    for(const c of this.#cells.values()){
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
    for(const {p} of this.#cells.values()){
      x=Math.min(x,p.x);y=Math.min(y,p.y)
      right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
    }
    return this.#bounds=this.#cells.size?
      new Rect2i(new Vector2i(x,y),new Vector2i(right-x+1,bottom-y+1)):new Rect2i()
  }
  local_to_map(p:Vector2){
    const s=this.#set?.tile_size
    return s?new Vector2i(grid(p.x,s.x),grid(p.y,s.y)):new Vector2i()
  }
  map_to_local(p:Vector2i){return this.#set?centre(p,this.#set.tile_size):new Vector2()}

  get tile_map_data(){return this.get_tile_map_data_as_array()}
  set tile_map_data(input:Uint8Array|Runs){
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
    if(!this.#cells.size)return new Uint8Array()
    const bytes=new Uint8Array(2+12*this.#cells.size),v=new DataView(bytes.buffer)
    let i=2
    for(const {p,source,uv,alt} of this.#cells.values()){
      v.setInt16(i,p.x,true);v.setInt16(i+2,p.y,true)
      v.setUint16(i+4,source,true);v.setUint16(i+6,uv.x,true)
      v.setUint16(i+8,uv.y,true);v.setUint16(i+10,alt,true)
      i+=12
    }
    return bytes
  }
  set_tile_map_data_from_array(input:Uint8Array){
    if(!input.length){this.clear();return}
    const view=new DataView(input.buffer,input.byteOffset,input.byteLength)
    if(input.length<2||(input.length-2)%12!==0||view.getUint16(0,true)!==0)
      throw RangeError('Unsupported or malformed TileMapLayer data')
    this.clear()
    for(let i=2;i<input.length;i+=12){
      const p=new Vector2i(view.getInt16(i,true),view.getInt16(i+2,true))
      const uv=new Vector2i(view.getUint16(i+6,true),view.getUint16(i+8,true))
      this.set_cell(p,view.getUint16(i+4,true),uv,view.getUint16(i+10,true))
    }
  }

  staticRectangles():Collision[]{
    const set=this.#set
    if(!this.#enabled||!this.#collision||!set?.get_physics_layers_count())return empty
    if(this.#colliders)return this.#colliders
    const result:Collision[]=[]
    for(const cell of this.#cells.values()){
      const data=this.#resolve(cell,set)
      if(!data.rectangles.length)continue
      const p=this.map_to_local(cell.p)
      for(const rect of data.rectangles){
        let [x,y,w,h,layer]=rect
        // Physics data is already expressed around the tile origin. Texture
        // offset and the authored visual orientation do not move a shape.
        if(cell.alt&T){[x,y,w,h]=[y,x,h,w]}
        if(cell.alt&H)x=-x-w
        if(cell.alt&V)y=-y-h
        result.push({x:f(p.x+x),y:f(p.y+y),width:w,height:h,
          layer:set.get_physics_layer_collision_layer(layer),mask:set.get_physics_layer_collision_mask(layer)})
      }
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
      q.stamps??=Array.from(q.members.values()).sort((a,b)=>a.p.x-b.p.x||a.p.y-b.p.y)
        .map(c=>stamp(c,this.#resolve(c,set),set.tile_size))
      for(const s of q.stamps){
        if(!visible(m,view,s.x,s.y,s.w,s.h))continue
        const {z_index:z,region}=s.data
        out.push({kind:'image',transform:s.transpose?(transposed??=[m[2],m[3],m[0],m[1],m[4],m[5]]):m,texture:region!,
          offset:s.offset,flipH:s.flipH,flipV:s.flipV,z,tint:s.tint})
      }
    }
  }
}
