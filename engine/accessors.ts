// Canvas visibility is independent of Node.visible and input hit testing.
// Godot uses zero-based bits here, unlike physics collision layers.
export function canvasMaskAccess(type:{prototype:any},name:'visibility_layer'|'canvas_cull_mask'){
  accessors(type,name)
  const valid=(bit:number)=>Number.isInteger(bit)&&bit>=0&&bit<32
  Object.defineProperty(type.prototype,'get_'+name+'_bit',{value:function(bit:number){
    return valid(bit)&&!!(this[name]&(1<<bit))
  }})
  Object.defineProperty(type.prototype,'set_'+name+'_bit',{value:function(bit:number,on:boolean){
    if(valid(bit))this[name]=(on?this[name]|(1<<bit):this[name]&~(1<<bit))>>>0
  }})
}
export function canvasAccess(type:{prototype:any}){
  accessors(type,'visible:is_visible modulate self_modulate z_index z_as_relative:is_z_relative '+
    'show_behind_parent:is_draw_behind_parent_enabled:set_draw_behind_parent texture_filter')
}

// Godot exposes both a property and its ClassDB accessor methods. Limit the
// bridge to the names explicitly implemented here. A token can specify
// property:getter:setter, with an empty getter or setter to omit that method.
export function accessors(type:{prototype:any},properties:string){
  for(const item of properties.split(/\s+/)){
    if(!item)continue
    const [key,getter='get_'+key,setter='set_'+key]=item.split(':')
    if(getter&&!(getter in type.prototype))
      Object.defineProperty(type.prototype,getter,{value:function(){return this[key]}})
    if(setter&&!(setter in type.prototype))
      Object.defineProperty(type.prototype,setter,{value:function(value:any){this[key]=value}})
  }
}
