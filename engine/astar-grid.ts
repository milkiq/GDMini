// Godot 4.8 AStarGrid2D semantics and SortArray heap order. See Godot-MIT.txt.
import {RefCounted} from './object.js'
import {Rect2i,Vector2,Vector2i,markPacked} from './value.js'
import {Frontier} from './astar-frontier.js'
import {jumpGrid} from './astar-jump.js'

declare const GDMINI_ASTAR_JUMP:boolean

const f=Math.fround
const octile=f(Math.SQRT2-1)
function approx(a:number,b:number){
  return a===b||Math.abs(f(a-b))<Math.max(f(1e-5),f(1e-5*Math.abs(a)))
}
function same(a:Vector2,b:Vector2){return approx(a.x,b.x)&&approx(a.y,b.y)}
function mode(v:number,count:number){
  if(!Number.isInteger(v)||v<0||v>=count)throw RangeError('Invalid AStarGrid2D mode')
  return v
}
function weight(v:number){
  const n=f(v)
  if(!Number.isFinite(n)||n<0)throw RangeError('Non-negative finite weight required')
  return n
}
function distance(dx:number,dy:number,kind:number){
  dx=f(Math.abs(dx));dy=f(Math.abs(dy))
  if(kind===1)return f(dx+dy)
  if(kind===2)return f(f(octile*Math.min(dx,dy))+Math.max(dx,dy))
  if(kind===3)return Math.max(dx,dy)
  return f(Math.sqrt(f(f(dx*dx)+f(dy*dy))))
}

type Point={x:number;y:number;g:number;total:number;slot:number;prev?:Point}

const dx=[0,1,0,-1,-1,1,1,-1]
const dy=[-1,0,1,0,-1,-1,1,1]

export class AStarGrid2D extends RefCounted {
  static readonly HEURISTIC_EUCLIDEAN=0
  static readonly HEURISTIC_MANHATTAN=1
  static readonly HEURISTIC_OCTILE=2
  static readonly HEURISTIC_CHEBYSHEV=3
  static readonly DIAGONAL_MODE_ALWAYS=0
  static readonly DIAGONAL_MODE_NEVER=1
  static readonly DIAGONAL_MODE_AT_LEAST_ONE_WALKABLE=2
  static readonly DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES=3
  static readonly CELL_SHAPE_SQUARE=0
  static readonly CELL_SHAPE_ISOMETRIC_RIGHT=1
  static readonly CELL_SHAPE_ISOMETRIC_DOWN=2
  #region=new Rect2i()
  #cell=new Vector2(1,1)
  #offset=new Vector2()
  #dirty=false
  #shape=0
  #diagonal=0
  #cost=0
  #estimate=0
  #solid=new Uint8Array()
  #weights?:Float32Array

