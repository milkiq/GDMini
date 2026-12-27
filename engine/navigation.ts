import {Vector2,Rect2,markPacked} from './value.js'
import {objectRID,ridOwner} from './variants.js'
import {Signal,alive} from './object.js'
import {Resource} from './resource.js'
import {Node2D} from './canvas.js'
import {entered,leaving,physicsSystems,type Node,type PhysicsSystem,SceneTree} from './tree.js'
import {compose,inverse,transformPoint} from './affine.js'
import type {Affine} from './ports.js'
import {buildMap,closest,closestOwner,queryPath,type NavigationCells,type RegionGeometry} from './navigation-query.js'
import {executePath,simplifyPath,type NavigationPathQueryParameters2D,type NavigationPathQueryResult2D} from './navigation-path.js'

declare const GDMINI_NAVIGATION_PATH:boolean

type Pair=[number,number]
type Mesh={vertices:Pair[];faces:number[][]}
type Source=['circle'|'capsule'|'box'|'mesh'|'polygon',number|Pair|Pair[],Affine]
type Bake={mesh:Mesh;sources:Source[];mask:number;geometry:number}
type Data={mesh:Mesh;outlines:Pair[][];raster:number;margin:number;connect:boolean;bake?:Bake}
type Native=Record<string,new()=>Node>
type Handle=object|null
const geometry=Symbol('geometry'),revision=Symbol('revision'),baking=Symbol('baking')
const rebake=Symbol('rebake'),notify=Symbol('navigation_polygon_changed')
const vec=([x,y]:Pair)=>new Vector2(x,y)

function validateSources(region:NavigationRegion2D,bake:Bake,types:Native){
  // Inspect only classes present in this game's native factory table.
  // No platform calls, reflection into a game script or source-name routing.
  const native=(node:Node,kind:string)=>!!types[kind]&&node instanceof types[kind]
  let count=0
  const root=inverse(region.globalMatrix())
  const mismatch=()=>new Error('Navigation bake rejected: static source geometry changed')
  function verify(node:Node2D,kind:string,value:number|Vector2|Vector2[]){
    const expected=bake.sources[count++]
    if(!expected||expected[0]!==kind)throw mismatch()
    const [,data,matrix]=expected
    const transform=compose(root,node.globalMatrix())
    if(!transform.every((x,i)=>Math.abs(x-matrix[i])<=1e-5*Math.max(1,Math.abs(x))))throw mismatch()
    if(typeof value==='number'){
      if(value!==data)throw mismatch()
    }else if(value instanceof Vector2){
      if(!value.equals(vec(data as Pair)))throw mismatch()
    }else{
      const points=data as Pair[]
      if(points.length!==value.length||!value.every((p,i)=>p.equals(vec(points[i]))))throw mismatch()
    }
  }
  function visit(n:Node){
    if(n instanceof Node2D){
      if(bake.geometry!==1&&native(n,'Polygon2D'))verify(n,'mesh',(n as Node2D&{polygon:Vector2[]}).polygon)
      if(native(n,'TileMapLayer')){
        const tiles=(n as Node2D&{tile_set?:{get_physics_layers_count():number}}).tile_set
        if(tiles?.get_physics_layers_count())throw mismatch()
      }
      if(bake.geometry!==0&&native(n,'StaticBody2D')&&((n as Node2D&{collision_layer:number}).collision_layer&bake.mask)){
        for(const child of n.get_children()){
          if(!(child instanceof Node2D)||('disabled' in child&&child.disabled))continue
          if(native(child,'CollisionPolygon2D'))verify(child,'polygon',(child as Node2D&{polygon:Vector2[]}).polygon)
          if(native(child,'CollisionShape2D')){
            const shape=(child as Node2D&{shape:{radius:number;height?:number}|{size:Vector2}|{a:Vector2;b:Vector2}|null}).shape
            // Godot ignores zero-width SegmentShape2D when baking polygons.
            if(!shape||'a' in shape)continue
            if('radius' in shape&&shape.height!==undefined)verify(child,'capsule',new Vector2(shape.radius,shape.height))
            else if('radius' in shape)verify(child,'circle',shape.radius)
            else verify(child,'box',shape.size)
          }
        }
      }
    }
    for(const child of n.get_children())visit(child)
  }
  visit(region)
  if(count!==bake.sources.length)throw mismatch()
}

