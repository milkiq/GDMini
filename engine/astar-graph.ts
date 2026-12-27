import {RefCounted} from './object.js'
import {Vector2,vectorDistance,vectorDistanceSquared,vectorLengthSquared,vectorDot,markPacked} from './value.js'
import {Frontier} from './astar-frontier.js'

const f=Math.fround
function weight(value:number){
  const v=f(value)
  if(!Number.isFinite(v)||v<0)throw RangeError('Point weight must be finite and nonnegative')
  return v
}

// Godot stores points and directed neighbors in dense tables. Deleting
// an entry moves the last entry into its slot, observable on path ties.
class Table<K,T extends {id:K}> {
  readonly items:T[]=[]
  readonly index=new Map<K,number>()
  get(id:K){const i=this.index.get(id);return i===undefined?undefined:this.items[i]}
  add(p:T){
    if(!this.index.has(p.id)){
      this.index.set(p.id,this.items.length)
      this.items.push(p)
    }
  }
  remove(id:K){
    const i=this.index.get(id)
    if(i===undefined)return
    this.index.delete(id)
    const tail=this.items.pop()!
    if(i<this.items.length){
      this.items[i]=tail
      this.index.set(tail.id,i)
    }
  }
}

class Point<V> {
  readonly outgoing=new Table<number,Point<V>>()
  readonly incoming=new Set<Point<V>>()
  disabled=false
  constructor(readonly id:number,public position:V,public weight:number){}
  connect(other:Point<V>){this.outgoing.add(other);other.incoming.add(this)}
  disconnect(other:Point<V>){this.outgoing.remove(other.id);other.incoming.delete(this)}
}

type Step<V>={point:Point<V>;g:number;total:number;slot:number;prev?:Step<V>}
type Segment<V>={id:string;start:Point<V>;end:Point<V>}
function segmentId(a:number,b:number){return a<b?a+','+b:b+','+a}
type Metric<V>={
  vectorTag:35|36
  zero:()=>V
  distance:(p:V,q:V)=>number
  squared:(p:V,q:V)=>number
  project:(p:V,a:V,b:V)=>V
}

