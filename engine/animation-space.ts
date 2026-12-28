import {delaunay} from './geometry-queries.js'
import {Signal,alive} from './object.js'
import {Vector2,vectorDistanceSquared,vectorDot} from './value.js'
import {AnimationNodeAnimation,AnimationRootNode,stopped,type Binding,type Parameters} from './animation-graph.js'

const f=Math.fround
type Position=number|Vector2
type Point<T>=[name:string,node:AnimationRootNode,pos:T]
type Triangle=[number,number,number]

abstract class BlendSpace<T extends Position> extends AnimationRootNode {
  static readonly BLEND_MODE_INTERPOLATED=0
  static readonly BLEND_MODE_DISCRETE=1
  static readonly BLEND_MODE_DISCRETE_CARRY=2
  static readonly SYNC_MODE_NONE=0
  static readonly SYNC_MODE_INDEPENDENT=1
  static readonly SYNC_MODE_CYCLIC_MUTABLE=2
  static readonly SYNC_MODE_CYCLIC_CONSTANT=3
  constructor(path:string,readonly points:Point<T>[],public blend_mode:number,public sync_mode:number,
              public cyclic_length:number,readonly zero:T){
    super(path)
    for(const [,node] of points)this.attachNode(node)
  }
  get sync(){return this.sync_mode!==0}
  set sync(v:boolean){this.sync_mode=v?1:0}
  is_using_sync(){return this.sync}
  set_use_sync(v:boolean){this.sync=v}
  get_sync_mode(){return this.sync_mode}
  set_sync_mode(v:number){this.sync_mode=v}
  get_blend_mode(){return this.blend_mode}
  set_blend_mode(v:number){this.blend_mode=v}
  get_cyclic_length(){return this.cyclic_length}
  set_cyclic_length(v:number){this.cyclic_length=v}
  get_blend_point_count(){return this.points.length}
  get_blend_point_name(i:number){return this.points[i]?.[0]??''}
  find_blend_point_by_name(name:string){return this.points.findIndex(p=>p[0]===name)}
  get_blend_point_node(i:number){return this.points[i]?.[1]??null}
  get_blend_point_position(i:number){return this.points[i]?.[2]??this.zero}
  set_blend_point_name(i:number,name:string){
    const point=this.points[i]
    if(!point||!name||/[.:/]/.test(name)||this.find_blend_point_by_name(name)!==-1)return
    const old=point[0]
    point[0]=name
    this.__revision++
    this.animation_node_renamed.emit(this.get_instance_id(),old,name)
  }
  set_blend_point_position(i:number,value:T){
    if(!this.points[i])return
    this.points[i][2]=value
  }
  set_blend_point_node(i:number,node:AnimationRootNode){
    const point=this.points[i]
    if(!point||!(node instanceof AnimationRootNode))return
    this.attachNode(node)
    this.detachNode(point[1])
    point[1]=node
    this.structureChanged(false)
  }
  remove_blend_point(i:number){
    if(!this.points[i])return
    const [name,node]=this.points.splice(i,1)[0]
    this.detachNode(node)
    this.__revision++
    this.animation_node_removed.emit(this.get_instance_id(),name)
    this.tree_changed.emit()
  }
  reorder_blend_point(from:number,to:number){
    if(from===to||!this.points[from]||!this.points[to])return
    const old=this.points[from]
    this.points[from]=this.points[to]
    this.points[to]=old
    this.structureChanged(false)
  }
  add_blend_point(node:AnimationRootNode,pos:T,at=-1,name=''){
    if(at===-1)at=this.points.length
    if(!name)name=String(this.points.length)
    if(at<0||at>this.points.length||this.points.length>=64||!(node instanceof AnimationRootNode)||node===this||
       /[/:]/.test(name)||this.find_blend_point_by_name(name)!==-1)throw Error('Invalid blend point '+name)
    this.attachNode(node)
    this.points.splice(at,0,[name,node,pos])
    this.structureChanged(false)
  }
  protected abstract interpolate(pos:T,weights:number[]):void
  __create(key:string,params:Parameters):Binding{
    const path=key+'blend_position',n=this.points.length
    if(!n)throw Error('Empty blend space')
    params.set(path,this.zero)
    let last=-1
    const weights=new Array<number>(n),lengths=new Array<number>(n)
    return {children:this.points,evaluate:(frame,input)=>{
      if(n===1&&typeof this.zero==='number')return input(0,1,frame)
      const pos=params.get(path) as T,sync=this.sync_mode,mode=this.blend_mode
      weights.fill(0)
      let closest=-1
      if(mode===0){
        this.interpolate(pos,weights)
        for(let i=0;i<n;i++)if(weights[i]>0&&(closest<0||weights[i]>=weights[closest]))closest=i
      }else{
        let best=Infinity
        for(let i=0;i<n;i++){
          const p=this.points[i][2]
          const d=typeof p==='number'?Math.abs(p-(pos as number)):vectorDistanceSquared(p,pos as Vector2)
          if(d<best){closest=i;best=d}
        }
        weights[closest]=1
      }
      if(closest<0)return stopped
      let cycle=this.cyclic_length
      if(sync>=2){
        let weighted=0,total=0
        for(let i=0;i<n;i++){
          if(!(this.points[i][1] instanceof AnimationNodeAnimation))throw Error('Cyclic blending requires animation leaves')
          const length=input(i,0,{...frame,test:true}).length
          lengths[i]=length
          if(length>1e-5){weighted+=weights[i]*length;total+=weights[i]}
        }
        if(sync===2)cycle=total?weighted/total:0
      }
      let time=stopped
      const carry=last!==-1&&last!==closest&&mode===2&&sync<2
      if(carry){
        const from=input(last,0,{delta:frame.delta,test:true})
        time=input(closest,1,{...frame,seek:from.position,reverse:from.reverse})
      }
      for(let i=0;i<n;i++){
        if(i===closest&&carry||!sync&&weights[i]<1e-5)continue
        const t=input(i,weights[i],sync<2?frame:{...frame,delta:cycle>1e-5?frame.delta*lengths[i]/cycle:0})
        if(i===closest)time=t
      }
      if(!frame.test)last=closest
      return time
    }}
  }
}

