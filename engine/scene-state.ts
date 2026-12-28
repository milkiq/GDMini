import {RefCounted} from './object.js'
import {markPacked} from './value.js'

// These are local rows from PackedScene.get_state(), before instance
// expansion or overlaid values. They never reference a live node.
type Row={
  name:string;type:string;path:string;parent:string;owner?:string;index:number
  groups?:readonly string[];instance?:string;props:readonly string[]
}
type Connection={from:string;to:string;signal:string;method:string;flags?:number}
export type StateLayout={
  nodes:readonly Row[];connections:readonly Connection[];base?:string
  values?:readonly (readonly unknown[])[]
}
interface Packed {get_state():SceneState}
export class SceneState extends RefCounted {
  readonly $kind='SceneState'
  readonly #path:string
  readonly #layout:StateLayout
  readonly #load:(path:string)=>Packed
  readonly #read?:(node:number,property:number)=>unknown
  readonly #cache=new Map<number,Map<number,unknown>>()
  constructor(path:string,layout:StateLayout,load:(path:string)=>Packed,read?:(node:number,property:number)=>unknown){
    super()
    this.#path=path
    this.#layout=layout
    this.#load=load
    this.#read=read
  }
  get_class(){return 'SceneState'}
  get_path(){return this.#path}
  get_base_scene_state():SceneState|null{
    return this.#layout.base?this.#load(this.#layout.base).get_state():null
  }
  #node(i:number){return Number.isInteger(i)?this.#layout.nodes[i]:undefined}
  #edge(i:number){return Number.isInteger(i)?this.#layout.connections[i]:undefined}
  get_node_count(){return this.#layout.nodes.length}
  get_node_type(i:number){return this.#node(i)?.type??''}
  get_node_name(i:number){return this.#node(i)?.name??''}
  get_node_path(i:number,for_parent=false){
    const row=this.#node(i)
    return row?(for_parent?row.parent:row.path):''
  }
  get_node_owner_path(i:number){return this.#node(i)?.owner??''}
  get_node_index(i:number){return this.#node(i)?.index??-1}
  get_node_groups(i:number){return markPacked([...(this.#node(i)?.groups??[])],34)}
  get_node_instance(i:number){
    const key=this.#node(i)?.instance
    return key?this.#load(key):null
  }
  // The reader rejects placeholders and bound or unbound arguments at export.
  is_node_instance_placeholder(_i:number){return false}
  get_node_instance_placeholder(_i:number){return ''}
  get_node_property_count(i:number){return this.#node(i)?.props.length??-1}
  get_node_property_name(i:number,j:number){return Number.isInteger(j)?this.#node(i)?.props[j]??'':''}
  get_node_property_value(i:number,j:number){
    if(!Number.isInteger(j)||j<0||j>=this.get_node_property_count(i))return null
    if(!this.#read)throw TypeError('SceneState property values not linked')
    let row=this.#cache.get(i)
    if(!row){row=new Map();this.#cache.set(i,row)}
    if(!row.has(j))row.set(j,this.#read(i,j))
    return row.get(j)
  }
  get_connection_count(){return this.#layout.connections.length}
  get_connection_source(i:number){return this.#edge(i)?.from??''}
  get_connection_target(i:number){return this.#edge(i)?.to??''}
  get_connection_signal(i:number){return this.#edge(i)?.signal??''}
  get_connection_method(i:number){return this.#edge(i)?.method??''}
  get_connection_flags(i:number){const edge=this.#edge(i);return edge?edge.flags??2:-1}
  get_connection_binds(_i:number):unknown[]{return []}
  get_connection_unbinds(i:number){return this.#edge(i)?0:-1}
}