export class NavigationPolygon extends Resource {
  #mesh:Mesh
  #data:Data
  #types:Native
  [revision]=0;
  [baking]=false;
  constructor(data:Data={mesh:{vertices:[],faces:[]},outlines:[],raster:1,margin:1,connect:true},path='',types:Native={}){
    super(path)
    this.#data=data;this.#mesh=data.mesh;this.#types=types
  }
  get vertices(){return this.get_vertices()}
  get_vertices(){return markPacked(this.#mesh.vertices.map(vec),35)}
  get_polygon_count(){return this.#mesh.faces.length}
  get_polygon(i:number){
    if(!this.#mesh.faces[i])throw RangeError('Navigation polygon index')
    return markPacked(this.#mesh.faces[i].slice(),30)
  }
  get_outline_count(){return this.#data.outlines.length}
  get_outline(i:number){
    if(!this.#data.outlines[i])throw RangeError('Navigation outline index')
    return markPacked(this.#data.outlines[i].map(vec),35)
  }
  [geometry](region:NavigationRegion2D,transform:Affine):RegionGeometry{
    return {vertices:this.#mesh.vertices.map(p=>transformPoint(transform,vec(p))),rid:region.get_rid(),
      faces:this.#mesh.faces,layers:region.enabled?region.navigation_layers:0,raster:this.#data.raster,
      margin:this.#data.margin,connect:this.#data.connect&&region.use_edge_connections}
  }
  [rebake](region:NavigationRegion2D,threaded:boolean){
    const bake=this.#data.bake
    if(!bake)throw Error('NavigationPolygon has no offline bake for this scene')
    if(this[baking])throw Error('NavigationPolygon bake already in progress')
    if(!region.is_inside_tree())throw Error('Cannot bake a detached region')
    validateSources(region,bake,this.#types)
    const tree=region.get_tree()
    this[baking]=true
    const finish=()=>{
      this[baking]=false
      if(!region[alive]||!region.is_inside_tree()||tree!==region.get_tree()||region.navigation_polygon!==this)return
      this.#mesh=bake.mesh;this[revision]++
      // Godot's bake callback precedes the resource's changed notification.
      region.bake_finished.emit()
      for(const peer of world(tree).regions)if(peer.navigation_polygon===this)peer[notify]()
    }
    if(threaded)tree.defer(finish)
    else finish()
  }
}

type Snapshot={polygon:NavigationPolygon|null;revision:number;transform:Affine;enabled:boolean;layers:number;connect:boolean}
const maps=new WeakMap<object,World>(),worlds=new WeakMap<SceneTree,World>()
class World implements PhysicsSystem {
  readonly whilePaused=true
  readonly handle:object
  readonly regions=new Set<NavigationRegion2D>()
  readonly agents=new Set<object>()
  iteration=0
  cells:NavigationCells=[]
  #snapshot=new Map<NavigationRegion2D,Snapshot>()
  constructor(readonly tree:SceneTree){
    this.handle=objectRID(tree)
    maps.set(this.handle,this)
  }
  flushQueries(){}
  step(){
    let dirty=this.#snapshot.size!==this.regions.size
    for(const region of this.regions){
      const old=this.#snapshot.get(region),transform=region.globalMatrix(),polygon=region.navigation_polygon
      if(!old||old.enabled!==region.enabled||old.polygon!==polygon||old.revision!==(polygon?.[revision]??0)||
          old.layers!==region.navigation_layers||old.connect!==region.use_edge_connections||
          !transform.every((v,i)=>v===old.transform[i])){dirty=true;break}
    }
    if(!dirty)return
    const geometryList:RegionGeometry[]=[]
    const next=new Map<NavigationRegion2D,Snapshot>()
    for(const region of this.regions){
      const transform=region.globalMatrix(),polygon=region.navigation_polygon
      next.set(region,{polygon,transform,revision:polygon?.[revision]??0,enabled:region.enabled,
        layers:region.navigation_layers,connect:region.use_edge_connections})
      // 4.8 filters disabled owners during path search. The unfiltered
      // map_get_closest_point still inspects their synchronized geometry.
      if(polygon)geometryList.push(polygon[geometry](region,transform))
    }
    this.cells=buildMap(geometryList)
    this.#snapshot=next
    this.iteration=this.iteration===0xffffffff?1:this.iteration+1
    if(!this.regions.size)this.tree[physicsSystems].delete(this)
  }
}
function world(tree:SceneTree){
  let map=worlds.get(tree)
  if(!map){map=new World(tree);worlds.set(tree,map)}
  return map
}
export function navigationAgents(tree:SceneTree){return world(tree).agents}
function resolve(id:Handle,requireSync=true){
  const owner=id&&ridOwner(id)
  const map=id&&(maps.get(id)??(owner instanceof SceneTree?world(owner):null))
  if(!map)throw TypeError('Invalid navigation RID')
  if(requireSync&&!map.iteration)throw Error('Navigation map queried before first synchronization')
  return map
}

export class NavigationServer2D {
  private constructor(){}
  static map_get_iteration_id(map:Handle){return resolve(map,false).iteration}
  static map_get_closest_point(map:Handle,point:Vector2){return closest(resolve(map).cells,point)}
  static map_get_closest_point_owner(map:Handle,point:Vector2){return closestOwner(resolve(map).cells,point)}
  static map_get_regions(map:Handle){return Array.from(resolve(map,false).regions,r=>r.get_rid())}
  static map_get_agents(map:Handle){return Array.from(resolve(map,false).agents)}
  static map_get_path(map:Handle,origin:Vector2,destination:Vector2,optimize:boolean,layers=1){
    return markPacked(queryPath(resolve(map).cells,origin,destination,optimize,layers),35)
  }
  static query_path(q:NavigationPathQueryParameters2D,out:NavigationPathQueryResult2D,callback?:()=>void){
    if(typeof GDMINI_NAVIGATION_PATH==='undefined'||GDMINI_NAVIGATION_PATH){
      executePath(resolve(q.map,false).cells,q,out)
      callback?.()
    }
  }
  static simplify_path(path:Vector2[],epsilon:number){
    if(typeof GDMINI_NAVIGATION_PATH==='undefined'||GDMINI_NAVIGATION_PATH)return simplifyPath(path,epsilon)
    throw Error('Navigation path processing not linked')
  }
}

function bit(index:number){
  if(!Number.isInteger(index)||index<1||index>32)throw RangeError('Navigation layer 1..32')
  return 1<<(index-1)
}

export class NavigationRegion2D extends Node2D {
  #polygon:NavigationPolygon|null=null
  #layers=1
  readonly navigation_polygon_changed=new Signal(this)
  readonly bake_finished=new Signal(this)
  enabled=true
  use_edge_connections=true;
  [entered](){
    const tree=this.get_tree(),map=world(tree)
    map.regions.add(this)
    tree[physicsSystems].add(map)
  }
  [leaving](){world(this.get_tree()).regions.delete(this)}
  [notify](){this.navigation_polygon_changed.emit()}
  get_rid(){return objectRID(this)}
  get_region_rid(){return this.get_rid()}
  get_bounds(){
    const vertices=this.#polygon?.get_vertices()
    if(!vertices?.length)return new Rect2()
    const m=this.globalMatrix()
    let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity
    for(const v of vertices){
      const p=transformPoint(m,v)
      x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y)
    }
    return new Rect2(new Vector2(x,y),new Vector2(right-x,bottom-y))
  }
  get_navigation_map():Handle{return this.is_inside_tree()?world(this.get_tree()).handle:null}
  get navigation_polygon(){return this.#polygon}
  set navigation_polygon(value:NavigationPolygon|null){
    if(value!==null&&!(value instanceof NavigationPolygon))throw TypeError('Expected NavigationPolygon')
    this.#polygon=value
    this[notify]()
  }
  get_navigation_polygon(){return this.navigation_polygon}
  set_navigation_polygon(value:NavigationPolygon|null){this.navigation_polygon=value}
  get navigation_layers(){return this.#layers}
  set navigation_layers(value:number){this.#layers=value>>>0}
  set_navigation_layers(v:number){this.navigation_layers=v}
  get_navigation_layers(){return this.navigation_layers}
  get_navigation_layer_value(layer:number){return !!(this.navigation_layers&bit(layer))}
  set_navigation_layer_value(layer:number,on:boolean){
    this.navigation_layers=on?this.navigation_layers|bit(layer):this.navigation_layers&~bit(layer)
  }
  set_enabled(v:boolean){this.enabled=v}
  is_enabled(){return this.enabled}
  set_use_edge_connections(v:boolean){this.use_edge_connections=v}
  get_use_edge_connections(){return this.use_edge_connections}
  is_baking(){return !!this.#polygon?.[baking]}
  bake_navigation_polygon(onThread=true){
    if(!this.#polygon)throw Error('NavigationPolygon required for baking')
    this.#polygon[rebake](this,onThread)
  }
}
