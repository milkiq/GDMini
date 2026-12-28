import {watchDispose} from '../object.js'
import {entered,leaving} from '../tree.js'
import {Vector3} from '../value.js'
import {accessors} from './accessors.js'
import type {World} from './contracts.js'
import {RID,type Transform3D} from './math.js'
import {Node3D} from './nodes.js'
import {bounds,closest,type Polygon,type Region} from './navigation-geometry.js'
import type {NavigationServer3D} from './navigation.js'

const empty=/* @__PURE__ */new RID()
const zero=/* @__PURE__ */new Vector3()
type State={
  rid:RID,map:RID,dirty:boolean,revision:number,owner:number,layers:number,enabled:boolean,
  both:boolean,start:Vector3,end:Vector3,enter:number,travel:number
}

// A link has point portals on each island. It participates in the corridor
// search but never becomes a candidate for projecting a start or destination.
function connect(link:State,polygons:Polygon[],radius:number){
  const start=closest(polygons,link.start,region=>region.enabled)
  const end=closest(polygons,link.end,region=>region.enabled)
  if(!start.polygon||!end.polygon||start.distance>=radius*radius||end.distance>=radius*radius)return
  const a=start.point,b=end.point,box=bounds([a,b])
  const region:Region={link:true,rid:link.rid,owner:link.owner,enabled:true,layers:link.layers,
    edges:false,enter:link.enter,travel:link.travel,polygons:[],connections:[],bounds:box}
  const bridge:Polygon={region,points:[a,a,b,b],normal:zero,links:[],box}
  region.polygons.push(bridge)
  const join=(from:Polygon,to:Polygon,p:Vector3)=>from.links.push({polygon:to,a:p,b:p,center:p})
  join(start.polygon,bridge,a)
  join(bridge,end.polygon,b)
  if(link.both){
    join(end.polygon,bridge,b)
    join(bridge,start.polygon,a)
  }
}

let registered=false
export class NavigationLinks {
  private readonly entries=new Map<RID,State>()
  private readonly maps=new Map<RID,Set<State>>()
  readonly transforms=new Set<()=>void>()
  constructor(server:NavigationServer3D,private readonly allocate:()=>RID,private readonly dirty:(map:RID)=>void){
    if(!registered){
      registered=true
      accessors(NavigationLink3D,'start_position end_position enabled:is_enabled bidirectional:is_bidirectional '+
        'navigation_layers enter_cost travel_cost')
    }
    const get=(id:RID)=>{
      const state=this.entries.get(id)
      if(!state)throw RangeError('Invalid NavigationServer3D link RID')
      return state
    }
    Object.assign(server,{
      link_create:()=>this.create().rid,
      link_get_iteration_id:(id:RID)=>this.entries.get(id)?.revision??0,
      link_set_map:(id:RID,map:RID)=>this.move(get(id),map),
      link_get_map:(id:RID)=>get(id).map,
      link_set_enabled:(id:RID,v:boolean)=>this.set(get(id),'enabled',v),
      link_get_enabled:(id:RID)=>get(id).enabled,
      link_set_bidirectional:(id:RID,v:boolean)=>this.set(get(id),'both',v),
      link_is_bidirectional:(id:RID)=>get(id).both,
      link_set_navigation_layers:(id:RID,v:number)=>this.set(get(id),'layers',v>>>0),
      link_get_navigation_layers:(id:RID)=>get(id).layers,
      link_set_start_position:(id:RID,v:Vector3)=>this.set(get(id),'start',v),
      link_get_start_position:(id:RID)=>get(id).start,
      link_set_end_position:(id:RID,v:Vector3)=>this.set(get(id),'end',v),
      link_get_end_position:(id:RID)=>get(id).end,
      link_set_enter_cost:(id:RID,v:number)=>this.set(get(id),'enter',Math.max(0,Math.fround(v))),
      link_get_enter_cost:(id:RID)=>get(id).enter,
      link_set_travel_cost:(id:RID,v:number)=>this.set(get(id),'travel',Math.max(0,Math.fround(v))),
      link_get_travel_cost:(id:RID)=>get(id).travel,
      link_set_owner_id:(id:RID,v:number)=>this.set(get(id),'owner',v),
      link_get_owner_id:(id:RID)=>get(id).owner
    })
  }
  create(){
    const state:State={rid:this.allocate(),map:empty,dirty:true,revision:0,owner:0,layers:1,
      enabled:true,both:true,start:zero,end:zero,enter:0,travel:1}
    this.entries.set(state.rid,state)
    return state
  }
  move(state:State,map:RID){
    if(state.map.equals(map))return
    if(map.is_valid())this.dirty(map)
    if(state.map.is_valid()){
      this.dirty(state.map)
      this.maps.get(state.map)?.delete(state)
    }
    state.map=map
    state.dirty=true
    if(map.is_valid()){
      let list=this.maps.get(map)
      if(!list)this.maps.set(map,list=new Set())
      list.add(state)
    }
  }
  set<K extends 'enabled'|'both'|'layers'|'start'|'end'|'enter'|'travel'|'owner'>(state:State,key:K,value:State[K]){
    if(state[key]===value||value instanceof Vector3&&value.equals(state[key] as Vector3))return
    state[key]=value
    state.dirty=true
    if(state.map.is_valid())this.dirty(state.map)
  }
  members(map:RID){return Array.from(this.maps.get(map)??[],s=>s.rid)}
  sync(map:RID,polygons:Polygon[],radius:number){
    this.maps.get(map)?.forEach(link=>{
      if(link.dirty){
        link.revision=link.revision%0xffffffff+1
        link.dirty=false
      }
      if(link.enabled&&radius>0)connect(link,polygons,radius)
    })
  }
  free(id:RID){
    const state=this.entries.get(id)
    if(state){
      this.move(state,empty)
      this.entries.delete(id)
    }else{
      this.maps.get(id)?.forEach(entry=>{entry.map=empty;entry.dirty=true})
      this.maps.delete(id)
    }
  }
}

