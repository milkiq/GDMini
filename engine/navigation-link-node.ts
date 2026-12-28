import {Vector2} from './value.js'
import {objectRID} from './variants.js'
import {Node2D,observeTransform} from './canvas.js'
import {watchDispose} from './object.js'
import {entered,leaving} from './tree.js'
import {transformPoint} from './affine.js'
import type {Affine} from './ports.js'
import {cost,nodeMap,resolveMap,type Handle} from './navigation-map.js'
import {NavLink} from './navigation-link.js'

const zero=/* @__PURE__ */new Vector2()
function bit(layer:number){
  if(!Number.isInteger(layer)||layer<1||layer>32)throw RangeError('Navigation layer 1..32')
  return 1<<(layer-1)
}

export class NavigationLink2D extends Node2D {
  readonly #link=new NavLink(objectRID(this))
  #override:Handle=null
  #start=zero
  #end=zero
  #layers=1
  #enabled=true
  #both=true
  #enter=0
  #travel=1
  #pose?:Affine
  constructor(){
    super()
    observeTransform(this)
    this.#link.options.ownerId=this.get_instance_id?.()??0
    watchDispose(this,()=>this.#link.queue(()=>this.#link.dispose()))
  }
  #refresh=()=>{
    const pose=this.globalMatrix()
    if(this.#pose&&pose.every((n,i)=>this.#pose![i]===n))return
    this.#pose=pose
    this.#link.set('start',transformPoint(pose,this.#start))
    this.#link.set('end',transformPoint(pose,this.#end))
  }
  override [entered](){
    super[entered]()
    const map=nodeMap(this.get_tree(),this.#override),link=this.#link
    link.server=map.server
    link.observe=this.#refresh
    link.assign(map)
    this.#pose=this.globalMatrix()
    link.submit('start',transformPoint(this.#pose,this.#start))
    link.submit('end',transformPoint(this.#pose,this.#end))
  }
  override [leaving](){
    this.#link.observe=undefined
    this.#link.assign(null)
    super[leaving]()
  }
  get_rid(){return this.#link.rid}
  get_navigation_map():Handle{return this.#override??(this.is_inside_tree()?objectRID(this.get_tree()):null)}
  set_navigation_map(map:Handle){
    if(this.#override===map)return
    this.#link.assign(map?(this.is_inside_tree()?nodeMap(this.get_tree(),map):resolveMap(map)):null)
    this.#override=map
  }
  get start_position(){return this.#start}
  set start_position(v:Vector2){
    this.#start=v
    if(this.is_inside_tree())this.#link.submit('start',this.to_global(v))
  }
  get_start_position(){return this.start_position}
  set_start_position(v:Vector2){this.start_position=v}
  get_global_start_position(){return this.is_inside_tree()?this.to_global(this.#start):this.#start}
  set_global_start_position(v:Vector2){this.start_position=this.is_inside_tree()?this.to_local(v):v}
  get end_position(){return this.#end}
  set end_position(v:Vector2){
    this.#end=v
    if(this.is_inside_tree())this.#link.submit('end',this.to_global(v))
  }
  get_end_position(){return this.end_position}
  set_end_position(v:Vector2){this.end_position=v}
  get_global_end_position(){return this.is_inside_tree()?this.to_global(this.#end):this.#end}
  set_global_end_position(v:Vector2){this.end_position=this.is_inside_tree()?this.to_local(v):v}
  get enabled(){return this.#enabled}
  set enabled(v:boolean){this.#enabled=v;this.#link.submit('enabled',v)}
  set_enabled(v:boolean){this.enabled=v}
  is_enabled(){return this.enabled}
  get bidirectional(){return this.#both}
  set bidirectional(v:boolean){this.#both=v;this.#link.submit('both',v)}
  set_bidirectional(v:boolean){this.bidirectional=v}
  is_bidirectional(){return this.bidirectional}
  get navigation_layers(){return this.#layers}
  set navigation_layers(v:number){this.#layers=v>>>0;this.#link.submit('layers',this.#layers)}
  set_navigation_layers(v:number){this.navigation_layers=v}
  get_navigation_layers(){return this.navigation_layers}
  get_navigation_layer_value(layer:number){return !!(this.navigation_layers&bit(layer))}
  set_navigation_layer_value(layer:number,on:boolean){
    this.navigation_layers=on?this.navigation_layers|bit(layer):this.navigation_layers&~bit(layer)
  }
  get enter_cost(){return this.#enter}
  set enter_cost(v:number){this.#enter=cost(v);this.#link.submit('enterCost',this.#enter)}
  set_enter_cost(v:number){this.enter_cost=v}
  get_enter_cost(){return this.enter_cost}
  get travel_cost(){return this.#travel}
  set travel_cost(v:number){this.#travel=cost(v);this.#link.submit('travelCost',this.#travel)}
  set_travel_cost(v:number){this.travel_cost=v}
  get_travel_cost(){return this.travel_cost}
}
