import {InputState,InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion,InputEventKey,
  type Services,type PointerEvent2D,type InputEvent,type DigitalMap,type KeyModifiers} from './ports.js'
import {GDObject,Signal,alive,defer,dispose} from './object.js'

// Kept out of the dynamic property namespace exposed to game scripts.
const state=Symbol('treeState')
export const beforeReady=Symbol('beforeReady')
export const afterReady=Symbol('afterReady')
export const entered=Symbol('entered')
export const visibilityMounted=Symbol('visibilityMounted')
declare const GDMINI_VISIBILITY:boolean
export const leaving=Symbol('leaving')
export const internalStep=Symbol('internalStep')
// Optional systems are attached by scene nodes. The core never imports a physics provider.
export const physicsSystems=Symbol('physicsSystems')
declare const GDMINI_PHYSICS:boolean
export interface PhysicsSystem { readonly whilePaused?:boolean; flushQueries():void; step():void }
declare const GDMINI_SCENE_TIMERS:boolean
const timing=typeof GDMINI_SCENE_TIMERS==='undefined'||GDMINI_SCENE_TIMERS
declare const GDMINI_NODE_GROUPS:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
export const nodeGroups=typeof GDMINI_NODE_GROUPS==='undefined'||GDMINI_NODE_GROUPS
declare const GDMINI_INTERPOLATION:boolean
export const interpolation=typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION
export const samplePose=Symbol('samplePose')
declare const GDMINI_MOUSE_INPUT:boolean
declare const GDMINI_EVENT_ACTIONS:boolean
declare const GDMINI_TOUCH_CONTROLS:boolean
declare const GDMINI_PICKING:boolean
const emitMouse=typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT
const picking=typeof GDMINI_PICKING==='undefined'||GDMINI_PICKING
const inheritPose=Symbol('inheritPose')
declare const GDMINI_VIEWPORTS:boolean
export const nestedViewports=typeof GDMINI_VIEWPORTS==='undefined'||GDMINI_VIEWPORTS
export const canvasViewport=Symbol('canvasViewport')
export const viewportInput=Symbol('viewportInput')
const trackHandled=emitMouse||nestedViewports
export function hasMounted(node:Node){return node[state].generation>0}
export function childrenOf(node:Node):readonly Node[]{return node[state].children}
export function hasSubCanvas(node:Node){return node[state].subCanvases>0}
export const subCanvasMarker=Symbol('subCanvasMarker')
export const childOrderChanged=Symbol('childOrderChanged')
export const colliderMarker=Symbol('colliderMarker')
export const treeColliders=Symbol('treeColliders')
export const treeTileFields=Symbol('treeTileFields')
export const treeViewportOwner=Symbol('treeViewportOwner')
export const queueLayoutSort=Symbol('queueLayoutSort')
export const flushLayoutSort=Symbol('flushLayoutSort')
const invalidateOrder=Symbol('invalidateOrder')
const syncNodeLists=Symbol('syncNodeLists')
const adjustProcessMode=Symbol('adjustProcessMode')
const hasCustomProcessMode=Symbol('hasCustomProcessMode')
const orderReady=Symbol('orderReady')
export function nodeViewport(node:Node):Services['viewport']{
  const s=node[state],tree=s.tree
  if(nestedViewports){
    if(tree&&tree[orderReady])return s.viewport
    for(let p:Node|null=node;p;p=p[state].parent){
      const service=(p as Node&{[canvasViewport]?:Services['viewport']})[canvasViewport]
      if(service)return service
    }
  }
  return tree?.viewport
}
export const reparentPose=Symbol('reparentPose')
const unique=Symbol('unique'),invalidateGroups=Symbol('invalidateGroups')
export const internalActive=Symbol('internalActive')
type State={
  parent:Node|null, children:Node[], tree:SceneTree|null, last:SceneTree|null,
  queued:boolean, request:boolean, ready:boolean, blocked:number, generation:number,
  idle:boolean, physics:boolean, input:boolean, unhandled?:boolean,
  hasInternal:boolean, order:number, enteredStep:number, stepMask:number, subCanvases:number, viewport?:Services['viewport']
}
function matches(name:string,pattern:string){
  if(!pattern)return false
  // Godot String.match accepts '*' and '?' (except a dot), case sensitive.
  // A single remembered star avoids expanding or compiling a user regex.
  let i=0,j=0,last=-1,retry=0
  while(i<name.length){
    if(pattern[j]==='*'){last=j++;retry=i}
    else if(pattern[j]===name[i]||(pattern[j]==='?'&&name[i]!=='.')){i++;j++}
    else if(last>=0){j=last+1;i=++retry}
    else return false
  }
  while(pattern[j]==='*')j++
  return j===pattern.length
}

