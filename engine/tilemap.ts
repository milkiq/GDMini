import {Node2D} from './canvas.js'
import {Signal} from './object.js'
import {tileMapOwner} from './tree.js'
import {Color,Rect2i,Vector2,Vector2i} from './value.js'
import {TileMapLayer} from './tiles.js'
import {cellAt,centre,none,type TileSet} from './tile-atlas.js'
import {neighborCell,type TileMapPattern} from './tile-pattern.js'

declare const GDMINI_TILE_PATTERNS:boolean

type Layer=TileMapLayer&{navigation_enabled:boolean;y_sort_origin:number}
type LayerSpec={
  name?:string;enabled?:boolean;modulate?:[number,number,number,number];z_index?:number
  navigation_enabled?:boolean;y_sort_origin?:number;runs?:readonly number[]
}

// Godot's deprecated node owns real front-internal TileMapLayers. Let the
// normal scene traversal handle their animation clocks, culling, Z and tint.
export class TileMap extends Node2D {
  readonly changed=new Signal(this)
  readonly #layers:Layer[]=[]
  #set:TileSet|null=null
  #side=16

  constructor(){
    super()
    this.#insert(0)
  }
  #insert(at:number){
    const layer:Layer=Object.assign(new TileMapLayer(),{navigation_enabled:true,y_sort_origin:0})
    layer.name='Layer'+at
    layer.tile_set=this.#set
    layer.use_parent_material=true
    Object.defineProperties(layer,{
      [tileMapOwner]:{value:this},
      self_modulate:{get:()=>this.self_modulate},
      light_mask:{get:()=>this.light_mask}
    })
    this.add_child(layer,true,1)
    if(at<this.#layers.length)this.move_child(layer,at)
    this.#layers.splice(at,0,layer)
    layer.changed.connect(()=>this.changed.emit())
    return layer
  }
  // Only the validated scene factory writes this table. Runs are in native
  // insertion order and the shared TileSet has already been resolved.
  set gdmini_tilemap(rows:readonly LayerSpec[]){
    for(const [i,row] of rows.entries()){
      const layer=this.#layers[i]??this.#insert(i)
      if(row.name!==undefined)layer.name=row.name
      if(row.enabled!==undefined)layer.enabled=row.enabled
      if(row.modulate)layer.modulate=new Color(...row.modulate)
      if(row.z_index!==undefined)layer.z_index=row.z_index
      if(row.navigation_enabled!==undefined)layer.navigation_enabled=row.navigation_enabled
      if(row.y_sort_origin!==undefined)layer.y_sort_origin=row.y_sort_origin
      if(row.runs)layer.tile_map_data={runs:row.runs}
    }
  }
  #layer(index:number){
    const count=this.#layers.length
    if(!Number.isInteger(index)||index< -count||index>=count)throw RangeError('Invalid TileMap layer '+index)
    return this.#layers[index<0?index+count:index]
  }
  get tile_set(){return this.#set}
  set tile_set(value:TileSet|null){
    if(this.#set===value)return
    // A mismatched atlas on a later layer must not leave a partially
    // replaced map. New scenes resolve their TileSet before filling cells.
    if(value)for(const layer of this.#layers)for(const p of layer.get_used_cells()){
      const src=value.get_source(layer.get_cell_source_id(p))
      if(!src?.has_alternative_tile(layer.get_cell_atlas_coords(p),layer.get_cell_alternative_tile(p)))
        throw RangeError('TileSet is missing a cell from '+layer.name+' at '+p.x+','+p.y)
    }
    this.#set=value
    for(const layer of this.#layers)layer.tile_set=value
  }
  get_tileset(){return this.tile_set}
  set_tileset(value:TileSet|null){this.tile_set=value}
  get rendering_quadrant_size(){return this.#side}
  set rendering_quadrant_size(size:number){
    if(!Number.isInteger(size)||size<1)throw RangeError('Invalid TileMap quadrant size')
    this.#side=size
    for(const layer of this.#layers)layer.rendering_quadrant_size=size
    this.changed.emit()
  }
  get_rendering_quadrant_size(){return this.rendering_quadrant_size}
  set_rendering_quadrant_size(size:number){this.rendering_quadrant_size=size}
  get collision_animatable(){return false}
  is_collision_animatable(){return this.collision_animatable}

  get_layers_count(){return this.#layers.length}
  add_layer(at:number){
    if(at<0)at+=this.#layers.length+1
    if(!Number.isInteger(at)||at<0||at>this.#layers.length)throw RangeError('Invalid TileMap insertion index')
    this.#insert(at)
    this.changed.emit()
  }
  move_layer(index:number,at:number){
    // The destination is a gap in the original order, before removal.
    if(index<0||!Number.isInteger(at)||at<0||at>this.#layers.length)throw RangeError('Invalid TileMap move')
    const layer=this.#layer(index)
    if(at>index)at--
    this.move_child(layer,at)
    this.#layers.splice(index,1)
    this.#layers.splice(at,0,layer)
    this.changed.emit()
  }
  remove_layer(index:number){
    if(index<0)throw RangeError('Invalid TileMap removal index')
    const layer=this.#layer(index)
    this.#layers.splice(index,1)
    this.remove_child(layer)
    if(this.is_inside_tree())layer.queue_free()
    else layer.free()
    this.changed.emit()
  }
  get_layer_name(i:number){return this.#layer(i).name}
  set_layer_name(i:number,name:string){
    const layer=this.#layer(i)
    layer.name=name
    if(layer.is_inside_tree())this.changed.emit()
  }
  is_layer_enabled(i:number){return this.#layer(i).enabled}
  set_layer_enabled(i:number,value:boolean){this.#layer(i).enabled=value}
  get_layer_modulate(i:number){return this.#layer(i).modulate}
  set_layer_modulate(i:number,value:Color){this.#layer(i).modulate=value}
  get_layer_z_index(i:number){return this.#layer(i).z_index}
  set_layer_z_index(i:number,value:number){
    const layer=this.#layer(i)
    if(layer.z_index===value)return
    layer.z_index=value
    layer.changed.emit()
  }
  is_layer_y_sort_enabled(i:number){return !!this.#layer(i).y_sort_enabled}
  get_layer_y_sort_origin(i:number){return this.#layer(i).y_sort_origin}
  set_layer_y_sort_origin(i:number,value:number){
    const layer=this.#layer(i)
    if(layer.y_sort_origin===value)return
    layer.y_sort_origin=value
    layer.changed.emit()
  }
  is_layer_navigation_enabled(i:number){return this.#layer(i).navigation_enabled}
  set_layer_navigation_enabled(i:number,value:boolean){
    const layer=this.#layer(i)
    if(layer.navigation_enabled===value)return
    layer.navigation_enabled=value
    layer.changed.emit()
  }

  set_cell(i:number,p:Vector2i,source=-1,uv=none,alt=0){this.#layer(i).set_cell(p,source,uv,alt)}
  erase_cell(i:number,p:Vector2i){this.#layer(i).erase_cell(p)}
  // TileSet import rejects proxies, so use_proxies is an identity lookup.
  get_cell_source_id(i:number,p:Vector2i,_proxies=false){return this.#layer(i).get_cell_source_id(p)}
  get_cell_atlas_coords(i:number,p:Vector2i,_proxies=false){return this.#layer(i).get_cell_atlas_coords(p)}
  get_cell_alternative_tile(i:number,p:Vector2i,_proxies=false){return this.#layer(i).get_cell_alternative_tile(p)}
  get_cell_tile_data(i:number,p:Vector2i,_proxies=false){return this.#layer(i).get_cell_tile_data(p)}
  is_cell_flipped_h(i:number,p:Vector2i,_proxies=false){return this.#layer(i).is_cell_flipped_h(p)}
  is_cell_flipped_v(i:number,p:Vector2i,_proxies=false){return this.#layer(i).is_cell_flipped_v(p)}
  is_cell_transposed(i:number,p:Vector2i,_proxies=false){return this.#layer(i).is_cell_transposed(p)}
  get_used_cells(i:number){return this.#layer(i).get_used_cells()}
  get_used_cells_by_id(i:number,source=-1,uv=none,alt=-1){return this.#layer(i).get_used_cells_by_id(source,uv,alt)}
  get_used_rect(){
    let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
    for(const layer of this.#layers){
      const {position:p,size:s}=layer.get_used_rect()
      if(!s.x||!s.y)continue
      x=Math.min(x,p.x);y=Math.min(y,p.y)
      right=Math.max(right,p.x+s.x);bottom=Math.max(bottom,p.y+s.y)
    }
    return x===Infinity?new Rect2i():new Rect2i(new Vector2i(x,y),new Vector2i(right-x,bottom-y))
  }
  map_to_local(p:Vector2i){return this.#set?centre(p,this.#set.tile_size):new Vector2()}
  local_to_map(p:Vector2){return this.#set?cellAt(p,this.#set.tile_size):new Vector2i()}
  get_neighbor_cell(p:Vector2i,side:number){
    if(typeof GDMINI_TILE_PATTERNS==='undefined'||GDMINI_TILE_PATTERNS)
      return this.#set?neighborCell(p,side):new Vector2i()
    throw Error('Tile neighbors not linked')
  }
  get_surrounding_cells(p:Vector2i){return this.#set?[0,4,8,12].map(side=>this.get_neighbor_cell(p,side)):[]}
  map_pattern(position:Vector2i,p:Vector2i,_pattern:TileMapPattern){
    return this.#set?position.plus(p):new Vector2i()
  }
  get_pattern(i:number,cells:Vector2i[]){return this.#layer(i).get_pattern(cells)}
  set_pattern(i:number,position:Vector2i,pattern:TileMapPattern){this.#layer(i).set_pattern(position,pattern)}
  get_layer_for_body_rid(body:object|null){return this.#layers.findIndex(layer=>layer.has_body_rid(body))}
  get_coords_for_body_rid(body:object|null){
    const layer=this.#layers[this.get_layer_for_body_rid(body)]
    return layer?layer.get_coords_for_body_rid(body):new Vector2i()
  }
  clear_layer(i:number){this.#layer(i).clear()}
  clear(){for(const layer of this.#layers)layer.clear()}
  fix_invalid_tiles(){if(this.#set)for(const layer of this.#layers)layer.fix_invalid_tiles()}
  update_internals(){for(const layer of this.#layers)layer.update_internals()}
  notify_runtime_tile_data_update(i=-1){
    for(const layer of i<0?this.#layers:[this.#layer(i)]){
      layer.notify_runtime_tile_data_update()
      layer.changed.emit()
    }
  }
  force_update(i=-1){this.notify_runtime_tile_data_update(i);this.update_internals()}
}
