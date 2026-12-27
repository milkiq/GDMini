import {GDObject} from './object.js'
import {Vector2,Vector2i,Rect2,Rect2i,Color,markPacked} from './value.js'

export type CustomLayer=readonly [name:string,type:number]
export type TileTerrain={mode:number,items:readonly {name:string;color:readonly [number,number,number,number]}[]}
export type TileOutline={
  layer:number;points:readonly (readonly [number,number])[];margin?:number;oneWay?:boolean;pieces?:readonly (readonly number[])[]
}
export type TileMetadata={
  y?:number;probability?:number;custom?:readonly unknown[]
  terrainSet?:number;terrain?:number;peers?:readonly (readonly [number,number])[]
  outlines?:readonly TileOutline[]
  motion?:readonly (readonly [number,number,number,number])[]
}

function decode(value:unknown):unknown{
  if(!Array.isArray(value))return value
  const [type,contents]=value
  if(type===28)return contents.map(decode)
  if(type===27)return new Map(contents.map(([k,v]:[unknown,unknown])=>[k,decode(v)]))
  const [x,y,w,h]=contents
  switch(type){
    case 5:return new Vector2(x,y)
    case 6:return new Vector2i(x,y)
    case 7:return new Rect2(new Vector2(x,y),new Vector2(w,h))
    case 8:return new Rect2i(new Vector2i(x,y),new Vector2i(w,h))
    case 20:return new Color(x,y,w,h)
    default:throw TypeError('Invalid custom tile data')
  }
}

export class TileDetails extends GDObject {
  readonly y_sort_origin:number
  readonly probability:number
  readonly terrain_set:number
  readonly terrain:number
  readonly #values:unknown[]
  readonly #custom:readonly CustomLayer[]
  readonly #peers:Map<number,number>
  readonly outlines:readonly TileOutline[]
  readonly #motion:TileMetadata['motion']
  constructor(data:TileMetadata,custom:readonly CustomLayer[]){
    super()
    this.y_sort_origin=data.y??0
    this.probability=data.probability??1
    this.terrain_set=data.terrainSet??-1
    this.terrain=data.terrain??-1
    this.#peers=new Map(data.peers)
    this.#custom=custom
    this.#values=custom.map((_,i)=>decode(data.custom?.[i]))
    this.outlines=data.outlines??[]
    this.#motion=data.motion
  }
  get_y_sort_origin(){return this.y_sort_origin}
  get_probability(){return this.probability}
  get_terrain_set(){return this.terrain_set}
  get_terrain(){return this.terrain}
  get_terrain_peering_bit(bit:number){return this.#peers.get(bit)??-1}
  is_valid_terrain_peering_bit(bit:number){return this.#peers.has(bit)}
  has_custom_data(name:string){return this.#custom.some(([key])=>key===name)}
  get_custom_data(name:string){return this.get_custom_data_by_layer_id(this.#custom.findIndex(([key])=>key===name))}
  get_custom_data_by_layer_id(index:number){return this.#values[index]??null}
  get_collision_polygons_count(layer:number){return this.outlines.filter(p=>p.layer===layer).length}
  get_collision_polygon_points(layer:number,index:number){
    const polygon=this.outlines.filter(p=>p.layer===layer)[index]
    return markPacked(polygon?.points.map(p=>new Vector2(...p))??[],35)
  }
  is_collision_polygon_one_way(layer:number,index:number){
    return this.outlines.filter(p=>p.layer===layer)[index]?.oneWay??false
  }
  get_collision_polygon_one_way_margin(layer:number,index:number){
    return this.outlines.filter(p=>p.layer===layer)[index]?.margin??1
  }
  get_constant_linear_velocity(layer:number){
    const value=this.#motion?.find(row=>row[0]===layer)
    return value?new Vector2(value[1],value[2]):new Vector2()
  }
  get_constant_angular_velocity(layer:number){return this.#motion?.find(row=>row[0]===layer)?.[3]??0}
}