// Two optional bases keep group bookkeeping out of closed builds that do
// not query ownership, relative paths or group membership.
class PlainNode extends GDObject {name=''}
class IndexedNode extends GDObject {
  #owner:Node|null=null
  #members?:Set<string>
  #unique=false
  #name=''
  #names?:Map<string,Node>
  get name(){return this.#name}
  set name(value:string){
    if(this.#name===value)return
    this.#release();this.#name=value;this.#claim()
  }
  #claim(){
    const owner=this.#owner
    if(!owner||!this.#unique)return
    const node=this as unknown as Node
    owner.#names??=new Map()
    if(owner.#names.has(this.name)){this.#unique=false;return}
    owner.#names.set(this.name,node)
  }
  #release(){
    const owner=this.#owner
    if(owner&&this.#unique)owner.#names?.delete(this.name)
  }
  [unique](name:string):Node|null{
    const owner=this.#owner
    return this.#names?.get(name)??(owner?owner.#names?.get(name):null)??null
  }
  get owner():Node|null{return this.#owner}
  set owner(value:Node|null){
    if(this.#owner===value)return
    if(value!==null&&!value.is_ancestor_of(this as unknown as Node))throw Error('Owner must be an ancestor')
    this.#release();this.#owner=value;this.#claim()
  }
  get_owner():Node|null{return this.owner}
  set_owner(value:Node|null){this.owner=value}
  get unique_name_in_owner(){return this.#unique}
  set unique_name_in_owner(enabled:boolean){
    if(enabled===this.#unique)return
    this.#release();this.#unique=enabled;this.#claim()
  }
  set_unique_name_in_owner(value:boolean){this.unique_name_in_owner=value}
  is_unique_name_in_owner(){return this.unique_name_in_owner}
  add_to_group(group:string,_persistent=false){
    if(!group)throw Error('Empty group name')
    this.#members??=new Set()
    if(this.#members.has(group))return
    this.#members.add(group)
    const self=this as unknown as Node
    self[state].tree?.[invalidateGroups]()
  }
  remove_from_group(group:string){
    const self=this as unknown as Node
    if(this.#members?.delete(group))self[state].tree?.[invalidateGroups]()
  }
  is_in_group(group:string){return this.#members?.has(group)??false}
  get_groups(){return this.#members?[...this.#members]:[]}
  has_node(path:string):boolean{return !!(this as unknown as Node).get_node_or_null(path)}
  is_ancestor_of(other:Node):boolean{
    for(let p=other.get_parent();p;p=p.get_parent())if(p===(this as unknown as Node))return true
    return false
  }
  get_index(_includeInternal=false):number{
    const self=this as unknown as Node
    return self[state].parent?.[state].children.indexOf(self)??-1
  }
  move_child(child:Node,index:number,diagnostic:((detail:string)=>void)|undefined=undefined){
    const self=this as unknown as Node,s=self[state]
    // Node::move_child reports invalid arguments and returns to the GDScript
    // caller. Direct library callers still receive the corresponding error.
    if(!child||child.get_parent()!==self||s.blocked){
      const message=!child?'Null child':s.blocked?'Parent is busy setting up children':'Child is not a child of this node.'
      if(diagnostic){diagnostic(message);return}
      throw Error(message)
    }
    if(index<0)index+=s.children.length
    if(!Number.isInteger(index)||index<0||index>s.children.length){
      if(diagnostic){diagnostic('Invalid new child index: '+index+'.');return}
      throw RangeError('Invalid child index')
    }
    // The public index exactly one beyond the final child means append.
    if(index===s.children.length)index--
    if(s.children[index]===child)return
    s.children.splice(s.children.indexOf(child),1)
    s.children.splice(index,0,child)
    self[childOrderChanged]?.()
    if(typeof GDMINI_PHYSICS==='undefined'||GDMINI_PHYSICS)s.tree?.services.motion?.invalidateTopology?.()
    s.tree?.[invalidateOrder]()
    s.tree?.[invalidateGroups]()
  }
  find_child(pattern:string,recursive=true,owned=true):Node|null{
    for(const child of (this as unknown as Node)[state].children){
      if(owned&&!child.owner)continue
      if(matches(child.name,pattern))return child
      const match=recursive&&child.find_child(pattern,true,owned)
      if(match)return match
    }
    return null
  }
  find_parent(pattern:string):Node|null{
    for(let p=(this as unknown as Node).get_parent();p;p=p.get_parent())if(matches(p.name,pattern))return p
    return null
  }
  get_path():string{
    const self=this as unknown as Node
    if(!self.is_inside_tree())throw Error('Node is outside the SceneTree')
    const path:string[]=[]
    for(let p:Node|null=self;p;p=p.get_parent())path.push(p.name)
    return '/'+path.reverse().join('/')
  }
  get_path_to(other:Node,useUnique=false):string{
    const self=this as unknown as Node
    if(other===self)return '.'
    const visited=new Set<Node>(),parts:string[]=[]
    for(let n:Node|null=self;n;n=n.get_parent())visited.add(n)
    let common:Node|null=other
    for(;common&&!visited.has(common);common=common.get_parent()){
      if(useUnique&&common.unique_name_in_owner&&common.owner===this.owner)
        return ['%'+common.name,...parts.reverse()].join('/')
      parts.push(common.name)
    }
    if(!common)throw Error('Nodes have no common ancestor')
    let count=0,start=''
    for(let n:Node=self;n!==common;n=n.get_parent()!){
      if(useUnique&&n.unique_name_in_owner&&n.owner===this.owner){start='%'+n.name;count=0}
      count++
    }
    for(let i=0;i<count;i++)parts.push('..')
    if(start)parts.push(start)
    return parts.reverse().join('/')
  }
  reparent(parent:Node,keepGlobalTransform=true){
    const node=this as unknown as Node,old=node.get_parent()
    if(old===parent)return
    if(!old||parent===node||this.is_ancestor_of(parent)||!parent[alive]||parent[state].blocked)
      throw Error('Invalid reparent')
    const owner=this.owner,owned:Node[]=[]
    if(owner&&(parent===owner||owner.is_ancestor_of(parent))){
      const remember=(n:Node)=>{
        if(n.owner===owner)owned.push(n)
        for(const child of n[state].children)remember(child)
      }
      remember(node)
    }
    const restore=keepGlobalTransform?node[reparentPose]?.(parent):undefined
    old.remove_child(node)
    parent.add_child(node)
    for(const child of owned)child.owner=owner
    restore?.()
  }
}
// Keep each constructor behind a literal compile-time test. A cached boolean
// can remove the branch while still retaining the unused class in esbuild.
const OwnershipBase=(typeof GDMINI_NODE_GROUPS==='undefined'||GDMINI_NODE_GROUPS?IndexedNode:PlainNode) as typeof IndexedNode
class InterpolatedNode extends OwnershipBase {
  #mode=0
  #active=true
  get physics_interpolation_mode(){return this.#mode}
  set physics_interpolation_mode(mode:number){
    if(!Number.isInteger(mode)||mode<0||mode>2)throw RangeError('Invalid physics interpolation mode')
    if(this.#mode===mode)return
    this.#mode=mode
    this[inheritPose]()
    this.reset_physics_interpolation()
  }
  [inheritPose](){
    const n=this as unknown as Node,s=n[state]
    const enabled=this.#mode===0?(s.tree&&s.parent?s.parent.is_physics_interpolated():true):this.#mode===1
    if(enabled===this.#active)return
    this.#active=enabled
    for(const child of s.children)if(child.physics_interpolation_mode===0)child[inheritPose]()
  }
  set_physics_interpolation_mode(mode:number){this.physics_interpolation_mode=mode}
  get_physics_interpolation_mode(){return this.#mode}
  is_physics_interpolated():boolean{return this.#active}
  is_physics_interpolated_and_enabled():boolean{
    return this.#active&&!!(this as unknown as Node)[state].tree?.physics_interpolation
  }
  reset_physics_interpolation(){
    const n=this as unknown as Node,s=n[state]
    if(!s.tree?.physics_interpolation)return
    if(this.#active)n[samplePose]?.('reset')
    for(const child of s.children)child.reset_physics_interpolation()
  }
}
const NodeBase=(typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION?InterpolatedNode:OwnershipBase) as typeof InterpolatedNode
// The scene layer provides closed template constructors. The tree never
// resolves class names, project paths or package ownership by itself.
export const duplicateFactory=/* @__PURE__ */new WeakMap<Node,(node:Node,flags:number)=>Node>()
export const retainDuplicates=/* @__PURE__ */new WeakMap<Node,(nodes:Node[])=>void>()
class DuplicableNode extends NodeBase {
  duplicate(this:Node,flags=15):Node{
    if(flags!==7&&flags!==15)throw RangeError('NODE_DUPLICATE_FLAGS: expected 7 or 15')
    const make=duplicateFactory.get(this)
    if(!make||!this[alive])throw Error('NODE_DUPLICATE_TEMPLATE: expected a live linked node')
    return make(this,flags)
  }
}
const DuplicateBase=(typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE?DuplicableNode:NodeBase) as typeof DuplicableNode
function releaseDetached(n:Node){
  if(!n[alive])return
  const s=n[state]
  if(s.tree||s.parent)throw Error('Release requires a detached root')
  for(let i=s.children.length-1;i>=0;i--){
    const child=s.children[i]
    child[state].parent=null;releaseDetached(child)
  }
  s.children.length=0;s.subCanvases=0;s.last=null;n[dispose]()
}

export class Node extends DuplicateBase {
  [visibilityMounted]?():void
  [childOrderChanged]?():void
  [samplePose]?(phase:'reset'|'tick'|'pause'):void
  [reparentPose]?(parent:Node):(()=>void)|undefined
  readonly [state]:State={parent:null,children:[],tree:null,last:null,queued:false,
    request:true,ready:false,blocked:0,generation:0,idle:false,physics:false,input:false,
    hasInternal:false,order:0,enteredStep:0,stepMask:0,subCanvases:0}
  scene_file_path=''
  #priority=0
  #physicsPriority=0
  get process_priority(){return this.#priority}
  set process_priority(value:number){
    if(this.#priority===value)return
    this.#priority=value
    this[state].tree?.[syncNodeLists](this,true,false)
  }
  get process_physics_priority(){return this.#physicsPriority}
  set process_physics_priority(value:number){
    if(this.#physicsPriority===value)return
    this.#physicsPriority=value
    this[state].tree?.[syncNodeLists](this,false,true)
  }
  #mode=0
  get process_mode(){return this.#mode}
  set process_mode(value:number){
    if(!Number.isInteger(value)||value<0||value>4)throw RangeError('Invalid Node process mode')
    if(this.#mode===value)return
    const prev=this.#mode
    this.#mode=value
    const tree=this[state].tree
    if(tree&&(prev!==0)!==(value!==0))tree[adjustProcessMode](value!==0?1:-1)
  }
  set_process_mode(value:number){this.process_mode=value}
  get_process_mode(){return this.process_mode}
  can_process(){
    const tree=this[state].tree
    if(!tree)return false
    if(!tree[hasCustomProcessMode])return !tree.paused
    let owner:Node=this
    while(!owner.#mode&&owner[state].parent)owner=owner[state].parent!
    switch(owner.#mode){
      case 2:return tree.paused
      case 3:return true
      case 4:return false
      default:return !tree.paused
    }
  }
  readonly ready=new Signal(this)
  readonly tree_entered=new Signal(this)
  readonly tree_exiting=new Signal(this)
  readonly tree_exited=new Signal(this)
  readonly child_entered_tree=new Signal<[Node]>(this)
  readonly child_exiting_tree=new Signal<[Node]>(this)
  get_parent(){return this[state].parent}
  get_children(_includeInternal=false){return [...this[state].children]}
  get_child_count(){return this[state].children.length}
  get_child(i:number):Node|null{
    const a=this[state].children
    return a[i<0?a.length+i:i]??null
  }
  get_tree(){const t=this[state].tree;if(!t)throw Error('Outside SceneTree');return t}
  get_viewport():Node|null{
    if(nestedViewports)for(let p:Node|null=this;p;p=p[state].parent){
      if(canvasViewport in p)return p
    }
    return this[state].tree?.root??null
  }
  get_window(){return this[state].tree?.root??null}
  create_tween(){return this.get_tree().create_tween().bind_node(this)}
  is_inside_tree(){return this[state].tree!==null}
  is_node_ready(){return this[state].ready}
  request_ready(){this[state].request=true}
  is_processing(){return this[state].idle}
  set_process(enable:boolean){
    const s=this[state]
    if(s.idle===enable)return
    s.idle=enable
    s.tree?.[syncNodeLists](this,true,false)
  }
  is_physics_processing(){return this[state].physics}
  set_physics_process(enable:boolean){
    const s=this[state]
    if(s.physics===enable)return
    s.physics=enable
    s.tree?.[syncNodeLists](this,false,true)
  }
  is_processing_input(){return this[state].input}
  set_process_input(enable:boolean){
    const s=this[state]
    if(s.input===enable)return
    s.input=enable
    s.tree?.[syncNodeLists](this)
  }
  is_processing_unhandled_input(){return this[state].unhandled===true}
  set_process_unhandled_input(enable:boolean){
    const s=this[state]
    if(s.unhandled===enable)return
    s.unhandled=enable
    s.tree?.[syncNodeLists](this)
  }
  add_child(child:Node,force_readable_name=false,internal=0){
    if(internal!==0)throw Error('Internal children are unsupported')
    const s=this[state],c=child[state]
    for(let p:Node|null=this;p;p=p.get_parent())if(p===child)throw Error('Node cycle')
    if(s.blocked||c.parent||c.tree||!child[alive]||!this[alive])throw Error('Invalid node ownership')
    if(child.name&&s.children.some(n=>n.name===child.name)){
      // Never alias two live instance paths. Godot's non-readable suffixes
      // are session-local, so callers must not persist generated names.
      const used=new Set(s.children.map(n=>n.name))
      const match=/^(.*?)(\d+)$/.exec(child.name)
      const stem=match?match[1]:child.name
      let i=force_readable_name&&match?Number(match[2])+1:2
      if(!Number.isSafeInteger(i))throw Error('Child name counter out of range')
      do{child.name=force_readable_name?stem+i:'@'+stem+'@'+i;i++}while(used.has(child.name))
    }
    c.parent=this
    s.children.push(child)
    const subAdd=c.subCanvases+(canvasViewport in child||subCanvasMarker in child?1:0)
    if(subAdd)for(let p:Node|null=this;p;p=p[state].parent)p[state].subCanvases+=subAdd
    this[childOrderChanged]?.()
    if(s.tree)s.tree.attach(child)
  }
  add_sibling(sibling:Node,force_readable_name=false){
    const parent=this[state].parent
    if(!parent)throw Error('Cannot add sibling to a node without a parent')
    const idx=parent[state].children.indexOf(this)
    parent.add_child(sibling,force_readable_name)
    if(idx>=0&&idx+1<parent[state].children.length-1){
      parent.move_child(sibling,idx+1)
    }
  }
  get_process_delta_time():number{
    const tree=this[state].tree??this[state].last
    return tree?tree.processDelta||(1/60):(1/60)
  }
  get_physics_process_delta_time():number{
    const tree=this[state].tree??this[state].last
    return tree?tree.physicsDelta:(1/60)
  }
  remove_child(child:Node){
    const s=this[state]
    if(s.blocked||child.get_parent()!==this)throw Error('Invalid removal')
    const tree=s.tree
    s.blocked++
    try {if(tree)tree.detach(child)} finally {s.blocked--}
    s.children.splice(s.children.indexOf(child),1)
    child[state].parent=null
    const subRem=child[state].subCanvases+(canvasViewport in child||subCanvasMarker in child?1:0)
    if(subRem)for(let p:Node|null=this;p;p=p[state].parent)p[state].subCanvases-=subRem
    this[childOrderChanged]?.()
    if(tree)tree.afterExit(child)
    else if(nodeGroups)releaseOwnership(child)
  }
  get_node_or_null(path:string):Node|null{
    if(!path)return null
    if(path.includes(':'))throw Error('Unsupported node path')
    let n:Node|null=this
    if(path.startsWith('/')){
      n=this[state].tree?.root??null
      if(!n||path.split('/')[1]!==n.name)return null
      path=path.split('/').slice(2).join('/')
    }
    for(const segment of path.split('/')){
      if(!n)return null
      if(segment==='.'||!segment)continue
      n=segment==='..'?n.get_parent():nodeGroups&&segment.startsWith('%')?n[unique](segment.slice(1)):
        n[state].children.find((c:Node)=>c.name===segment)??null
    }
    return n
  }
  get_node(path:string):Node{
    const n=this.get_node_or_null(path)
    if(!n)throw Error('Unresolved node '+path)
    return n
  }
  free(){releaseDetached(this)}
  queue_free(){
    const s=this[state]
    if(!s.queued){
      const tree=s.tree??s.last
      if(!tree||!this[alive])throw Error('No owning SceneTree')
      tree.enqueue(this);s.queued=true
    }
  }
  is_queued_for_deletion(){return this[state].queued}
  _enter_tree():void{}
  _exit_tree():void{}
  [entered]():void{}
  [leaving]():void{}
  [beforeReady]():void{}
  [afterReady]():void{}
  _ready():void{}
  // TOOLS_ENABLED is false in export templates. Configuration warnings are
  // queried by an editor only. Never invoke a project's editor callback here.
  update_configuration_warnings(){}
  _get_configuration_warnings():string[]{return []}
  _input(_event:InputEvent):void{}
  _unhandled_input(_event:InputEvent):void{}
  _physics_process(_delta:number):void{}
  _process(_delta:number):void{}
  [defer](action:()=>void){
    const t=this[state].tree??this[state].last
    if(!t)throw Error('No owning SceneTree')
    t.defer(action)
  }
  [internalActive](_physics:boolean):boolean{return false}
  [internalStep](_physics:boolean,_delta:number):void{}
}

// A SceneTreeTimer is a RefCounted time source. Godot 4.8 clamps reads of
// time_left and fires at exactly zero. Timer nodes retain their own rules.
export class SceneTreeTimer extends GDObject {
  readonly timeout=new Signal(this)
  #left=0
  constructor(delay=0,readonly always=true,readonly physics=false,readonly unscaled=false,
              private readonly enqueue?:(action:()=>void)=>void){
    super();this.time_left=delay
  }
  get time_left(){return Math.max(0,this.#left)}
  set time_left(seconds:number){
    if(!Number.isFinite(seconds))throw RangeError('Nonfinite SceneTreeTimer delay')
    this.#left=seconds
  }
  set_time_left(seconds:number){this.time_left=seconds}
  get_time_left(){return this.time_left}
  [defer](action:()=>void){
    if(!this.enqueue)throw Error('No timer message queue')
    this.enqueue(action)
  }
}

function releaseOwnership(node:Node){
  if(node.owner&&!node.owner.is_ancestor_of(node))node.owner=null
  for(const child of node[state].children)releaseOwnership(child)
}
class IndexedTree extends GDObject {
  #groups?:Map<string,Node[]>
  [invalidateGroups](){this.#groups?.clear()}
  #group(name:string):Node[]{
    this.#groups??=new Map()
    let list=this.#groups.get(name)
    if(!list){
      list=[]
      const visit=(n:Node)=>{
        if(!n.is_inside_tree())return
        if(n.is_in_group(name))list!.push(n)
        for(const child of n[state].children)visit(child)
      }
      const root=(this as unknown as SceneTree).root
      if(root)visit(root)
      if(list.length)this.#groups.set(name,list)
    }
    return list
  }
  get_nodes_in_group(name:string):Node[]{return this.#group(name).slice()}
  get_first_node_in_group(name:string):Node|null{return this.#group(name)[0]??null}
  get_node_count_in_group(name:string):number{return this.#group(name).length}
  has_group(name:string):boolean{return this.#group(name).length!==0}
}
const GroupBase=(typeof GDMINI_NODE_GROUPS==='undefined'||GDMINI_NODE_GROUPS?IndexedTree:GDObject) as typeof IndexedTree
const poseClients=Symbol('poseClients')
class InterpolatedTree extends GroupBase {
  readonly [poseClients]=new Set<Node>()
  interpolationFraction=0
  #enabled=false
  get physics_interpolation(){return this.#enabled}
  set physics_interpolation(value:boolean){
    if(this.#enabled===value)return
    this.#enabled=value
    if(value)(this as unknown as SceneTree).root?.reset_physics_interpolation()
  }
  set_physics_interpolation_enabled(value:boolean){this.physics_interpolation=value}
  is_physics_interpolation_enabled(){return this.physics_interpolation}
}
const TreeBase=(typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION?InterpolatedTree:GroupBase) as typeof InterpolatedTree
export class SceneTree extends TreeBase {
  readonly dt:number
  readonly input:InputState
  #viewport:Services['viewport']
  get viewport(){return this.#viewport}
  set viewport(value:Services['viewport']){
    if(this.#viewport===value)return
    this.#viewport=value
    this[invalidateOrder]()
  }
  readonly [physicsSystems]=new Set<PhysicsSystem>()
  readonly physics_frame=new Signal(this)
  readonly process_frame=new Signal(this)
  #timers?:Set<SceneTreeTimer>
  #paused=false
  #customProcessModes=0
  #orderDirty=true
  #stepSerial=0
  #idleSet=new Set<Node>()
  #physicsSet=new Set<Node>()
  #inputSet=new Set<Node>()
  #unhandledSet=new Set<Node>()
  #colliderSet=new Set<Node>()
  #tileFieldSet=new Set<Node>()
  #viewOwners=new Map<NonNullable<Services['viewport']>,Node>()
  #idleList:Node[]|null=null
  #physicsList:Node[]|null=null
  #inputList:Node[]|null=null
  #unhandledList:Node[]|null=null
  #colliderList:Node[]|null=null
  #tileFieldList:Node[]|null=null
  #layoutQueue=new Set<Node>();
  [queueLayoutSort](node:Node){
    if(node[state].tree===this)this.#layoutQueue.add(node)
  }
  [flushLayoutSort](){
    if(!this.#layoutQueue.size)return
    let guard=0
    while(this.#layoutQueue.size){
      if(++guard>1024)throw Error('Runaway container layout queue')
      this.#ensureOrder()
      const batch=[...this.#layoutQueue].sort((a,b)=>a[state].order-b[state].order)
      this.#layoutQueue.clear()
      for(let i=0;i<batch.length;i++){
        const n=batch[i]
        if(n[state].tree===this)(n as Node&{[flushLayoutSort]?:()=>void})[flushLayoutSort]?.()
      }
    }
  }
  get [hasCustomProcessMode](){return this.#customProcessModes>0}
  get [orderReady](){return !this.#orderDirty}
  [adjustProcessMode](delta:number){this.#customProcessModes+=delta}
  [invalidateOrder](){
    this.#orderDirty=true
    this.#idleList=this.#physicsList=this.#inputList=this.#unhandledList=this.#colliderList=this.#tileFieldList=null
  }
  #ensureOrder(){
    if(!this.#orderDirty)return
    this.#orderDirty=false
    let index=0
    const visit=(n:Node,view:Services['viewport'])=>{
      const s=n[state]
      if(nestedViewports){
        const own=(n as Node&{[canvasViewport]?:Services['viewport']})[canvasViewport]
        if(own)view=own
        s.viewport=view
      }
      s.order=index++
      for(const child of s.children)visit(child,view)
    }
    if(this.#root)visit(this.#root,this.#viewport)
  }
  [syncNodeLists](n:Node,idleDirty=false,physicsDirty=false){
    const s=n[state]
    if(s.tree!==this)return
    const wantIdle=s.idle||s.hasInternal
    if(wantIdle!==this.#idleSet.has(n)){
      if(wantIdle)this.#idleSet.add(n);else this.#idleSet.delete(n)
      this.#idleList=null
    }else if(idleDirty&&wantIdle)this.#idleList=null
    const wantPhysics=s.physics||s.hasInternal
    if(wantPhysics!==this.#physicsSet.has(n)){
      if(wantPhysics)this.#physicsSet.add(n);else this.#physicsSet.delete(n)
      this.#physicsList=null
    }else if(physicsDirty&&wantPhysics)this.#physicsList=null
    if(s.input!==this.#inputSet.has(n)){
      if(s.input)this.#inputSet.add(n);else this.#inputSet.delete(n)
      this.#inputList=null
    }
    const wantUnhandled=emitMouse&&s.unhandled===true
    if(wantUnhandled!==this.#unhandledSet.has(n)){
      if(wantUnhandled)this.#unhandledSet.add(n);else this.#unhandledSet.delete(n)
      this.#unhandledList=null
    }
  }
  [treeColliders]():readonly Node[]{
    if(!this.#colliderList){
      this.#ensureOrder()
      this.#colliderList=[...this.#colliderSet].sort((a,b)=>a[state].order-b[state].order)
    }
    return this.#colliderList
  }
  [treeTileFields]():readonly Node[]{
    if(!this.#tileFieldList){
      this.#ensureOrder()
      this.#tileFieldList=[...this.#tileFieldSet].sort((a,b)=>a[state].order-b[state].order)
    }
    return this.#tileFieldList
  }
  [treeViewportOwner](view:Services['viewport']):Node|undefined{
    return view?this.#viewOwners.get(view):undefined
  }
  get paused(){return this.#paused}
  set paused(value:boolean){
    if(this.#paused===value)return
    this.#paused=value
    if(interpolation&&value&&this.physics_interpolation)
      for(const n of this[poseClients])if(!n.can_process())n[samplePose]!('pause')
  }
  #root:Node|null=null
  #deletions=new Set<Node>()
  #messages:(()=>void)[]=[]
  #phase:'idle'|'physics'|'process'|'deleting'='idle'
  ticks=0
  #processDelta=0
  physicsDelta:number
  get processDelta(){return this.#processDelta}
  constructor(hz=60,readonly services:Services={}){
    super()
    if(!Number.isInteger(hz)||hz<=0)throw Error('Invalid physics tick rate')
    this.dt=1/hz;this.input=services.input??new InputState();this.#viewport=services.viewport
    this.physicsDelta=this.dt
    if(this.#viewport)this.input.vibration=ms=>this.#viewport?.display?.vibrate?.(ms)
    if(interpolation)this.physics_interpolation=services.physicsInterpolation??false
  }
  get root(){return this.#root}
  get_root(){return this.#root}
  get inPhysics(){return this.#phase==='physics'}
  mount(root:Node){
    if(this.#root||root.get_parent()||!root[alive]||root.is_inside_tree())throw Error('Invalid scene root')
    this.#root=root;this.attach(root)
  }
  attach(node:Node){
    if(typeof GDMINI_PHYSICS==='undefined'||GDMINI_PHYSICS)this.services.motion?.invalidateTopology?.()
    this[invalidateOrder]()
    const activeStep=this.#phase==='physics'||this.#phase==='process'?this.#stepSerial:0
    const enter=(n:Node)=>{
      const s=n[state]
      if(s.tree)return
      s.tree=s.last=this;s.generation++;s.enteredStep=activeStep
      s.hasInternal=n[internalActive]!==Node.prototype[internalActive]
      if(n.process_mode!==0)this.#customProcessModes++
      if(colliderMarker in n){this.#colliderSet.add(n);this.#colliderList=null}
      if('staticRectangles' in n&&typeof (n as {staticRectangles?:unknown}).staticRectangles==='function'){
        this.#tileFieldSet.add(n);this.#tileFieldList=null
      }
      const ownView=(n as Node&{[canvasViewport]?:Services['viewport']})[canvasViewport]
      if(ownView)this.#viewOwners.set(ownView,n)
      this[syncNodeLists](n)
      if(nodeGroups)this[invalidateGroups]()
      if(interpolation){
        n[inheritPose]()
        if(n[samplePose]){
          this[poseClients].add(n)
          if(n.is_physics_interpolated_and_enabled())n[samplePose]('reset')
        }
      }
      n[entered]()
      if(typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY)n[visibilityMounted]?.()
      n._enter_tree()
      n.tree_entered.emit()
      s.parent?.child_entered_tree.emit(n)
      s.blocked++
      try{for(const child of s.children)enter(child)}finally{s.blocked--}
    }
    const ready=(n:Node)=>{
      const s=n[state]
      if(s.ready)return
      s.ready=true
      s.blocked++
      try{for(const child of s.children)ready(child)}finally{s.blocked--}
      if(s.request){
        s.request=false
        if(n._input!==Node.prototype._input)s.input=true
        if(emitMouse&&n._unhandled_input!==Node.prototype._unhandled_input)s.unhandled=true
        if(n._process!==Node.prototype._process)s.idle=true
        if(n._physics_process!==Node.prototype._physics_process)s.physics=true
        this[syncNodeLists](n)
        n[beforeReady]();n._ready();n[afterReady]();n.ready.emit()
      }
    }
    enter(node)
    if(!node.get_parent()||node.get_parent()!.is_node_ready())ready(node)
  }
  detach(n:Node){
    const s=n[state]
    s.blocked++
    try{for(let i=s.children.length-1;i>=0;i--)this.detach(s.children[i])}finally{s.blocked--}
    n._exit_tree();n.tree_exiting.emit()
    s.parent?.child_exiting_tree.emit(n)
    n[leaving]()
    if(interpolation)this[poseClients].delete(n)
    if(n.process_mode!==0)this.#customProcessModes--
    this.#layoutQueue.delete(n)
    if(this.#idleSet.delete(n))this.#idleList=null
    if(this.#physicsSet.delete(n))this.#physicsList=null
    if(this.#inputSet.delete(n))this.#inputList=null
    if(this.#unhandledSet.delete(n))this.#unhandledList=null
    if(this.#colliderSet.delete(n))this.#colliderList=null
    if(this.#tileFieldSet.delete(n))this.#tileFieldList=null
    const ownView=(n as Node&{[canvasViewport]?:Services['viewport']})[canvasViewport]
    if(ownView&&this.#viewOwners.get(ownView)===n)this.#viewOwners.delete(ownView)
    s.tree=null;s.ready=false;s.generation++
    this[invalidateOrder]()
    if(nodeGroups)this[invalidateGroups]()
  }
  afterExit(n:Node){
    if(typeof GDMINI_PHYSICS==='undefined'||GDMINI_PHYSICS)this.services.motion?.invalidateTopology?.()
    const s=n[state]
    if(nodeGroups&&n.owner&&!n.owner.is_ancestor_of(n))n.owner=null
    s.blocked++
    try{for(let i=s.children.length-1;i>=0;i--)this.afterExit(s.children[i])}finally{s.blocked--}
    n.tree_exited.emit()
  }
  enqueue(n:Node){n[state].queued=true;this.#deletions.add(n)}
  set_pause(value:boolean){this.paused=value}
  is_paused(){return this.paused}
  create_timer(seconds:number,always=true,physics=false,ignoreTimeScale=false){
    if(!timing)throw Error('SceneTreeTimer feature is disabled')
    const timer=new SceneTreeTimer(seconds,always,physics,ignoreTimeScale,action=>this.defer(action))
    this.#timers??=new Set()
    this.#timers.add(timer)
    return timer
  }
  #advanceTimers(physics:boolean,delta:number,unscaled:number){
    if(!this.#timers?.size)return
    // Snapshot at the timer pass, after nodes and deferred calls. New timers
    // created by timeout handlers start on the next pass in their own phase.
    for(const timer of [...this.#timers]){
      if(timer.physics!==physics||(this.paused&&!timer.always))continue
      timer.time_left-=timer.unscaled?unscaled:delta
      if(timer.time_left<=0){
        this.#timers.delete(timer)
        timer.timeout.emit()
      }
    }
  }
  create_tween(){
    const api=this.services.tweens
    if(!api)throw Error('Tween service not installed')
    return api.create(action=>this.defer(action))
  }
  defer(fn:()=>void){this.#messages.push(fn)}
  [defer](fn:()=>void){this.defer(fn)}
  #drain(){
    const q=this.#messages
    try{
      for(let i=0;i<q.length;i++){
        if(i>=65536)throw Error('Runaway deferred queue')
        q[i]()
      }
    }finally{q.length=0}
    this[flushLayoutSort]()
  }
  protected releaseSubtree(n:Node){releaseDetached(n)}
  protected finishProcess():void{}
  #flush(){
    this.#phase='deleting'
    for(const n of this.#deletions){
      if(!n[alive])continue
      if(this.#root===n){this.detach(n);this.#root=null;this.afterExit(n)}
      else n.get_parent()?.remove_child(n)
      this.releaseSubtree(n)
    }
    this.#deletions.clear()
  }
  #step(physics:boolean,seconds:number,unscaled:number){
    if(this.#phase!=='idle')throw Error('Reentrant scene step')
    if(!Number.isFinite(seconds+unscaled)||seconds<0||unscaled<0)throw Error('Invalid delta')
    if(physics)this.physicsDelta=seconds
    else {this.#processDelta=seconds;this.services.timing?.recordDelta?.(unscaled)}
    this.#phase=physics?'physics':'process'
    try {
      this.input.beginStep(physics)
      if(physics){
        if(interpolation&&this.physics_interpolation){
          // Main::iteration_prepare precedes server query delivery. Only
          // render transforms use these values. Physics remains at current.
          for(const n of this[poseClients])if(n.is_physics_interpolated())n[samplePose]!('tick')
        }
        this.viewport?.flushTransforms()
        for(const system of this[physicsSystems])if(!this.paused||system.whilePaused)system.flushQueries()
        this.ticks++;this.physics_frame.emit()
        if(picking)this.services.picking?.step(this.#root)
      }
      else {this.process_frame.emit();this.#drain();this.viewport?.flushTransforms()}
      const stepId=++this.#stepSerial
      let group=physics?this.#physicsList:this.#idleList
      if(!group){
        this.#ensureOrder()
        if(physics){
          group=this.#physicsList=[...this.#physicsSet].sort((a,b)=>(a.process_physics_priority-b.process_physics_priority)||(a[state].order-b[state].order))
        }else{
          group=this.#idleList=[...this.#idleSet].sort((a,b)=>(a.process_priority-b.process_priority)||(a[state].order-b[state].order))
        }
      }
      for(let i=0;i<group.length;i++){
        const n=group[i],s=n[state]
        s.stepMask=((physics?s.physics:s.idle)?1:0)|(s.hasInternal&&n[internalActive](physics)?2:0)
      }
      for(let i=0;i<group.length;i++){
        const n=group[i],s=n[state],mask=s.stepMask
        if(!mask||s.tree!==this||s.enteredStep===stepId)continue
        if(timing&&!n.can_process())continue
        if((mask&2)&&n[internalActive](physics))n[internalStep](physics,seconds)
        if((physics?s.physics:s.idle)&&s.tree===this&&s.enteredStep!==stepId){
          if(physics)n._physics_process(seconds);else n._process(seconds)
        }
      }
      this.#drain()
      if(!physics)this.finishProcess()
      if(timing)this.#advanceTimers(physics,seconds,unscaled)
      this.services.tweens?.step(physics,seconds,this.paused,unscaled)
      this.viewport?.flushTransforms()
      this.#flush()
      this.viewport?.flushTransforms()
      // Main::iteration drains deferred callbacks after SceneTree's delete
      // queue. A callback issued by a timer/tweener must not slip past the
      // next process_frame, even when no fixed step occurs in between.
      this.#phase=physics?'physics':'process'
      this.#drain()
      if(physics)for(const system of this[physicsSystems])if(!this.paused||system.whilePaused)system.step()
    } finally {this.input.endStep(physics);this.#phase='idle'}
  }
  #mouseTouch?:number
  inputEvent(source:PointerEvent2D|InputEventKey,viewport=this.viewport,virtual=false){
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&source instanceof InputEventKey){
      const action=this.input as InputState&{key?(physical:number,logical:number,down:boolean,modifiers:KeyModifiers,virtual?:boolean):void}
      if(!source.echo)action.key?.(source.physical_keycode,source.keycode,source.pressed,source.modifiers,virtual)
      this.#dispatch(source,viewport)
      return
    }
    const event=source as PointerEvent2D
    if((typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS)&&virtual){
      // A consumed touch already became a virtual mouse. Do not turn its
      // left button back into a second screen contact.
      this.#dispatch(event,viewport,true)
      return
    }
    if(typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT){
      // Godot Input dispatches the emulated event before its original.
      // One held touch owns mouse emulation until released or canceled.
      // Keep every original contact intact for GUI capture and activation.
      const s=this.services,p=event.position
      if(s.emulateMouseFromTouch&&event instanceof InputEventScreenTouch){
        const primary=event.pressed?this.#mouseTouch===undefined:event.index===this.#mouseTouch
        if(primary){
          this.#mouseTouch=event.pressed?event.index:undefined
          this.#dispatch(new InputEventMouseButton(p,1,event.pressed,event.canceled,true),viewport)
        }
      }else if(s.emulateMouseFromTouch&&event instanceof InputEventScreenDrag&&event.index===this.#mouseTouch){
        this.#dispatch(new InputEventMouseMotion(p,event.relative,1,true),viewport)
      }else if(s.emulateTouchFromMouse&&event instanceof InputEventMouseButton&&event.button_index===1){
        this.#dispatch(new InputEventScreenTouch(p,0,event.pressed,event.canceled,true),viewport)
      }else if(s.emulateTouchFromMouse&&event instanceof InputEventMouseMotion&&(event.button_mask&1)){
        this.#dispatch(new InputEventScreenDrag(p,0,event.relative,true),viewport)
      }
    }
    this.#dispatch(event,viewport)
  }
  #dispatch(event:PointerEvent2D|InputEventKey,viewport=this.viewport,virtual=false){
    if((typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT)&&event instanceof InputEventMouseButton){
      const action=this.input as InputState&{button?(button:number,down:boolean,modifiers:KeyModifiers,emulated:boolean,virtual?:boolean):void}
      action.button?.(event.button_index,event.is_pressed(),event.modifiers,event.emulated,virtual)
    }
    this[viewportInput](event,viewport)
  }
  // Forwarded events enter at the viewport boundary. Emulation and physical
  // button state have already been processed once for the whole tree.
  [viewportInput](event:PointerEvent2D|InputEventKey,viewport:Services['viewport']){
    if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)
      event.actionMap=(this.input as InputState&{map?:DigitalMap}).map
    if(trackHandled&&viewport){
      viewport.beginInput()
      if(emitMouse&&'index' in event&&event.index===-1)viewport.mousePosition=event.position
    }
    const dispatchList=(unhandled:boolean)=>{
      const set=unhandled?this.#unhandledSet:this.#inputSet
      if(!set.size)return
      let list=unhandled?this.#unhandledList:this.#inputList
      if(!list){
        this.#ensureOrder()
        list=[...set].sort((a,b)=>a[state].order-b[state].order)
        if(unhandled)this.#unhandledList=list;else this.#inputList=list
      }
      for(let i=list.length-1;i>=0;i--){
        if(trackHandled&&viewport?.is_input_handled())return
        const n=list[i],s=n[state]
        if(s.tree!==this||(timing&&!n.can_process())||(nestedViewports&&nodeViewport(n)!==viewport))continue
        if(emitMouse&&unhandled){
          if(s.unhandled===true)n._unhandled_input(event)
        }else if(s.input)n._input(event)
      }
    }
    if(this.#root)dispatchList(false)
    if(!viewport)return
    if(!trackHandled){viewport.guiInput?.(event as PointerEvent2D);return}
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&event instanceof InputEventKey){
      if(!viewport.is_input_handled()&&viewport.guiKey?.(event))viewport.set_input_as_handled()
      if(!viewport.is_input_handled()&&this.#root)dispatchList(true)
      return
    }
    const pointer=event as PointerEvent2D
    if(!viewport.is_input_handled()&&viewport.guiInput?.(pointer))viewport.set_input_as_handled()
    if(!viewport.is_input_handled()&&this.#root)dispatchList(true)
    if(picking)this.services.picking?.push(viewport,pointer,viewport.is_input_handled())
  }
  physicsStep(unscaled=this.dt,scale=this.services.timing?.time_scale??1){this.#step(true,this.dt*scale,unscaled)}
  process(delta:number,unscaled=delta,scale=this.services.timing?.time_scale??1){this.#step(false,delta*scale,unscaled)}
}
