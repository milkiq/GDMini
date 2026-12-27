import {Resource} from './resource.js'
import {Vector2i} from './value.js'

const none=new Vector2i(-1,-1)
type Entry={coords:Vector2i;source:number;atlas:Vector2i;alternative:number}
function key(p:Vector2i){return p.x+','+p.y}

// A selected empty cell is significant. Pasting it erases a cell, whereas
// coordinates absent from the pattern leave the destination untouched.
export class TileMapPattern extends Resource {
  #cells=new Map<string,Entry>()
  #size=new Vector2i()
  constructor(spec?:{size:[number,number];cells:number[]},path=''){
    super(path)
    if(spec){
      const {cells}=spec
      for(let i=0;i<cells.length;i+=6){
        this.set_cell(new Vector2i(cells[i],cells[i+1]),cells[i+2],new Vector2i(cells[i+3],cells[i+4]),cells[i+5])
      }
      this.set_size(new Vector2i(...spec.size))
    }
  }
  #expand(p:Vector2i){this.#size=new Vector2i(Math.max(this.#size.x,p.x+1),Math.max(this.#size.y,p.y+1))}
  set_cell(coords:Vector2i,source=-1,atlas=none,alternative=-1){
    if(coords.x<0||coords.y<0)throw RangeError('TileMapPattern coordinates must be nonnegative')
    this.#cells.set(key(coords),{coords,source,atlas,alternative})
    this.#expand(coords)
  }
  has_cell(coords:Vector2i){return this.#cells.has(key(coords))}
  remove_cell(coords:Vector2i,update_size:boolean){
    if(!this.#cells.delete(key(coords))||!update_size)return
    this.#size=new Vector2i()
    for(const item of this.#cells.values())this.#expand(item.coords)
  }
  get_cell_source_id(coords:Vector2i){return this.#cells.get(key(coords))?.source??-1}
  get_cell_atlas_coords(coords:Vector2i){return this.#cells.get(key(coords))?.atlas??none}
  get_cell_alternative_tile(coords:Vector2i){return this.#cells.get(key(coords))?.alternative??-1}
  get_used_cells(){return Array.from(this.#cells.values(),item=>item.coords)}
  get_size(){return this.#size}
  set_size(size:Vector2i){
    if(size.x<0||size.y<0||size.x<this.#size.x||size.y<this.#size.y)throw RangeError('Cannot shrink a tile pattern')
    this.#size=size
  }
  is_empty(){return this.#cells.size===0}
}

export function neighborCell(p:Vector2i,direction:number){
  switch(direction){
    case 0:return new Vector2i(p.x+1,p.y)
    case 3:return new Vector2i(p.x+1,p.y+1)
    case 4:return new Vector2i(p.x,p.y+1)
    case 7:return new Vector2i(p.x-1,p.y+1)
    case 8:return new Vector2i(p.x-1,p.y)
    case 11:return new Vector2i(p.x-1,p.y-1)
    case 12:return new Vector2i(p.x,p.y-1)
    case 15:return new Vector2i(p.x+1,p.y-1)
    default:throw RangeError('Invalid square-grid CellNeighbor')
  }
}