export class AnimationNodeBlendSpace1D extends BlendSpace<number> {
  #min:number
  #max:number
  #snap:number
  value_label:string
  constructor(path='',points:Point<number>[]=[],mode=0,sync=0,cycle=0,
              bounds:[number,number,number,string]=[-1,1,.1,'value']){
    super(path,points,mode,sync,cycle,0)
    this.#min=f(bounds[0])
    this.#max=f(bounds[1])
    this.#snap=f(bounds[2])
    this.value_label=bounds[3]
  }
  get min_space(){return this.#min}
  set min_space(v:number){this.#min=f(v)>=this.#max?f(this.#max-1):f(v)}
  get max_space(){return this.#max}
  set max_space(v:number){this.#max=f(v)<=this.#min?f(this.#min+1):f(v)}
  get snap(){return this.#snap}
  set snap(v:number){this.#snap=f(v)}
  set_min_space(v:number){this.min_space=v}
  get_min_space(){return this.min_space}
  set_max_space(v:number){this.max_space=v}
  get_max_space(){return this.max_space}
  set_snap(v:number){this.snap=v}
  get_snap(){return this.snap}
  set_value_label(v:string){this.value_label=v}
  get_value_label(){return this.value_label}
  protected interpolate(pos:number,w:number[]){
    let a=-1,b=-1
    for(let i=0;i<w.length;i++){
      const x=this.points[i][2]
      if(x<=pos){if(a<0||x>this.points[a][2])a=i}
      else if(b<0||x<this.points[b][2])b=i
    }
    if(a<0||b<0)w[Math.max(a,b)]=1
    else{
      const lo=this.points[a][2],hi=this.points[b][2]
      w[b]=f(f(pos-lo)/f(hi-lo));w[a]=f(1-w[b])
    }
  }
}

export class AnimationNodeBlendSpace2D extends BlendSpace<Vector2> {
  readonly triangles_updated=new Signal(this)
  #dirty=false
  #auto:boolean
  #min:Vector2
  #max:Vector2
  snap:Vector2
  x_label:string
  y_label:string
  constructor(path='',points:Point<Vector2>[]=[],mode=0,sync=0,cycle=0,
              private triangles:Triangle[]=[],auto=true,
              bounds:[[number,number],[number,number],[number,number],string,string]=[[-1,-1],[1,1],[.1,.1],'x','y']){
    super(path,points,mode,sync,cycle,new Vector2())
    this.#auto=auto
    this.#min=new Vector2(...bounds[0])
    this.#max=new Vector2(...bounds[1])
    this.snap=new Vector2(...bounds[2])
    this.x_label=bounds[3]
    this.y_label=bounds[4]
  }
  get min_space(){return this.#min}
  set min_space(v:Vector2){
    const {x,y}=this.#max
    this.#min=new Vector2(v.x>=x?x-1:v.x,v.y>=y?y-1:v.y)
  }
  get max_space(){return this.#max}
  set max_space(v:Vector2){
    const {x,y}=this.#min
    this.#max=new Vector2(v.x<=x?x+1:v.x,v.y<=y?y+1:v.y)
  }
  set_min_space(v:Vector2){this.min_space=v}
  get_min_space(){return this.min_space}
  set_max_space(v:Vector2){this.max_space=v}
  get_max_space(){return this.max_space}
  set_snap(v:Vector2){this.snap=v}
  get_snap(){return this.snap}
  set_x_label(v:string){this.x_label=v}
  get_x_label(){return this.x_label}
  set_y_label(v:string){this.y_label=v}
  get_y_label(){return this.y_label}
  get auto_triangles(){return this.#auto}
  set auto_triangles(value:boolean){
    if(value===this.#auto)return
    this.#auto=value
    if(value)this.#queue()
    else this.#dirty=false
  }
  get_auto_triangles(){return this.auto_triangles}
  set_auto_triangles(v:boolean){this.auto_triangles=v}
  get_triangle_count(){return this.triangles.length}
  get_triangle_point(i:number,j:number){this.#triangulate();return this.triangles[i]?.[j]??-1}
  remove_triangle(i:number){if(this.triangles[i])this.triangles.splice(i,1)}
  set_blend_point_position(i:number,value:Vector2){
    if(!this.points[i])return
    super.set_blend_point_position(i,value)
    this.#queue()
  }
  remove_blend_point(i:number){
    if(!this.points[i])return
    this.triangles=this.triangles.filter(t=>!t.includes(i))
    for(const t of this.triangles)for(let j=0;j<3;j++)if(t[j]>i)t[j]--
    super.remove_blend_point(i)
  }
  reorder_blend_point(from:number,to:number){
    if(from===to||!this.points[from]||!this.points[to])return
    // Godot swaps the two slots and keeps each triangle's corner order.
    for(const t of this.triangles)for(let i=0;i<3;i++)t[i]=t[i]===from?to:t[i]===to?from:t[i]
    this.#queue()
    super.reorder_blend_point(from,to)
    this.triangles_updated.emit()
  }
  add_triangle(x:number,y:number,z:number,at=-1){
    const t:Triangle=[x,y,z]
    t.sort((a,b)=>a-b)
    if(t[0]<0||t[2]>=this.points.length||new Set(t).size!==3||
       this.triangles.some(v=>v.every((id,i)=>t[i]===id)))throw Error('Invalid blend triangle')
    this.triangles.splice(at<0?this.triangles.length:at,0,t)
  }
  add_blend_point(node:AnimationRootNode,pos:Vector2,at=-1,name=''){
    super.add_blend_point(node,pos,at,name)
    if(this.auto_triangles)this.#queue()
    else if(at>=0)for(const t of this.triangles)for(let i=0;i<3;i++)if(t[i]>=at)t[i]++
  }
  #queue(){
    if(!this.#auto||this.#dirty)return
    this.#dirty=true
    // Coalesce edits from the same script turn. A read of a corner or a
    // blend sample consumes the pending update synchronously.
    Promise.resolve().then(()=>{if(this[alive])this.#triangulate()})
  }
  #triangulate(){
    if(!this.#dirty||!this.#auto)return
    this.#dirty=false
    const ids=this.points.length<3?[]:delaunay(this.points.map(p=>p[2]))
    this.triangles=[]
    for(let i=0;i<ids.length;i+=3)this.add_triangle(ids[i],ids[i+1],ids[i+2])
    this.triangles_updated.emit()
  }
  protected interpolate(p:Vector2,w:number[]){
    this.#triangulate()
    // Inside the mesh use barycentric weights. Outside it project to the
    // nearest edge, including manually authored gaps in the triangulation.
    let best=Infinity,first=-1,second=-1,ratio=0
    for(const t of this.triangles){
      const [a,b,c]=t,origin=this.points[a][2]
      const u=this.points[b][2].minus(origin),v=this.points[c][2].minus(origin),d=p.minus(origin)
      const uu=vectorDot(u,u),uv=vectorDot(u,v),vv=vectorDot(v,v),du=vectorDot(d,u),dv=vectorDot(d,v)
      const det=f(f(uu*vv)-f(uv*uv))
      if(det){
        const x=f(f(f(vv*du)-f(uv*dv))/det),y=f(f(f(uu*dv)-f(uv*du))/det),z=f(f(1-x)-y)
        if(x>=0&&y>=0&&z>=0){w[a]=z;w[b]=x;w[c]=y;return}
      }
      for(let i=0;i<3;i++){
        const j=t[i],k=t[(i+1)%3],from=this.points[j][2],edge=this.points[k][2].minus(from)
        const len=vectorDot(edge,edge)
        const r=len?Math.min(1,Math.max(0,f(vectorDot(p.minus(from),edge)/len))):0
        const distance=vectorDistanceSquared(p,from.plus(edge.times(r)))
        if(distance<best){best=distance;first=j;second=k;ratio=r}
      }
    }
    if(first>=0){w[first]=f(1-ratio);w[second]=ratio}
  }
}
