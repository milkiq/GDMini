import {Node,entered,leaving} from './tree.js'
import {Resource} from './resource.js'
import {Signal} from './object.js'
import {typedArray} from './collection-tags.js'
import type {DictionaryFactory} from './variant-binary.js'
import {mountSynchronizer,unmountSynchronizer,syncDictionary,configRevision,configPaths} from './scene-sync.js'

type Entry={path:string,spawn:boolean,mode:number}
type Serialized=[string,boolean,number][]
export class SceneReplicationConfig extends Resource {
  readonly $kind='SceneReplicationConfig';
  [configRevision]=0
  #entries:Entry[]=[]
  #paths?:string[][]
  constructor(path='',items:Serialized=[]){
    super(path)
    for(const [path,spawn,mode] of items){
      this.add_property(path)
      this.property_set_spawn(path,spawn)
      this.property_set_replication_mode(path,mode)
    }
  }
  #changed(){this[configRevision]++;this.#paths=undefined}
  [configPaths](delta:boolean){
    this.#paths??=[1,2].map(mode=>this.#entries.filter(e=>e.mode===mode).map(e=>e.path))
    return this.#paths[Number(delta)]
  }
  get_properties(){return typedArray(this.#entries.map(e=>e.path),'NodePath')}
  add_property(path:string,index=-1){
    if(typeof path!=='string'||!path||!Number.isInteger(index)||index>this.#entries.length||
       this.#entries.length>=256||this.has_property(path))return
    this.#entries.splice(index<0?this.#entries.length:index,0,{path,spawn:true,mode:1})
    this.#changed()
  }
  remove_property(path:string){
    const index=this.property_get_index(path)
    if(index>=0){this.#entries.splice(index,1);this.#changed()}
  }
  has_property(path:string){return this.property_get_index(path)>=0}
  property_get_index(path:string){return this.#entries.findIndex(e=>e.path===path)}
  property_get_spawn(path:string){return this.#entries.find(e=>e.path===path)?.spawn??false}
  property_set_spawn(path:string,spawn:boolean){
    const item=this.#entries.find(e=>e.path===path)
    if(item)item.spawn=spawn
  }
  property_get_replication_mode(path:string){return this.#entries.find(e=>e.path===path)?.mode??0}
  property_set_replication_mode(path:string,mode:number){
    const item=this.#entries.find(e=>e.path===path)
    if(item&&mode!==item.mode&&(mode===0||mode===1||mode===2)){item.mode=mode;this.#changed()}
  }
  property_get_sync(path:string){return this.property_get_replication_mode(path)===1}
  property_get_watch(path:string){return this.property_get_replication_mode(path)===2}
  property_set_sync(path:string,on:boolean){
    if(on||this.property_get_sync(path))this.property_set_replication_mode(path,on?1:0)
  }
  property_set_watch(path:string,on:boolean){
    if(on||this.property_get_watch(path))this.property_set_replication_mode(path,on?2:0)
  }
  override duplicate(){return new SceneReplicationConfig('',this.#entries.map(e=>[e.path,e.spawn,e.mode]))}
}

export class MultiplayerSynchronizer extends Node {
  readonly $kind='MultiplayerSynchronizer'
  readonly synchronized=new Signal(this)
  readonly delta_synchronized=new Signal(this)
  readonly visibility_changed=new Signal<[number]>(this)
  #visible=new Set([0])
  #interval=0
  #delta=0
  root_path='..'
  #config:SceneReplicationConfig|null=null
  visibility_update_mode=0
  readonly [syncDictionary]?:DictionaryFactory
  constructor(wrap?:DictionaryFactory){super();this.name='MultiplayerSynchronizer';this[syncDictionary]=wrap}
  [entered](){super[entered]();mountSynchronizer(this)}
  [leaving](){unmountSynchronizer(this);super[leaving]()}
  get replication_interval(){return this.#interval}
  set replication_interval(s:number){if(Number.isFinite(s)&&s>=0)this.#interval=Math.trunc(s*1e6)/1e6}
  get delta_interval(){return this.#delta}
  set delta_interval(s:number){if(Number.isFinite(s)&&s>=0)this.#delta=Math.trunc(s*1e6)/1e6}
  set_replication_interval(s:number){this.replication_interval=s}
  get_replication_interval(){return this.replication_interval}
  set_delta_interval(s:number){this.delta_interval=s}
  get_delta_interval(){return this.delta_interval}
  set_root_path(path:string){this.root_path=path}
  get_root_path(){return this.root_path}
  get replication_config(){return this.#config}
  set replication_config(config:SceneReplicationConfig|null){
    if(config===null||config instanceof SceneReplicationConfig)this.#config=config
  }
  set_replication_config(config:SceneReplicationConfig|null){this.replication_config=config}
  get_replication_config(){return this.replication_config}
  get public_visibility(){return this.#visible.has(0)}
  set public_visibility(value:boolean){this.set_visibility_for(0,value)}
  set_visibility_public(value:boolean){this.public_visibility=value}
  is_visibility_public(){return this.public_visibility}
  set_visibility_update_mode(mode:number){this.visibility_update_mode=mode}
  get_visibility_update_mode(){return this.visibility_update_mode}
  set_visibility_for(peer:number,visible:boolean){
    if(!Number.isInteger(peer)||peer<0||this.#visible.has(peer)===visible)return
    if(visible)this.#visible.add(peer)
    else this.#visible.delete(peer)
    this.update_visibility(peer)
  }
  get_visibility_for(peer:number){return this.#visible.has(peer)}
  update_visibility(peer=0){
    if(this.is_inside_tree()&&this.is_multiplayer_authority()&&this.get_node_or_null(this.root_path))
      this.visibility_changed.emit(peer)
  }
}