  get region(){return this.#region}
  get size(){return this.#region.size}
  set size(value:Vector2i){this.region=new Rect2i(this.#region.position,value)}
  set region(value:Rect2i){
    const {position:p,size:s}=value
    if(s.x<0||s.y<0||s.x*s.y>0xffffffff||p.x+s.x>2147483647||p.y+s.y>2147483647)
      throw RangeError('Invalid grid region')
    if(!this.#region.equals(value)){this.#region=value;this.#dirty=true}
  }
  get cell_size(){return this.#cell}
  set cell_size(value:Vector2){
    if(!Number.isFinite(value.x+value.y))throw RangeError('Invalid cell size')
    if(!same(this.#cell,value)){this.#cell=value;this.#dirty=true}
  }
  get offset(){return this.#offset}
  set offset(value:Vector2){
    if(!Number.isFinite(value.x+value.y))throw RangeError('Invalid grid offset')
    if(!same(this.#offset,value)){this.#offset=value;this.#dirty=true}
  }
  get cell_shape(){return this.#shape}
  set cell_shape(v:number){if(v!==this.#shape){this.#shape=mode(v,3);this.#dirty=true}}
  get diagonal_mode(){return this.#diagonal}
  set diagonal_mode(v:number){this.#diagonal=mode(v,4)}
  get default_compute_heuristic(){return this.#cost}
  set default_compute_heuristic(v:number){this.#cost=mode(v,4)}
  get default_estimate_heuristic(){return this.#estimate}
  set default_estimate_heuristic(v:number){this.#estimate=mode(v,4)}
  jumping_enabled=false
  set_jumping_enabled(value:boolean){this.jumping_enabled=value}
  is_jumping_enabled(){return this.jumping_enabled}
  set_region(v:Rect2i){this.region=v}
  get_region(){return this.region}
  set_size(v:Vector2i){this.size=v}
  get_size(){return this.size}
  set_cell_size(v:Vector2){this.cell_size=v}
  get_cell_size(){return this.cell_size}
  set_offset(v:Vector2){this.offset=v}
  get_offset(){return this.offset}
  set_cell_shape(v:number){this.cell_shape=v}
  get_cell_shape(){return this.cell_shape}
  set_diagonal_mode(v:number){this.diagonal_mode=v}
  get_diagonal_mode(){return this.diagonal_mode}
  set_default_compute_heuristic(v:number){this.default_compute_heuristic=v}
  get_default_compute_heuristic(){return this.default_compute_heuristic}
  set_default_estimate_heuristic(v:number){this.default_estimate_heuristic=v}
  get_default_estimate_heuristic(){return this.default_estimate_heuristic}
  is_dirty(){return this.#dirty}
  update(){
    if(!this.#dirty)return
    this.#solid=new Uint8Array(this.#region.size.x*this.#region.size.y)
    this.#weights=undefined
    this.#dirty=false
  }
  clear(){this.#region=new Rect2i();this.#solid=new Uint8Array();this.#weights=undefined}
  is_in_bounds(x:number,y:number){
    const {position:p,size:s}=this.#region
    return x>=p.x&&y>=p.y&&x-p.x<s.x&&y-p.y<s.y
  }
  is_in_boundsv(p:Vector2i){return this.is_in_bounds(p.x,p.y)}
  #ready(){if(this.#dirty)throw Error('Grid is not initialized. Call update()')}
  #at(p:Vector2i){
    this.#ready()
    if(!this.is_in_boundsv(p))throw RangeError('Grid point outside region')
    const r=this.#region
    return (p.y-r.position.y)*r.size.x+(p.x-r.position.x)
  }
  set_point_solid(p:Vector2i,solid=true){this.#solid[this.#at(p)]=Number(solid)}
  is_point_solid(p:Vector2i){return !!this.#solid[this.#at(p)]}
  #costs(){return this.#weights??=new Float32Array(this.#solid.length).fill(1)}
  set_point_weight_scale(p:Vector2i,value:number){
    const i=this.#at(p),v=weight(value)
    if(this.#weights||v!==1)this.#costs()[i]=v
  }
  get_point_weight_scale(p:Vector2i){
    const i=this.#at(p)
    return this.#weights?.[i]??1
  }
  #fill(box:Rect2i,data:Uint8Array|Float32Array,value:number){
    const {position:p,size:s}=this.#region
    const x0=Math.max(0,box.position.x-p.x),x1=Math.min(s.x,box.position.x-p.x+box.size.x)
    const y0=Math.max(0,box.position.y-p.y),y1=Math.min(s.y,box.position.y-p.y+box.size.y)
    if(x0>=x1)return
    for(let y=y0;y<y1;y++)data.fill(value,y*s.x+x0,y*s.x+x1)
  }
  fill_solid_region(box:Rect2i,solid=true){this.#ready();this.#fill(box,this.#solid,Number(solid))}
  fill_weight_scale_region(box:Rect2i,value:number){
    this.#ready()
    const v=weight(value)
    if(this.#weights||v!==1)this.#fill(box,this.#costs(),v)
  }
  get_point_position(p:Vector2i){
    this.#at(p)
    const {x,y}=p,c=this.#cell
    if(!this.#shape)return this.#offset.plus(new Vector2(f(x)*c.x,f(y)*c.y))
    const half=c.times(.5)
    const u=this.#shape===1?x+y:x-y,v=this.#shape===1?y-x:x+y
    return this.#offset.plus(half.plus(new Vector2(f(u)*half.x,f(v)*half.y)))
  }
  get_point_data_in_region(box:Rect2i){
    this.#ready()
    const {position:p,size:s}=this.#region
    const right=Math.min(p.x+s.x,box.position.x+box.size.x)
    const bottom=Math.min(p.y+s.y,box.position.y+box.size.y)
    const rows:Map<string,unknown>[]=[]
    for(let y=Math.max(p.y,box.position.y);y<bottom;y++){
      for(let x=Math.max(p.x,box.position.x);x<right;x++){
        const id=new Vector2i(x,y),i=(y-p.y)*s.x+(x-p.x)
        rows.push(new Map<string,unknown>([['id',id],['position',this.get_point_position(id)],
          ['solid',!!this.#solid[i]],['weight_scale',this.#weights?.[i]??1]]))
      }
    }
    return rows
  }
  get_point_path(start:Vector2i,end:Vector2i,allow_partial_path=false){
    return markPacked(this.get_id_path(start,end,allow_partial_path).map(p=>this.get_point_position(p)),35)
  }
  get_id_path(start:Vector2i,end:Vector2i,allow_partial_path=false):Vector2i[]{
    const first=this.#at(start),last=this.#at(end)
    if(this.#solid[first]||!allow_partial_path&&this.#solid[last])return []
    const begin:Point={x:start.x,y:start.y,g:0,total:distance(end.x-start.x,end.y-start.y,this.#estimate),slot:0}
    const seen=new Map<number,Point>([[first,begin]])
    const open=new Frontier<Point>()
    open.update(begin)
    const {position:p,size:s}=this.#region
    const jump=(typeof GDMINI_ASTAR_JUMP==='undefined'||GDMINI_ASTAR_JUMP)&&this.jumping_enabled?
      jumpGrid(p,s,this.#solid,this.#diagonal,end):undefined
    let best=begin
    while(open.heap.length){
      const current=open.take()
      const estimate=f(current.total-current.g),bestEstimate=f(best.total-best.g)
      if(estimate<bestEstimate||estimate===bestEstimate&&current.g<best.g)best=current
      if(current.x===end.x&&current.y===end.y){best=current;break}
      // Up, right, down, left, then upper-left clockwise. A walkable
      // orthogonal cell counts for the diagonal test even if already closed.
      let walkable=0
      for(let i=0;i<(this.#diagonal===1?4:8);i++){
        if(i>=4&&this.#diagonal>=2){
          const sides=(1<<((i-1)&3))|(1<<(i&3))
          if(this.#diagonal===2?!(walkable&sides):(walkable&sides)!==sides)continue
        }
        let x=current.x+dx[i],y=current.y+dy[i]
        if(!this.is_in_bounds(x,y))continue
        let id=(y-p.y)*s.x+(x-p.x)
        if(this.#solid[id])continue
        if(i<4)walkable|=1<<i
        if(jump){
          const next=jump(x,y,dx[i],dy[i])
          if(!next)continue
          x=next.x;y=next.y
          id=(y-p.y)*s.x+(x-p.x)
        }
        const prior=seen.get(id)
        if(prior?.slot===-1)continue
        const cost=distance(x-current.x,y-current.y,this.#cost)
        const g=f(current.g+(jump?cost:f(cost*(this.#weights?.[id]??1))))
        if(prior&&g>=prior.g)continue
        const total=f(g+distance(end.x-x,end.y-y,this.#estimate))
        const point=prior??{x,y,g,total,slot:open.heap.length}
        point.g=g;point.total=total;point.prev=current
        if(!prior)seen.set(id,point)
        open.update(point,point.slot)
      }
    }
    if(!allow_partial_path&&(best.x!==end.x||best.y!==end.y))return []
    const result:Vector2i[]=[]
    for(let step:Point|undefined=best;step;step=step.prev)result.push(new Vector2i(step.x,step.y))
    return result.reverse()
  }
}
