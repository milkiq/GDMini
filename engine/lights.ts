import {accessors} from './accessors.js'
import {Node2D,observeTransform} from './canvas.js'
import {Resource} from './resource.js'
import {Color,Vector2,markPacked} from './value.js'
import type {Texture} from './ports.js'

export class CanvasModulate extends Node2D {
  color=new Color(1,1,1)
  get_color(){return this.color}
  set_color(value:Color){this.color=value}
}

let registered=false
export class Light2D extends Node2D {
  enabled=true
  editor_only=false
  color=new Color(1,1,1)
  energy=1
  blend_mode=0
  height=0
  range_z_min=-1024
  range_z_max=1024
  range_layer_min=0
  range_layer_max=0
  range_item_cull_mask=1
  shadow_enabled=false
  shadow_color=new Color(0,0,0,0)
  shadow_filter=0
  shadow_filter_smooth=0
  shadow_item_cull_mask=1
  constructor(){
    super()
    observeTransform(this)
    if(registered)return
    registered=true
    accessors(Light2D,`enabled:is_enabled editor_only:is_editor_only color energy blend_mode height
      range_z_min:get_z_range_min:set_z_range_min range_z_max:get_z_range_max:set_z_range_max
      range_layer_min:get_layer_range_min:set_layer_range_min range_layer_max:get_layer_range_max:set_layer_range_max
      range_item_cull_mask:get_item_cull_mask:set_item_cull_mask shadow_item_cull_mask:get_item_shadow_cull_mask:set_item_shadow_cull_mask
      shadow_enabled:is_shadow_enabled shadow_color shadow_filter shadow_filter_smooth:get_shadow_smooth:set_shadow_smooth`)
    accessors(PointLight2D,'texture texture_scale offset:get_texture_offset:set_texture_offset')
    accessors(DirectionalLight2D,'max_distance')
  }
}
export class PointLight2D extends Light2D {
  offset=new Vector2()
  texture_scale=1
  texture:Texture|null=null
}
export class DirectionalLight2D extends Light2D {
  max_distance=10000
}
export class OccluderPolygon2D extends Resource {
  #points:Vector2[]=[]
  closed=true
  cull_mode=0
  get polygon(){return markPacked(this.#points.slice(),35)}
  set polygon(p:Vector2[]){this.#points=p.slice();this.emit_changed?.()}
  get_polygon(){return this.polygon}
  set_polygon(p:Vector2[]){this.polygon=p}
  is_closed(){return this.closed}
  set_closed(v:boolean){this.closed=v}
  get_cull_mode(){return this.cull_mode}
  set_cull_mode(v:number){this.cull_mode=v}
  override duplicate():OccluderPolygon2D{
    return Object.assign(new OccluderPolygon2D(),{polygon:this.polygon,closed:this.closed,cull_mode:this.cull_mode})
  }
}
export class LightOccluder2D extends Node2D {
  constructor(){super();observeTransform(this)}
  occluder:OccluderPolygon2D|null=null
  sdf_collision=true
  occluder_light_mask=1
  get_occluder_polygon(){return this.occluder}
  set_occluder_polygon(value:OccluderPolygon2D|null){this.occluder=value}
  set_occluder_light_mask(v:number){this.occluder_light_mask=v}
  get_occluder_light_mask(){return this.occluder_light_mask}
  is_set_as_sdf_collision(){return this.sdf_collision}
  set_as_sdf_collision(v:boolean){this.sdf_collision=v}
}