export class NavigationLink3D extends Node3D {
  private readonly $links:NavigationLinks
  private readonly $state:State
  private $override=empty
  private $start=zero
  private $end=zero
  private $linkTransform?:Transform3D
  constructor(world:World){
    super(world,'NavigationLink3D')
    this.$links=world.navigation!.$links!
    this.$state=this.$links.create()
    this.$state.owner=world.globals.$ids.remember(this)
    watchDispose(this,()=>this.$links.free(this.$state.rid))
  }
  private $refresh=()=>{
    const pose=this.global_transform
    if(this.$linkTransform?.equals(pose))return
    this.$linkTransform=pose
    this.$links.set(this.$state,'start',pose.transform(this.$start))
    this.$links.set(this.$state,'end',pose.transform(this.$end))
  }
  override [entered](){
    super[entered]()
    this.$links.move(this.$state,this.get_navigation_map())
    this.$linkTransform=undefined
    this.$refresh()
    this.$links.transforms.add(this.$refresh)
  }
  override [leaving](){
    this.$links.transforms.delete(this.$refresh)
    this.$links.move(this.$state,empty)
    super[leaving]()
  }
  get_rid(){return this.$state.rid}
  get_navigation_map():RID{return this.$override.is_valid()?this.$override:this.get_world_3d()?.navigation_map??empty}
  set_navigation_map(map:RID){
    if(this.$override.equals(map))return
    this.$override=map
    this.$links.move(this.$state,map)
  }
  get start_position(){return this.$start}
  set start_position(v:Vector3){
    this.$start=v
    if(this.is_inside_tree())this.$links.set(this.$state,'start',this.to_global(v))
  }
  get end_position(){return this.$end}
  set end_position(v:Vector3){
    this.$end=v
    if(this.is_inside_tree())this.$links.set(this.$state,'end',this.to_global(v))
  }
  get_global_start_position(){return this.is_inside_tree()?this.to_global(this.$start):this.$start}
  get_global_end_position(){return this.is_inside_tree()?this.to_global(this.$end):this.$end}
  set_global_start_position(v:Vector3){this.start_position=this.is_inside_tree()?this.to_local(v):v}
  set_global_end_position(v:Vector3){this.end_position=this.is_inside_tree()?this.to_local(v):v}
  get enabled(){return this.$state.enabled}
  set enabled(value:boolean){this.$links.set(this.$state,'enabled',value)}
  get bidirectional(){return this.$state.both}
  set bidirectional(value:boolean){this.$links.set(this.$state,'both',value)}
  get navigation_layers(){return this.$state.layers}
  set navigation_layers(value:number){this.$links.set(this.$state,'layers',value>>>0)}
  get_navigation_layer_value(layer:number){
    return layer>=1&&layer<=32&&!!(this.navigation_layers&(1<<(layer-1)))
  }
  set_navigation_layer_value(layer:number,on:boolean){
    if(layer<1||layer>32)return
    const bit=1<<(layer-1)
    this.navigation_layers=on?this.navigation_layers|bit:this.navigation_layers&~bit
  }
  get enter_cost(){return this.$state.enter}
  set enter_cost(value:number){if(value>=0)this.$links.set(this.$state,'enter',Math.fround(value))}
  get travel_cost(){return this.$state.travel}
  set travel_cost(value:number){if(value>=0)this.$links.set(this.$state,'travel',Math.fround(value))}
}
