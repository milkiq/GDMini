import {CanvasItem,Node2D} from './canvas.js'
import {Transform2D} from './affine.js'
import {alive} from './object.js'
import {tileMapOwner,type Node} from './tree.js'
import {Vector2,Vector2i} from './value.js'
import type {PackedScene} from './resources.js'
import {TileSetSource,H,V,T,none,type TileSet} from './tile-atlas.js'

type SceneEntry={scene:PackedScene|null;placeholder:boolean}
type SceneRow=readonly [number,PackedScene|null,boolean]
const origin=/* @__PURE__ */ new Vector2i()
const valid=(id:number)=>Number.isInteger(id)&&id>=0&&id<4096
const alternative=(id:number)=>id>=0&&id<=32767?id&4095:-1

// Scene collections have a single tile at (0,0). All scene IDs are
// alternatives of this tile, including zero if the author chose that ID.
export class TileSetScenesCollectionSource extends TileSetSource {
  readonly #scenes=new Map<number,SceneEntry>()
  readonly #ids:number[]=[]
  #next:number
  constructor(path='',rows:readonly SceneRow[]=[],next=1){
    super(path)
    this.#next=next
    for(const [id,scene,placeholder] of rows)this.#insert(id,{scene,placeholder})
  }
  #insert(id:number,entry:SceneEntry){
    this.#scenes.set(id,entry)
    this.#ids.push(id)
    this.#ids.sort((a,b)=>a-b)
    while(this.#scenes.has(this.#next))this.#next++
  }
  override get_tiles_count(){return 1}
  override get_tile_id(i:number){return i===0?origin:none}
  override has_tile(coords:Vector2i){return coords.x===0&&coords.y===0}
  override get_alternative_tiles_count(_coords:Vector2i){return this.#ids.length}
  override get_alternative_tile_id(coords:Vector2i,i:number){return this.has_tile(coords)?this.#ids[i]??-1:-1}
  override has_alternative_tile(coords:Vector2i,id:number){return this.has_tile(coords)&&this.has_scene_tile_id(id)}
  get_scene_tiles_count(){return this.#ids.length}
  get_scene_tile_id(i:number){return this.#ids[i]??-1}
  has_scene_tile_id(id:number){return this.#scenes.has(alternative(id))}
  get_next_scene_tile_id(){return this.#next}
  create_scene_tile(scene:PackedScene|null,id=-1){
    if(id<0)id=this.#next
    if(!valid(id)||this.#scenes.has(id))return -1
    this.#insert(id,{scene:null,placeholder:false})
    this.set_scene_tile_scene(id,scene)
    this.emit_changed()
    return id
  }
  set_scene_tile_id(id:number,next:number){
    const entry=this.#scenes.get(id)
    if(!entry||!valid(next)||this.#scenes.has(next))return
    this.#insert(next,entry)
    this.remove_scene_tile(id)
  }
  get_scene_tile_scene(id:number){return this.#scenes.get(alternative(id))?.scene??null}
  set_scene_tile_scene(id:number,scene:PackedScene|null){
    const entry=this.#scenes.get(id)
    if(!entry)return
    entry.scene=scene
    this.emit_changed()
  }
  get_scene_tile_display_placeholder(id:number){return this.#scenes.get(alternative(id))?.placeholder??false}
  set_scene_tile_display_placeholder(id:number,v:boolean){
    const entry=this.#scenes.get(id)
    if(!entry)return
    entry.placeholder=v
    this.emit_changed()
  }
  remove_scene_tile(id:number){
    if(!this.#scenes.delete(id))return
    this.#ids.splice(this.#ids.indexOf(id),1)
    this.emit_changed()
  }
}

type SceneCell={p:Vector2i;source:number;uv:Vector2i;alt:number}
type SceneLayer=Node2D&{enabled:boolean;tile_set:TileSet|null;map_to_local(cell:Vector2i):Vector2;[tileMapOwner]?:Node}

function place(scene:Node,position:Vector2,id:number){
  if(scene instanceof Node2D){
    const h=new Vector2(id&H?-1:1,0),v=new Vector2(0,id&V?-1:1)
    const cell=id&T?new Transform2D(v,h,position):new Transform2D(h,v,position)
    scene.transform=cell.times(scene.transform)
  }else if(scene instanceof CanvasItem&&'position' in scene&&scene.position instanceof Vector2){
    // Control roots receive the cell centre, without Node2D orientation.
    scene.position=position.plus(scene.position)
  }else throw TypeError('A scene tile needs a Node2D or Control root')
}

export class TileSceneInstances {
  readonly #owned=new Map<string,Node>()
  #dirty=new Set<string>()
  #all=true
  #scheduled=false
  constructor(private layer:SceneLayer,private cells:ReadonlyMap<string,SceneCell>){}
  request(id?:string,rebuild=id===undefined){
    if(rebuild)this.#all=true
    else if(id!==undefined&&!this.#all)this.#dirty.add(id)
    if(this.#scheduled||!this.layer.is_inside_tree())return
    this.#scheduled=true
    this.layer.get_tree().defer(()=>{if(this.#scheduled)this.flush()})
  }
  #remove(id:string,parent:Node){
    const root=this.#owned.get(id)
    if(!root)return
    if(root[alive]&&root.get_parent()===parent)root.queue_free()
    this.#owned.delete(id)
  }
  flush(leaving=false){
    this.#scheduled=false
    const layer=this.layer,set=layer.tile_set,parent=layer[tileMapOwner]??layer
    if(leaving||!layer.enabled||!layer.is_inside_tree()||!set){
      for(const id of this.#owned.keys())this.#remove(id,parent)
      this.#dirty.clear()
      this.#all=true
      return
    }
    // A spawned scene can edit the layer in _ready. Keep that work for
    // the next deferred update, separate from this batch.
    const ids=this.#all?new Set([...this.cells.keys(),...this.#owned.keys()]):this.#dirty
    this.#dirty=new Set()
    this.#all=false
    for(const id of ids){
      this.#remove(id,parent)
      const cell=this.cells.get(id)
      if(!cell||cell.source===-1)continue
      const source=set.get_source(cell.source)
      if(!(source instanceof TileSetScenesCollectionSource)||!source.has_tile(cell.uv))continue
      const packed=source.get_scene_tile_scene(cell.alt)
      if(!packed)continue
      if(packed.resource_path)for(let owner:Node|null=parent;owner;owner=owner.get_parent()){
        if(owner.scene_file_path===packed.resource_path)throw Error('Recursive tile scene '+packed.resource_path)
      }
      const scene=packed.instantiate()
      place(scene,layer.map_to_local(cell.p),cell.alt)
      this.#owned.set(id,scene)
      parent.add_child(scene)
    }
  }
}
