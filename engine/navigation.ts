import {Vector2,Rect2,markPacked} from './value.js'
import {objectRID} from './variants.js'
import {Signal,alive,watchDispose} from './object.js'
import {Resource} from './resource.js'
import {Node2D,observeTransform} from './canvas.js'
import {entered,leaving,type Node,type SceneTree} from './tree.js'
import {compose,inverse,transformPoint} from './affine.js'
import type {Affine} from './ports.js'
import {MapServer,NavRegion,bounds,cost,nodeMap,resolveMap,resolveRegion,runtime,type Handle,type Mesh,type MapDefaults} from './navigation-map.js'
import {AvoidanceServer} from './navigation-avoidance.js'
import {LinkServer} from './navigation-link.js'
import {convexParts} from './polygon-partition.js'
import {executePath,simplifyPath,type NavigationPathQueryParameters2D,type NavigationPathQueryResult2D} from './navigation-path.js'

declare const GDMINI_NAVIGATION_PATH:boolean
declare const GDMINI_NAVIGATION_AVOIDANCE:boolean
declare const GDMINI_NAVIGATION_LINK:boolean
declare const GDMINI_NAVIGATION_OUTLINES:boolean
declare const GDMINI_TILEMAP:boolean

type Pair=[number,number]
type Source=['circle'|'capsule'|'box'|'mesh'|'polygon',number|Pair|Pair[],Affine]
type Bake={mesh:Mesh;sources:Source[];mask:number;geometry:number}
type Data=MapDefaults&{mesh:Mesh;outlines:Pair[][];bake?:Bake;radius?:number;border?:number;polygonCell?:number}
type Native=Record<string,new()=>Node>
const submit=Symbol('submit'),baking=Symbol('baking'),rebake=Symbol('rebake')
const vec=([x,y]:Pair)=>new Vector2(x,y)
const pair=(p:Vector2):Pair=>[p.x,p.y]
const copyMesh=(mesh:Mesh)=>({vertices:mesh.vertices.slice(),faces:mesh.faces.slice()})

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
      if(native(n,'TileMapLayer')||((typeof GDMINI_TILEMAP==='undefined'||GDMINI_TILEMAP)&&native(n,'TileMap'))){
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
  #outlines:Pair[][]
  #data?:Data
  #types:Native
  #edited=false
  #cell=1
  #border=0
  #radius=10;
  [baking]=false;
  constructor(data?:Data,path='',types:Native={}){
    super(path)
    this.#data=data;this.#types=types
    this.#mesh=data?copyMesh(data.mesh):{vertices:[],faces:[]}
    this.#outlines=data?.outlines.slice()??[]
    this.#cell=data?.polygonCell??1;this.#border=data?.border??0;this.#radius=data?.radius??10
  }
  override duplicate(_deep=false){
    const copy=new NavigationPolygon(this.#data,'',this.#types)
    copy.#mesh=copyMesh(this.#mesh);copy.#outlines=this.#outlines.slice();copy.#edited=this.#edited
    copy.#cell=this.#cell;copy.#border=this.#border;copy.#radius=this.#radius
    return copy
  }
  get cell_size(){return this.#cell}
  set cell_size(value:number){this.#cell=Math.fround(value);this.#edited=true}
  set_cell_size(value:number){this.cell_size=value}
  get_cell_size(){return this.cell_size}
  get agent_radius(){return this.#radius}
  set agent_radius(value:number){if(value>=0){this.#radius=Math.fround(value);this.#edited=true}}
  set_agent_radius(value:number){this.agent_radius=value}
  get_agent_radius(){return this.agent_radius}
  get border_size(){return this.#border}
  set border_size(value:number){if(value>=0){this.#border=Math.fround(value);this.#edited=true}}
  set_border_size(value:number){this.border_size=value}
  get_border_size(){return this.border_size}
  get vertices(){return this.get_vertices()}
  set vertices(points:Vector2[]){this.set_vertices(points)}
  set_vertices(points:Vector2[]){this.#mesh.vertices=points.map(pair)}
  get_vertices(){return markPacked(this.#mesh.vertices.map(vec),35)}
  get polygons(){return this.#mesh.faces.map(face=>markPacked(face.slice(),30))}
  set polygons(faces:number[][]){this.#mesh.faces=faces.map(face=>face.slice())}
  add_polygon(face:number[]){this.#mesh.faces.push(face.slice())}
  get_polygon_count(){return this.#mesh.faces.length}
  get_polygon(i:number){return markPacked(this.#mesh.faces[i]?.slice()??[],30)}
  clear_polygons(){this.#mesh.faces=[]}
  clear(){this.#mesh={vertices:[],faces:[]}}
  get outlines(){return this.#outlines.map(p=>markPacked(p.map(vec),35))}
  set outlines(points:Vector2[][]){this.#outlines=points.map(o=>o.map(pair));this.#edited=true}
  add_outline(points:Vector2[]){this.add_outline_at_index(points,this.#outlines.length)}
  add_outline_at_index(points:Vector2[],index:number){
    if(index<0||index>this.#outlines.length)throw RangeError('Navigation outline index')
    this.#outlines.splice(index,0,points.map(pair));this.#edited=true
  }
  get_outline_count(){return this.#outlines.length}
  set_outline(index:number,points:Vector2[]){
    if(!this.#outlines[index])throw RangeError('Navigation outline index')
    this.#outlines[index]=points.map(pair);this.#edited=true
  }
  get_outline(i:number){return markPacked(this.#outlines[i]?.map(vec)??[],35)}
  remove_outline(index:number){
    if(!this.#outlines[index])throw RangeError('Navigation outline index')
    this.#outlines.splice(index,1);this.#edited=true
  }
  clear_outlines(){this.#outlines=[];this.#edited=true}
  make_polygons_from_outlines(){
    if(typeof GDMINI_NAVIGATION_OUTLINES!=='undefined'&&!GDMINI_NAVIGATION_OUTLINES)
      throw Error('Navigation outline partitioning not linked')
    const points:Pair[]=[],faces:number[][]=[],indices=new Map<string,number>()
    const input=this.#outlines.filter(o=>o.length>=3)
    // A nested contour must not silently turn a non-walkable hole into a walkable face.
    for(const contour of input){
      const [x,y]=contour[0]
      for(const other of input){
        if(other===contour)continue
        let inside=false
        for(let i=0,j=other.length-1;i<other.length;j=i++){
          const [a,b]=other[i],[c,d]=other[j]
          if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside
        }
        if(inside)throw Error('Nested navigation outlines require a baked polygon')
      }
      const parts=convexParts(contour.map(vec))
      if(!parts.length)throw Error('Invalid navigation outline')
      for(const part of parts)faces.push(part.map(p=>{
        const key=p.x+','+p.y
        if(!indices.has(key)){indices.set(key,points.length);points.push(pair(p))}
        return indices.get(key)!
      }))
    }
    this.#mesh={vertices:points,faces}
    this.emit_changed()
  }
  [submit](r:NavRegion){
    // Server-assigned resources are read on the next region iteration. A
    // later edit by itself does not invalidate an already synchronized mesh.
    r.source=()=>this.#mesh
    r.defaults=this.#data
    r.dirty=true
  }
  [rebake](region:NavigationRegion2D,threaded:boolean){
    const bake=this.#data?.bake
    if(!bake||this.#edited)throw Error('NavigationPolygon has no offline bake for this scene')
    if(this[baking])throw Error('NavigationPolygon bake already in progress')
    if(!region.is_inside_tree())throw Error('Cannot bake a detached region')
    validateSources(region,bake,this.#types)
    const tree=region.get_tree()
    this[baking]=true
    const finish=()=>{
      this[baking]=false
      if(!region[alive]||!region.is_inside_tree()||tree!==region.get_tree()||region.navigation_polygon!==this)return
      this.#mesh=copyMesh(bake.mesh)
      // Godot's bake callback precedes the resource's changed notification.
      region.bake_finished.emit()
      this.emit_changed()
    }
    if(threaded)tree.defer(finish)
    else finish()
  }
}

const ServerBase=(typeof GDMINI_NAVIGATION_AVOIDANCE==='undefined'||GDMINI_NAVIGATION_AVOIDANCE?
  AvoidanceServer:typeof GDMINI_NAVIGATION_LINK==='undefined'||GDMINI_NAVIGATION_LINK?
    LinkServer:MapServer) as typeof AvoidanceServer
export class NavigationServer2D extends ServerBase {
  static forTree(tree:SceneTree):typeof NavigationServer2D{
    const server=runtime(tree)
    return class extends NavigationServer2D {static override get scope(){return server}}
  }
  static region_set_navigation_polygon(id:Handle,polygon:NavigationPolygon|null){
    const r=resolveRegion(id)
    if(polygon)polygon[submit](r)
    else{r.source=undefined;r.defaults=undefined;r.dirty=true}
  }
  static query_path(q:NavigationPathQueryParameters2D,out:NavigationPathQueryResult2D,callback?:()=>void){
    if(typeof GDMINI_NAVIGATION_PATH==='undefined'||GDMINI_NAVIGATION_PATH){
      executePath(resolveMap(q.map).cells,q,out)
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
  readonly #region=new NavRegion(objectRID(this))
  #polygon:NavigationPolygon|null=null
  #override:Handle=null
  #layers=1
  #enabled=true
  #connect=true
  #enter=0
  #travel=1
  readonly navigation_polygon_changed=new Signal(this)
  readonly bake_finished=new Signal(this)
  constructor(){
    super()
    observeTransform(this)
    this.#region.options.ownerId=this.get_instance_id?.()??0
    watchDispose(this,()=>{
      this.#polygon?.changed.disconnect(this.#resubmit)
      this.#region.queue(()=>this.#region.dispose())
    })
  }
  override [entered](){
    super[entered]()
    const tree=this.get_tree(),map=nodeMap(tree,this.#override),r=this.#region
    r.server=map.server
    r.readTransform=()=>this.globalMatrix()
    r.observe(true)
    r.options.enabled=this.enabled
    r.queue(()=>r.setMap(map))
  }
  override [leaving](){
    this.#region.queue(()=>this.#region.setMap(null))
    this.#region.readTransform=undefined
    super[leaving]()
  }
  get_rid(){return this.#region.rid}
  get_region_rid(){return this.get_rid()}
  get_bounds(){
    const m=this.globalMatrix()
    return bounds(this.#polygon?.get_vertices().map(p=>transformPoint(m,p))??[])
  }
  get_navigation_map():Handle{return this.#override??(this.is_inside_tree()?objectRID(this.get_tree()):null)}
  set_navigation_map(map:Handle){
    if(this.#override===map)return
    const dest=map?(this.is_inside_tree()?nodeMap(this.get_tree(),map):resolveMap(map)):null
    this.#override=map
    if(dest)this.#region.server=dest.server
    this.#region.queue(()=>this.#region.setMap(dest))
  }
  #resubmit=()=>{
    NavigationServer2D.region_set_navigation_polygon(this.get_rid(),this.#polygon)
    this.navigation_polygon_changed.emit()
  }
  get navigation_polygon(){return this.#polygon}
  set navigation_polygon(value:NavigationPolygon|null){
    if(value!==null&&!(value instanceof NavigationPolygon))throw TypeError('Expected NavigationPolygon')
    this.#polygon?.changed.disconnect(this.#resubmit)
    this.#polygon=value
    value?.changed.connect(this.#resubmit)
    this.#resubmit()
  }
  get_navigation_polygon(){return this.navigation_polygon}
  set_navigation_polygon(value:NavigationPolygon|null){this.navigation_polygon=value}
  get navigation_layers(){return this.#layers}
  set navigation_layers(value:number){this.#layers=value>>>0;this.#region.set('layers',this.#layers)}
  set_navigation_layers(v:number){this.navigation_layers=v}
  get_navigation_layers(){return this.navigation_layers}
  get_navigation_layer_value(layer:number){return !!(this.navigation_layers&bit(layer))}
  set_navigation_layer_value(layer:number,on:boolean){
    this.navigation_layers=on?this.navigation_layers|bit(layer):this.navigation_layers&~bit(layer)
  }
  get enabled(){return this.#enabled}
  set enabled(v:boolean){this.#enabled=v;this.#region.set('enabled',v)}
  set_enabled(v:boolean){this.enabled=v}
  is_enabled(){return this.enabled}
  get use_edge_connections(){return this.#connect}
  set use_edge_connections(v:boolean){this.#connect=v;this.#region.set('connect',v)}
  set_use_edge_connections(v:boolean){this.use_edge_connections=v}
  get_use_edge_connections(){return this.use_edge_connections}
  get enter_cost(){return this.#enter}
  set enter_cost(v:number){this.#enter=cost(v);this.#region.set('enterCost',this.#enter)}
  set_enter_cost(v:number){this.enter_cost=v}
  get_enter_cost(){return this.enter_cost}
  get travel_cost(){return this.#travel}
  set travel_cost(v:number){this.#travel=cost(v);this.#region.set('travelCost',this.#travel)}
  set_travel_cost(v:number){this.travel_cost=v}
  get_travel_cost(){return this.travel_cost}
  is_baking(){return !!this.#polygon?.[baking]}
  bake_navigation_polygon(onThread=true){
    if(!this.#polygon)throw Error('NavigationPolygon required for baking')
    this.#polygon[rebake](this,onThread)
  }
}
