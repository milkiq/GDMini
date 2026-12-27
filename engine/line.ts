import {Node2D} from './canvas.js'
import {Vector2,Color,markPacked} from './value.js'
import type {Affine,DrawCommand,Texture} from './ports.js'
import type {Curve,Gradient} from './curve.js'
import {lineMesh,type Stroke} from './line-mesh.js'

const mode=(n:number)=>{
  if(n!==0&&n!==1&&n!==2)throw RangeError('Unsupported Line2D mode')
  return n
}
function scalar(n:number){
  if(!Number.isFinite(n))throw RangeError('Expected finite Line2D scalar')
  return Math.max(0,Math.fround(n))
}
function position(p:Vector2){
  if(!(p instanceof Vector2)||!Number.isFinite(p.x)||!Number.isFinite(p.y))
    throw RangeError('Expected finite Line2D point')
  return p
}

// PackedVector2Array getters return a copy. Scene and script writes both use
// these setters, invalidating only the local mesh, never the world transform.
export class Line2D extends Node2D {
  #points:Vector2[]=[]
  #cache?:Stroke
  #closed=false
  #width=10
  #curve:Curve|null=null
  #gradient:Gradient|null=null
  #texture:Texture|null=null
  #textureMode=0
  #joint=0
  #begin=0
  #end=0
  #limit=2
  #precision=8
  default_color=new Color(1,1,1)
  get points(){return markPacked(this.#points.slice(),35)}
  set points(points:Vector2[]){this.#points=points.map(position);this.#cache=undefined}
  set_points(points:Vector2[]){this.points=points}
  get_points(){return this.points}
  get_point_count(){return this.#points.length}
  #index(i:number){
    if(!Number.isInteger(i)||i<0||i>=this.#points.length)throw RangeError('Invalid Line2D point index')
    return i
  }
  get_point_position(i:number){return this.#points[this.#index(i)]}
  set_point_position(i:number,p:Vector2){this.#points[this.#index(i)]=position(p);this.#cache=undefined}
  add_point(p:Vector2,at=-1){
    if(!Number.isInteger(at))throw RangeError('Expected integer Line2D point index')
    const i=at<0?this.#points.length:at
    this.#points.splice(i,0,position(p));this.#cache=undefined
  }
  remove_point(i:number){this.#points.splice(this.#index(i),1);this.#cache=undefined}
  clear_points(){this.#points.length=0;this.#cache=undefined}
  get closed(){return this.#closed}
  set closed(v:boolean){this.#closed=v;this.#cache=undefined}
  set_closed(v:boolean){this.closed=v}
  is_closed(){return this.closed}
  get width(){return this.#width}
  set width(v:number){this.#width=scalar(v);this.#cache=undefined}
  set_width(v:number){this.width=v}
  get_width(){return this.width}
  get width_curve(){return this.#curve}
  set width_curve(v:Curve|null){this.#curve=v;this.#cache=undefined}
  set_curve(v:Curve|null){this.width_curve=v}
  get_curve(){return this.width_curve}
  set_default_color(v:Color){this.default_color=v}
  get_default_color(){return this.default_color}
  get gradient(){return this.#gradient}
  set gradient(v:Gradient|null){
    if(v&&!v.get_point_count())throw RangeError('Line2D gradient has no stops')
    this.#gradient=v;this.#cache=undefined
  }
  set_gradient(v:Gradient|null){this.gradient=v}
  get_gradient(){return this.gradient}
  get texture(){return this.#texture}
  set texture(v:Texture|null){
    if(v&&(v.source||v.width<=0||v.height<=0||![0,1,2].includes(v.repeat??0)))
      throw RangeError('Expected a full, non-mirrored Line2D texture')
    this.#texture=v;this.#cache=undefined
  }
  set_texture(v:Texture|null){this.texture=v}
  get_texture(){return this.texture}
  get texture_mode(){return this.#textureMode}
  set texture_mode(v:number){this.#textureMode=mode(v);this.#cache=undefined}
  set_texture_mode(n:number){this.texture_mode=n}
  get_texture_mode(){return this.texture_mode}
  get joint_mode(){return this.#joint}
  set joint_mode(v:number){this.#joint=mode(v);this.#cache=undefined}
  set_joint_mode(n:number){this.joint_mode=n}
  get_joint_mode(){return this.joint_mode}
  get begin_cap_mode(){return this.#begin}
  set begin_cap_mode(v:number){this.#begin=mode(v);this.#cache=undefined}
  set_begin_cap_mode(n:number){this.begin_cap_mode=n}
  get_begin_cap_mode(){return this.begin_cap_mode}
  get end_cap_mode(){return this.#end}
  set end_cap_mode(v:number){this.#end=mode(v);this.#cache=undefined}
  set_end_cap_mode(n:number){this.end_cap_mode=n}
  get_end_cap_mode(){return this.end_cap_mode}
  get sharp_limit(){return this.#limit}
  set sharp_limit(v:number){this.#limit=scalar(v);this.#cache=undefined}
  set_sharp_limit(n:number){this.sharp_limit=n}
  get_sharp_limit(){return this.sharp_limit}
  get round_precision(){return this.#precision}
  set round_precision(v:number){
    if(!Number.isSafeInteger(v))throw RangeError('Expected integer Line2D precision')
    this.#precision=Math.max(1,v);this.#cache=undefined
  }
  set_round_precision(n:number){this.round_precision=n}
  get_round_precision(){return this.round_precision}
  drawCommands(transform:Affine,out:DrawCommand[]){
    if(!this.width||this.#points.length<2)return
    const {points,mesh}=this.#cache??=lineMesh(this.#points,this)
    if(mesh.indices.length)out.push({kind:'polygon',points,mesh,
      color:this.gradient?new Color(1,1,1):this.default_color,transform})
  }
}