export abstract class AStarGraph<V> extends RefCounted {
  #points=new Table<number,Point<V>>()
  #segments=new Table<string,Segment<V>>()
  readonly #metric:Metric<V>
  protected constructor(metric:Metric<V>){super();this.#metric=metric}
  #capacity=16
  #available=0
  neighbor_filter_enabled=false
  set_neighbor_filter_enabled(v:boolean){this.neighbor_filter_enabled=v}
  is_neighbor_filter_enabled(){return this.neighbor_filter_enabled}
  #point(id:number){
    const p=this.#points.get(id)
    if(!p)throw RangeError('Unknown AStar point '+id)
    return p
  }
  get_available_point_id(){
    while(this.has_point(this.#available))this.#available++
    return this.#available
  }
  add_point(id:number,position:V,weight_scale=1){
    if(!Number.isSafeInteger(id)||id<0)throw RangeError('Invalid AStar point ID')
    const w=weight(weight_scale),old=this.#points.get(id)
    if(old){old.position=position;old.weight=w;return}
    this.#points.add(new Point(id,position,w))
    if(this.get_point_count()>this.#capacity*.75)this.#capacity*=2
  }
  remove_point(id:number){
    const point=this.#point(id)
    for(const target of point.outgoing.items){
      target.incoming.delete(point)
      this.#segments.remove(segmentId(id,target.id))
    }
    for(const source of point.incoming){
      source.outgoing.remove(id)
      this.#segments.remove(segmentId(id,source.id))
    }
    this.#points.remove(id)
    this.#available=id
  }
  has_point(id:number){return this.#points.index.has(id)}
  get_point_position(id:number){return this.#point(id).position}
  set_point_position(id:number,position:V){this.#point(id).position=position}
  get_point_weight_scale(id:number){return this.#point(id).weight}
  set_point_weight_scale(id:number,weight_scale:number){this.#point(id).weight=weight(weight_scale)}
  get_point_connections(id:number){return markPacked(this.#point(id).outgoing.items.map(p=>p.id),31)}
  get_point_ids(){return markPacked(this.#points.items.map(p=>p.id),31)}
  set_point_disabled(id:number,disabled=true){this.#point(id).disabled=disabled}
  is_point_disabled(id:number){return this.#point(id).disabled}
  #syncSegment(a:Point<V>,b:Point<V>){
    const id=segmentId(a.id,b.id)
    this.#segments.remove(id)
    if(a.outgoing.index.has(b.id)||b.outgoing.index.has(a.id))
      this.#segments.add(a.id<b.id?{id,start:a,end:b}:{id,start:b,end:a})
  }
  connect_points(id:number,to_id:number,bidirectional=true){
    if(id===to_id)throw RangeError('Cannot connect a point to itself')
    const a=this.#point(id),b=this.#point(to_id)
    a.connect(b)
    if(bidirectional)b.connect(a)
    this.#syncSegment(a,b)
  }
  disconnect_points(id:number,to_id:number,bidirectional=true){
    const a=this.#point(id),b=this.#point(to_id)
    a.disconnect(b)
    if(bidirectional)b.disconnect(a)
    this.#syncSegment(a,b)
  }
  are_points_connected(id:number,to_id:number,bidirectional=true){
    return !!this.#points.get(id)?.outgoing.index.has(to_id)||
      (bidirectional&&!!this.#points.get(to_id)?.outgoing.index.has(id))
  }
  get_point_count(){return this.#points.items.length}
  get_point_capacity(){return this.#capacity}
  reserve_space(num_nodes:number){
    if(!Number.isSafeInteger(num_nodes)||num_nodes<=0)throw RangeError('Invalid point capacity')
    while(this.#capacity<num_nodes)this.#capacity*=2
  }
  clear(){this.#points=new Table();this.#segments=new Table();this.#available=0}
  get_closest_point(to_position:V,include_disabled=false){
    let id=-1,best=Infinity
    for(const point of this.#points.items){
      if(point.disabled&&!include_disabled)continue
      const d=this.#metric.squared(point.position,to_position)
      if(d<best||d===best&&point.id<id){best=d;id=point.id}
    }
    return id
  }
  get_closest_position_in_segment(to_position:V){
    let result=this.#metric.zero(),best=Infinity
    for(const {start:a,end:b} of this.#segments.items){
      if(a.disabled||b.disabled)continue
      const p=this.#metric.project(to_position,a.position,b.position)
      const d=this.#metric.squared(p,to_position)
      if(d<best){best=d;result=p}
    }
    return result
  }
  _filter_neighbor(_from:number,_neighbor:number){return false}
  _estimate_cost(from:number,end:number){
    return this.#metric.distance(this.#point(from).position,this.#point(end).position)
  }
  _compute_cost(from:number,to:number){
    return this.#metric.distance(this.#point(from).position,this.#point(to).position)
  }
  #route(from:number,to:number,partial:boolean){
    const first=this.#point(from),last=this.#point(to)
    if(first.disabled||last.disabled&&!partial)return []
    const begin:Step<V>={point:first,g:0,total:f(this._estimate_cost(from,to)),slot:0}
    const seen=new Map<Point<V>,Step<V>>([[first,begin]]),open=new Frontier<Step<V>>()
    open.update(begin)
    let best=begin
    while(open.heap.length){
      const current=open.take(),point=current.point
      const estimate=f(current.total-current.g),previous=f(best.total-best.g)
      if(estimate<previous||estimate===previous&&current.g<best.g)best=current
      if(point===last){best=current;break}
      for(const neighbor of point.outgoing.items){
        const prior=seen.get(neighbor)
        if(neighbor.disabled||prior?.slot===-1)continue
        if(this.neighbor_filter_enabled&&this._filter_neighbor(point.id,neighbor.id))continue
        const g=f(current.g+f(f(this._compute_cost(point.id,neighbor.id))*neighbor.weight))
        if(prior&&prior.g<=g)continue
        const total=f(g+f(this._estimate_cost(neighbor.id,to)))
        const step=prior??{point:neighbor,g,total,slot:open.heap.length}
        step.prev=current;step.g=g;step.total=total
        if(!prior)seen.set(neighbor,step)
        open.update(step,step.slot)
      }
    }
    if(!partial&&best.point!==last)return []
    const points:Point<V>[]=[]
    for(let step:Step<V>|undefined=best;step;step=step.prev)points.push(step.point)
    return points.reverse()
  }
  get_point_path(from:number,to:number,allow_partial_path=false){
    return markPacked(this.#route(from,to,allow_partial_path).map(p=>p.position),this.#metric.vectorTag)
  }
  get_id_path(from:number,to:number,allow_partial_path=false){
    return markPacked(this.#route(from,to,allow_partial_path).map(p=>p.id),31)
  }
}

export class AStar2D extends AStarGraph<Vector2> {
  constructor(){
    super({vectorTag:35,zero:()=>new Vector2(),distance:vectorDistance,squared:vectorDistanceSquared,
      project:(p,a,b)=>{
        const v=b.minus(a),length=vectorLengthSquared(v)
        const t=length?f(vectorDot(p.minus(a),v)/length):0
        return t<=0?a:t>=1?b:a.plus(v.times(t))
      }})
  }
}
