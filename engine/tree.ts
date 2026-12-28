import {InputState,InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion,InputEventKey,
  InputEventJoypadMotion,InputEventJoypadButton,InputEventAction,InputEventShortcut,InputEventGesture,InputEventMIDI,copyMotion,type GameInputEvent,
  type Services,type PointerEvent2D,type InputEvent,type DigitalMap,type KeyModifiers} from './ports.js'
import {GDObject,Signal,alive,defer,dispose,translator,matchesClass,replaceSignalTarget} from './object.js'
import {invokeGroupMember} from './group-actions.js'
import {readField,missingField} from './indexed-property.js'
import {ResourceParent} from './resource.js'
declare const GDMINI_INDEXED_PROPERTY:boolean
declare const GDMINI_KEY_INPUT:boolean
declare const GDMINI_SHORTCUT:boolean
declare const GDMINI_GESTURE_INPUT:boolean
declare const GDMINI_MIDI_INPUT:boolean
const shortcuts=typeof GDMINI_SHORTCUT==='undefined'||GDMINI_SHORTCUT
const keyInput=typeof GDMINI_KEY_INPUT==='undefined'||GDMINI_KEY_INPUT
export const shortcutContext=/* @__PURE__ */ Symbol('shortcutContext')
export const nativeShortcut=/* @__PURE__ */ Symbol('nativeShortcut')
import {MultiplayerAPI,bindMultiplayerTree} from './scene-multiplayer.js'
import {configureRPC,rpcConfig} from './rpc-methods.js'
declare const GDMINI_SCENE_RPC:boolean
declare const GDMINI_SCENE_MULTIPLAYER:boolean

// Kept out of the dynamic property namespace exposed to game scripts.
const state=Symbol('treeState')
export const beforeReady=Symbol('beforeReady')
export const afterReady=Symbol('afterReady')
export const entered=Symbol('entered')
export const visibilityMounted=Symbol('visibilityMounted')
export const postEntered=/* @__PURE__ */Symbol('postEntered')
declare const GDMINI_POST_ENTER_2D:boolean
export const canvasTransforms=/* @__PURE__ */Symbol('canvasTransforms')
declare const GDMINI_CANVAS_NOTIFICATIONS:boolean
declare const GDMINI_VISIBILITY:boolean
declare const GDMINI_TRANSLATION:boolean
declare const GDMINI_TRANSLATION_DOMAINS:boolean
declare const GDMINI_PERFORMANCE:boolean
declare const GDMINI_INSTANCE_SCOPE:boolean
export const translationChanged=/* @__PURE__ */Symbol('translationChanged')
export const leaving=Symbol('leaving')
export const internalStep=Symbol('internalStep')
declare const GDMINI_AUDIO:boolean
declare const GDMINI_TOUCH_BUTTON:boolean
declare const GDMINI_COLLISION_DISABLE_MODE:boolean
const processingListeners=typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO||
  typeof GDMINI_TOUCH_BUTTON==='undefined'||GDMINI_TOUCH_BUTTON||
  typeof GDMINI_COLLISION_DISABLE_MODE==='undefined'||GDMINI_COLLISION_DISABLE_MODE
export const processingChanged=/* @__PURE__ */Symbol('processingChanged')
function notifyProcessing(tree:SceneTree){
  const listeners=tree[processingChanged]
  if(listeners)for(const fn of [...listeners])fn()
}
// Optional systems are attached by scene nodes. The core never imports a physics provider.
export const physicsSystems=Symbol('physicsSystems')
declare const GDMINI_PHYSICS:boolean
export interface PhysicsSystem { readonly whilePaused?:boolean; flushQueries():void; step():void }
declare const GDMINI_SCENE_TIMERS:boolean
const timing=typeof GDMINI_SCENE_TIMERS==='undefined'||GDMINI_SCENE_TIMERS
declare const GDMINI_NOTIFICATIONS:boolean
declare const GDMINI_GROUP_ACTIONS:boolean
const notifications=typeof GDMINI_NOTIFICATIONS==='undefined'||GDMINI_NOTIFICATIONS
const groupActions=typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS
declare const GDMINI_NODE_REPLACE:boolean
declare const GDMINI_TREE_SIGNALS:boolean
const treeSignals=typeof GDMINI_TREE_SIGNALS==='undefined'||GDMINI_TREE_SIGNALS
declare const GDMINI_NODE_GROUPS:boolean
declare const GDMINI_NODE_DUPLICATE:boolean
export const nodeGroups=typeof GDMINI_NODE_GROUPS==='undefined'||GDMINI_NODE_GROUPS
declare const GDMINI_INTERPOLATION:boolean
export const interpolation=typeof GDMINI_INTERPOLATION==='undefined'||GDMINI_INTERPOLATION
export const samplePose=Symbol('samplePose')
declare const GDMINI_MOUSE_INPUT:boolean
declare const GDMINI_WINDOW_INPUT:boolean
declare const GDMINI_CURSOR_SHAPE:boolean
declare const GDMINI_EVENT_ACTIONS:boolean
declare const GDMINI_TOUCH_CONTROLS:boolean
declare const GDMINI_PICKING:boolean
const emitMouse=typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT
const picking=typeof GDMINI_PICKING==='undefined'||GDMINI_PICKING
const inheritPose=Symbol('inheritPose')
declare const GDMINI_VIEWPORTS:boolean
declare const GDMINI_UI_DIALOG:boolean
export const nestedViewports=typeof GDMINI_VIEWPORTS==='undefined'||GDMINI_VIEWPORTS
export const canvasViewport=Symbol('canvasViewport')
export const viewportInput=Symbol('viewportInput')
export const nativeInput=Symbol('nativeInput')
const trackHandled=emitMouse||nestedViewports
export function hasMounted(node:Node){return node[state].generation>0}
export function childrenOf(node:Node):readonly Node[]{return node[state].children}
export function hasSubCanvas(node:Node){return node[state].subCanvases>0}
export const subCanvasMarker=Symbol('subCanvasMarker')
export const childOrderChanged=Symbol('childOrderChanged')
export const colliderMarker=Symbol('colliderMarker')
export const treeColliders=Symbol('treeColliders')
export const treeTileFields=Symbol('treeTileFields')
export const tileMapOwner=/* @__PURE__ */Symbol('tileMapOwner')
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
  // Internal controls participate in lifecycle, drawing and picking. Public
  // child indices and duplication normally cover only the middle segment.
  internal?:number,front?:number,back?:number,
  queued:boolean, request:boolean, ready:boolean, blocked:number, generation:number,
  idle:boolean, physics:boolean, input:boolean, unhandled?:boolean, shortcut?:boolean, unhandledKey?:boolean,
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
const assignGeneratedName=/* @__PURE__ */ Symbol('assignGeneratedName')
const compareOrder=/* @__PURE__ */ Symbol('compareOrder')
let autoName=1
function readableName(input:string,parent:Node,child:Node){
  const used=new Set(parent[state].children.filter(n=>n!==child).map(n=>n.name))
  if(!used.has(input))return input
  const tail=/^(.*?)(\d+)$/.exec(input)
  const stem=tail?tail[1]:input
  let i=tail?Number(tail[2])+1:2
  if(!Number.isSafeInteger(i))throw Error('Child name counter out of range')
  let name:string
  do{name=stem+String(i++).padStart(tail?.[2].length??0,'0')}while(used.has(name))
  return name
}
function notifyScript(node:Node,code:number,reversed=false){
  if(notifications&&'_notification' in node)node.notification(code,reversed)
}
function flushCanvasTransforms(tree:SceneTree){
  const pending=tree[canvasTransforms]
  // Godot prepends dirty items. New changes from a callback wait for the
  // next flush, and a callback can force or remove another pending item.
  if(pending?.size)for(const n of [...pending].reverse())if(pending.delete(n))notifyScript(n,2000)
}
export function effectiveMode(node:Node){
  for(let n:Node|null=node;n;n=n.get_parent())if(n.process_mode)return n.process_mode
  return 1
}
function processChanges(node:Node,previous:boolean,enabled:boolean){
  const now=node.can_process(),active=effectiveMode(node)!==4
  if(now!==previous)notifyScript(node,now?15:14)
  if(enabled!==active)notifyScript(node,active?29:28)
  for(const child of childrenOf(node))if(!child.process_mode)processChanges(child,previous,enabled)
}
function propagate(node:Node,visit:(target:Node)=>void,parentFirst:boolean){
  const s=node[state]
  s.blocked++
  try{
    if(parentFirst)visit(node)
    for(const child of s.children)propagate(child,visit,parentFirst)
    if(!parentFirst)visit(node)
  }finally{s.blocked--}
}
class PlainNode extends GDObject {
  name='';
  [assignGeneratedName](name:string){this.name=name}
}
class IndexedNode extends GDObject {
  #owner:Node|null=null
  #members?:Set<string>
  #unique=false
  #name=''
  #names?:Map<string,Node>
  get name(){return this.#name}
  set name(value:string){
    if(!value)return
    const node=this as unknown as Node
    const parent=node[state]?.parent
    value=value.replace(/[.:@/"%]/g,'_')
    this[assignGeneratedName](parent?readableName(value,parent,node):value)
    const tree=node[state]?.tree
    if(notifications&&node[state])propagate(node,n=>notifyScript(n,23),true)
    if(treeSignals&&tree){
      node.renamed.emit()
      tree.node_renamed.emit(node)
      tree.tree_changed.emit()
    }
  }
  [assignGeneratedName](value:string){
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
  has_node_and_resource(path:string){return this.get_node_and_resource(path)[0]!=null}
  get_node_and_resource(path:string):[Node|null,InstanceType<typeof ResourceParent>|null,string]{
    if(typeof GDMINI_INDEXED_PROPERTY!=='undefined'&&!GDMINI_INDEXED_PROPERTY)throw Error('Node resource paths not linked')
    if(path===':'||path.includes('::'))return [null,null,'']
    const [target,...sub]=path.split(':')
    const self=this as unknown as Node
    const node=target?self.get_node_or_null(target):sub.length?self:null
    if(!node)return [null,null,'']
    if(sub[sub.length-1]==='')sub.pop()
    let resource:InstanceType<typeof ResourceParent>|null=null
    for(let i=0;i<sub.length;i++){
      const next=readField(resource??node,sub[i])
      if(next===missingField)return [null,resource,'']
      if(!(next instanceof ResourceParent))return [node,resource,':'+sub.slice(i).join(':')]
      resource=next
    }
    return [node,resource,'']
  }
  is_ancestor_of(other:Node):boolean{
    for(let p=other.get_parent();p;p=p.get_parent())if(p===(this as unknown as Node))return true
    return false
  }
  get_index(includeInternal=false):number{
    const self=this as unknown as Node
    const parent=self[state].parent?.[state]
    if(!parent||!includeInternal&&self[state].internal)return -1
    return parent.children.indexOf(self)-(includeInternal?0:parent.front??0)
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
    const mode=child[state].internal,front=s.front??0,back=s.back??0
    const base=mode===1?0:mode===2?s.children.length-back:front
    const count=mode===1?front:mode===2?back:s.children.length-front-back
    if(index<0)index+=count
    if(!Number.isInteger(index)||index<0||index>count){
      if(diagnostic){diagnostic('Invalid new child index: '+index+'.');return}
      throw RangeError('Invalid child index')
    }
    // The public index exactly one beyond the final child means append.
    if(index===count)index--
    index+=base
    if(s.children[index]===child)return
    s.children.splice(s.children.indexOf(child),1)
    s.children.splice(index,0,child)
    if(treeSignals)s.tree?.tree_changed.emit()
    self[childOrderChanged]?.()
    notifyScript(self,24)
    if(treeSignals)self.child_order_changed.emit()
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
  replace_by(next:Node,keepGroups=false){
    if(typeof GDMINI_NODE_REPLACE!=='undefined'&&!GDMINI_NODE_REPLACE)return
    const node=this as unknown as Node,parent=node.get_parent()
    if(!next||next===node||next.get_parent()||next.is_inside_tree()||!next[alive]||next.is_ancestor_of(node))return
    const owner=node.owner,owned:Node[]=[],inherited:Node[]=[]
    for(const child of node.get_children()){
      propagate(child,n=>{
        if(n.owner===node)owned.push(n)
        else if(owner&&n.owner===owner)inherited.push(n)
      },true)
    }
    if(keepGroups)for(const name of node.get_groups())next.add_to_group(name)
    replaceSignalTarget(node,next)
    if(parent){
      const at=node.get_index()
      parent.remove_child(node)
      parent.add_child(next)
      if(at>=0)parent.move_child(next,at)
    }
    node.replacing_by.emit(next)
    for(const child of node.get_children()){
      node.remove_child(child)
      next.add_child(child)
    }
    next.owner=owner
    for(const n of owned)if(next.is_ancestor_of(n))n.owner=next
    for(const n of inherited)if(owner?.is_ancestor_of(n))n.owner=owner
    next.scene_file_path=node.scene_file_path
  }
  propagate_call(method:string,args:unknown[]=[],parentFirst=false){
    if(typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS)
      propagate(this as unknown as Node,n=>invokeGroupMember(n,false,method,args),parentFirst)
  }
  propagate_notification(what:number){
    if(notifications)propagate(this as unknown as Node,n=>notifyScript(n,what),true)
  }
  find_children(pattern:string,type='',recursive=true,owned=true){
    const found:Node[]=[]
    const visit=(parent:Node)=>{
      for(const child of childrenOf(parent)){
        if(owned&&!child.owner)continue
        if((!pattern||matches(child.name,pattern))&&(!type||child[matchesClass](type)))found.push(child)
        if(recursive)visit(child)
      }
    }
    visit(this as unknown as Node)
    return found
  }
  is_greater_than(other:Node):boolean{
    const node=this as unknown as Node,tree=node[state].tree
    return !!tree&&!!other&&tree===other[state].tree&&tree[compareOrder](node,other)
  }
  get_tree_string(){
    const root=this as unknown as Node
    let result=''
    const visit=(node:Node,base:string)=>{
      result+=(base||'.')+'\n'
      for(const child of childrenOf(node))visit(child,(base?base+'/':'')+child.name)
    }
    visit(root,'')
    return result
  }
  get_tree_string_pretty(){
    let result=''
    const visit=(node:Node,prefix:string,last:boolean)=>{
      result+=prefix+(last?' ┖╴':' ┠╴')+node.name+'\n'
      const children=childrenOf(node)
      children.forEach((child,i)=>visit(child,prefix+(last?'   ':' ┃ '),i===children.length-1))
    }
    visit(this as unknown as Node,'',true)
    return result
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
    if(notifications)notifyScript(n,2001)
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
function retranslate(node:Node){
  node[translationChanged]?.()
  notifyScript(node,2010)
  for(const child of childrenOf(node))retranslate(child)
}
class DomainNode extends DuplicateBase {
  #inheritDomain=true
  get_translation_domain():string{
    return this.#inheritDomain?(this as unknown as Node).get_parent()?.get_translation_domain()??'':super.get_translation_domain()
  }
  set_translation_domain(name:string){
    if(!this.#inheritDomain&&this.get_translation_domain()===name)return
    this.#inheritDomain=false
    super.set_translation_domain(name)
    this.#refreshDomain()
  }
  set_translation_domain_inherited(){
    if(this.#inheritDomain)return
    this.#inheritDomain=true
    this.#refreshDomain()
  }
  #refreshDomain(){
    const self=this as unknown as Node
    for(const child of childrenOf(self))if(child.#inheritDomain)child.#refreshDomain()
    if(self.is_inside_tree()&&self.auto_translate_mode!==2){
      self[translationChanged]?.()
      notifyScript(self,2010)
    }
  }
}
const DomainNodeBase=(typeof GDMINI_TRANSLATION_DOMAINS==='undefined'||GDMINI_TRANSLATION_DOMAINS?
  DomainNode:DuplicateBase) as typeof DomainNode
class LocalizedNode extends DomainNodeBase {
  #mode=0
  get auto_translate_mode(){return this.#mode}
  set auto_translate_mode(mode:number){
    if(mode===this.#mode)return
    if(mode!==0&&mode!==1&&mode!==2)throw RangeError('Invalid auto translate mode')
    this.#mode=mode
    retranslate(this as unknown as Node)
  }
  set_auto_translate_mode(mode:number){this.auto_translate_mode=mode}
  get_auto_translate_mode(){return this.#mode}
  can_auto_translate():boolean{
    for(let n:Node|null=this as unknown as Node;n;n=n.get_parent()){
      if(n.auto_translate_mode!==0)return n.auto_translate_mode===1
    }
    return true
  }
  atr(message:string,context='',service=this[translator]){
    return this.can_auto_translate()?this.tr(message,context,service):message
  }
}
const LocaleNodeBase=(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION?LocalizedNode:DuplicateBase) as typeof LocalizedNode
class MultiplayerNode extends LocaleNodeBase {
  #authority=1
  get multiplayer(){return this.get_multiplayer()}
  get_multiplayer():MultiplayerAPI|null{
    const node=this as unknown as Node
    return node[state].tree?.get_multiplayer(node.get_path())??null
  }
  set_multiplayer_authority(id:number,recursive=true){
    this.#authority=id
    if(recursive)for(const child of childrenOf(this as unknown as Node))child.set_multiplayer_authority(id)
  }
  get_multiplayer_authority(){return this.#authority}
  is_multiplayer_authority(){return this.multiplayer?.get_unique_id()===this.#authority}
}
class RPCNode extends MultiplayerNode {
  rpc(name:string,...args:unknown[]){return this.rpc_id(0,name,...args)}
  rpc_id(id:number,name:string,...args:unknown[]){return this.get_multiplayer()?.rpc(id,this,name,args)??3}
  rpc_config(name:string,config:unknown){configureRPC(this,name,config)}
  get_node_rpc_config(){return rpcConfig(this)}
}
const NetworkNodeBase=(typeof GDMINI_SCENE_RPC==='undefined'||GDMINI_SCENE_RPC?RPCNode:
  typeof GDMINI_SCENE_MULTIPLAYER==='undefined'||GDMINI_SCENE_MULTIPLAYER?MultiplayerNode:LocaleNodeBase) as typeof RPCNode
const aboutToDelete=/* @__PURE__ */ new WeakSet<Node>()
export function beforeDelete(node:Node){
  if(notifications&&!aboutToDelete.has(node)){
    aboutToDelete.add(node)
    notifyScript(node,1,true)
  }
}
function releaseDetached(n:Node){
  if(!n[alive])return
  const s=n[state]
  if(s.tree||s.parent)throw Error('Release requires a detached root')
  beforeDelete(n)
  for(let i=s.children.length-1;i>=0;i--){
    const child=s.children[i]
    beforeDelete(child)
    notifyScript(child,19)
    child[state].parent=null;releaseDetached(child)
  }
  s.children.length=0;s.subCanvases=0;s.last=null
  notifyScript(n,3,true)
  n[dispose]()
}

class KeyInputNode extends NetworkNodeBase {
  [shortcutContext]?():Node|null
  [nativeShortcut]?(event:InputEvent):void
  is_processing_shortcut_input(this:Node){return this[state].shortcut===true}
  set_process_shortcut_input(this:Node,enable:boolean){
    const s=this[state]
    if(s.shortcut===enable)return
    s.shortcut=enable
    s.tree?.[syncNodeLists](this)
  }
  is_processing_unhandled_key_input(this:Node){return this[state].unhandledKey===true}
  set_process_unhandled_key_input(this:Node,enable:boolean){
    const s=this[state]
    if(s.unhandledKey===enable)return
    s.unhandledKey=enable
    s.tree?.[syncNodeLists](this)
  }
  _shortcut_input(_event:InputEvent):void{}
  _unhandled_key_input(_event:InputEvent):void{}
}
const KeyNodeBase=(typeof GDMINI_KEY_INPUT==='undefined'||GDMINI_KEY_INPUT?KeyInputNode:NetworkNodeBase) as typeof KeyInputNode

export class Node extends KeyNodeBase {
  [translationChanged]?():void
  [visibilityMounted]?():void
  [postEntered]?():void
  [childOrderChanged]?():void
  [samplePose]?(phase:'reset'|'tick'|'pause'):void
  [reparentPose]?(parent:Node):(()=>void)|undefined
  readonly [state]:State={parent:null,children:[],tree:null,last:null,queued:false,
    request:true,ready:false,blocked:0,generation:0,idle:false,physics:false,input:false,
    hasInternal:false,order:0,enteredStep:0,stepMask:0,subCanvases:0}
  scene_file_path=''
  get_scene_file_path(){return this.scene_file_path}
  set_scene_file_path(path:string){this.scene_file_path=path}
  get_name(){return this.name}
  set_name(value:string){this.name=value}
  get_process_priority(){return this.process_priority}
  set_process_priority(priority:number){this.process_priority=priority}
  get_physics_process_priority(){return this.process_physics_priority}
  set_physics_process_priority(priority:number){this.process_physics_priority=priority}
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
    const tree=this[state].tree
    const previous=notifications&&tree?this.can_process():false
    const enabled=notifications&&tree?effectiveMode(this)!==4:false
    this.#mode=value
    if(tree&&(prev!==0)!==(value!==0))tree[adjustProcessMode](value!==0?1:-1)
    if(notifications&&tree)processChanges(this,previous,enabled)
    if(processingListeners&&tree)notifyProcessing(tree)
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
  readonly replacing_by=(typeof GDMINI_NODE_REPLACE==='undefined'||GDMINI_NODE_REPLACE)?new Signal<[Node]>(this):undefined!
  readonly renamed=treeSignals?new Signal(this):undefined!
  readonly child_order_changed=treeSignals?new Signal(this):undefined!
  readonly ready=new Signal(this)
  readonly tree_entered=new Signal(this)
  readonly tree_exiting=new Signal(this)
  readonly tree_exited=new Signal(this)
  readonly child_entered_tree=new Signal<[Node]>(this)
  readonly child_exiting_tree=new Signal<[Node]>(this)
  get_parent(){return this[state].parent}
  get_children(includeInternal=false){
    const {children,front=0,back=0}=this[state]
    return includeInternal?[...children]:children.slice(front,children.length-back)
  }
  get_child_count(includeInternal=false){
    const s=this[state]
    return s.children.length-(includeInternal?0:(s.front??0)+(s.back??0))
  }
  get_child(i:number,includeInternal=false):Node|null{
    const s=this[state],count=this.get_child_count(includeInternal)
    if(i<0)i+=count
    return i<0||i>=count?null:s.children[i+(includeInternal?0:s.front??0)]??null
  }
  get_tree(){const t=this[state].tree;if(!t)throw Error('Outside SceneTree');return t}
  get_viewport():Node|null{
    if(nestedViewports)for(let p:Node|null=this;p;p=p[state].parent){
      if(canvasViewport in p)return p
    }
    return this[state].tree?.root??null
  }
  get_window(){
    if(typeof GDMINI_UI_DIALOG==='undefined'||GDMINI_UI_DIALOG)
      for(let p:Node|null=this;p;p=p[state].parent)if(canvasViewport in p&&'guiDialogDraw' in p)return p
    return this[state].tree?.root??null
  }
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
    if(internal!==0&&internal!==1&&internal!==2)throw RangeError('Invalid internal child mode')
    const s=this[state],c=child[state]
    for(let p:Node|null=this;p;p=p.get_parent())if(p===child)throw Error('Node cycle')
    if(s.blocked||c.parent||c.tree||!child[alive]||!this[alive])throw Error('Invalid node ownership')
    if(!child.name||s.children.some(n=>n.name===child.name)){
      // Generated names, like Godot's, are process-local. They bypass the
      // user-facing validation which reserves @ for internal node names.
      const type=typeof child.get_class==='function'?child.get_class():'Node'
      if(force_readable_name)child[assignGeneratedName](readableName(child.name||type,this,child))
      else{
        let generated:string
        do{generated='@'+type+'@'+(++autoName)}while(s.children.some(n=>n.name===generated))
        child[assignGeneratedName](generated)
      }
    }
    c.parent=this
    if(internal===1){
      c.internal=1
      const at=s.front??0
      s.children.splice(at,0,child)
      s.front=at+1
    }else if(internal===2){
      c.internal=2
      s.back=(s.back??0)+1
      s.children.push(child)
    }else if(s.back)s.children.splice(s.children.length-s.back,0,child)
    else s.children.push(child)
    const subAdd=c.subCanvases+(canvasViewport in child||subCanvasMarker in child?1:0)
    if(subAdd)for(let p:Node|null=this;p;p=p[state].parent)p[state].subCanvases+=subAdd
    notifyScript(child,18)
    this[childOrderChanged]?.()
    if(s.tree)s.tree.attach(child)
    notifyScript(this,24)
    if(treeSignals)this.child_order_changed.emit()
  }
  add_sibling(sibling:Node,force_readable_name=false){
    const parent=this[state].parent
    if(!parent)throw Error('Cannot add sibling to a node without a parent')
    const s=parent[state],mode=this[state].internal??0
    const idx=s.children.indexOf(this)-(mode===1?0:mode===2?s.children.length-(s.back??0):s.front??0)
    const count=mode===1?(s.front??0):mode===2?(s.back??0):parent.get_child_count()
    parent.add_child(sibling,force_readable_name,mode)
    if(idx>=0&&idx+1<count){
      parent.move_child(sibling,idx+1)
    }
  }
  get_process_delta_time():number{
    const tree=this[state].tree??this[state].last
    return tree?.processDelta??(1/60)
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
    notifyScript(child,19)
    s.children.splice(s.children.indexOf(child),1)
    if(child[state].internal===1)s.front=(s.front??0)-1
    if(child[state].internal===2)s.back=(s.back??0)-1
    child[state].internal=undefined
    child[state].parent=null
    const subRem=child[state].subCanvases+(canvasViewport in child||subCanvasMarker in child?1:0)
    if(subRem)for(let p:Node|null=this;p;p=p[state].parent)p[state].subCanvases-=subRem
    this[childOrderChanged]?.()
    notifyScript(this,24)
    if(treeSignals)this.child_order_changed.emit()
    if(tree)tree.afterExit(child)
    else if(nodeGroups)releaseOwnership(child)
  }
  get_node_or_null(path:string):Node|null{
    if(!path||path===':'||path.includes('::'))return null
    const sub=path.indexOf(':')
    if(sub>=0)path=path.slice(0,sub)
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
  free(){
    const parent=this.get_parent()
    if(parent){
      beforeDelete(this)
      parent.remove_child(this)
    }
    releaseDetached(this)
  }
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
  [nativeInput]?(_event:InputEvent):void
  _unhandled_input(_event:InputEvent):void{}
  _physics_process(_delta:number):void{}
  _process(_delta:number):void{}
  [defer](action:()=>void){
    const t=this[state].tree??this[state].last
    if(!t)throw Error('No owning SceneTree')
    t.defer(action)
  }
  [internalActive](_physics:boolean):boolean{return false}
  [internalStep](_physics:boolean,_delta:number,_unscaled?:number):void{}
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
const flushUniqueCalls=/* @__PURE__ */ Symbol('flushUniqueCalls')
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
class ActionTree extends IndexedTree {
  #uniqueCalls?:Map<string,()=>void>
  [flushUniqueCalls](){
    const calls=this.#uniqueCalls
    if(!calls)return
    this.#uniqueCalls=undefined
    for(const call of calls.values())call()
  }
  #each(flags:number,group:string,apply:(node:Node)=>void){
    const tree=this as unknown as SceneTree
    const list=this.get_nodes_in_group(group)
    if(flags&1)list.reverse()
    for(const node of list){
      if(!node[alive]||node[state].tree!==tree)continue
      if(flags&2)tree.defer(()=>{if(node[alive])apply(node)})
      else apply(node)
    }
  }
  call_group(group:string,method:string,...args:unknown[]){this.call_group_flags(0,group,method,...args)}
  call_group_flags(flags:number,group:string,method:string,...args:unknown[]){
    if(!groupActions||!this.has_group(group))return
    if((flags&6)===6){
      // The first invocation wins, including its arguments. Unique calls
      // resolve membership again when the current process phase finishes.
      const key=JSON.stringify([group,method])
      this.#uniqueCalls??=new Map()
      if(!this.#uniqueCalls.has(key))this.#uniqueCalls.set(key,()=>this.call_group(group,method,...args))
      return
    }
    if(typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS)
      this.#each(flags,group,n=>invokeGroupMember(n,false,method,args))
  }
  set_group(group:string,key:string,value:unknown){this.set_group_flags(0,group,key,value)}
  set_group_flags(flags:number,group:string,key:string,value:unknown){
    if(typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS)
      this.#each(flags,group,n=>invokeGroupMember(n,true,key,[value]))
  }
  notify_group(group:string,what:number){this.notify_group_flags(0,group,what)}
  notify_group_flags(flags:number,group:string,what:number){
    if(notifications)this.#each(flags,group,n=>notifyScript(n,what))
  }
}
const GroupBase=(typeof GDMINI_GROUP_ACTIONS==='undefined'||GDMINI_GROUP_ACTIONS||
  typeof GDMINI_NOTIFICATIONS==='undefined'||GDMINI_NOTIFICATIONS?ActionTree:
  typeof GDMINI_NODE_GROUPS==='undefined'||GDMINI_NODE_GROUPS?IndexedTree:GDObject) as typeof ActionTree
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
class MultiplayerTree extends TreeBase {
  multiplayer_poll=true
  #default?:MultiplayerAPI
  #overrides=new Map<string,MultiplayerAPI>()
  set_multiplayer_poll_enabled(enable:boolean){this.multiplayer_poll=enable}
  is_multiplayer_poll_enabled(){return this.multiplayer_poll}
  get_multiplayer(path=''):MultiplayerAPI{
    if(path)for(const [root,api] of this.#overrides)
      if(path===root||path.startsWith(root+'/'))return api
    if(!this.#default)this.set_multiplayer(MultiplayerAPI.create_default_interface())
    return this.#default!
  }
  set_multiplayer(api:MultiplayerAPI|null,path=''){
    if(api!=null&&!(api instanceof MultiplayerAPI))return
    if(!path){
      if(!api)return
      const root='/'+((this as unknown as SceneTree).root?.name||'root')
      this.#default?.object_configuration_remove(null,root)
      this.#default?.[bindMultiplayerTree]()
      this.#default=api
      api[bindMultiplayerTree](this as unknown as SceneTree)
      api.object_configuration_add(null,root)
      return
    }
    if(!path.startsWith('/'))return
    const old=this.#overrides.get(path)
    if(old){old.object_configuration_remove(null,path);old[bindMultiplayerTree]()}
    else if(api)for(const parent of this.#overrides.keys())if(path.startsWith(parent+'/'))return
    if(api){
      this.#overrides.set(path,api)
      api[bindMultiplayerTree](this as unknown as SceneTree)
      api.object_configuration_add(null,path)
    }else this.#overrides.delete(path)
  }
  protected pollMultiplayer(){
    if(!this.multiplayer_poll)return
    this.#default?.poll()
    if(this.#overrides.size)for(const [path,api] of [...this.#overrides])
      if(this.#overrides.get(path)===api)api.poll()
  }
}
const NetworkTreeBase=(typeof GDMINI_SCENE_MULTIPLAYER==='undefined'||GDMINI_SCENE_MULTIPLAYER?
  MultiplayerTree:TreeBase) as typeof MultiplayerTree
export class SceneTree extends NetworkTreeBase {
  declare [canvasTransforms]?:Set<Node>
  declare [processingChanged]?:Set<()=>void>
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
  readonly tree_changed=treeSignals?new Signal(this):undefined!
  readonly node_added=treeSignals?new Signal<[Node]>(this):undefined!
  readonly node_removed=treeSignals?new Signal<[Node]>(this):undefined!
  readonly node_renamed=treeSignals?new Signal<[Node]>(this):undefined!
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
  [compareOrder](a:Node,b:Node){this.#ensureOrder();return a[state].order>b[state].order}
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
    const wantUnhandled=emitMouse&&s.unhandled===true||keyInput&&(s.shortcut===true||s.unhandledKey===true)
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
    if(notifications&&this.#root)propagate(this.#root,node=>{
      const mode=effectiveMode(node)
      if(mode!==3&&mode!==4)notifyScript(node,node.can_process()?15:14)
    },true)
    if(processingListeners)notifyProcessing(this)
    if(interpolation&&value&&this.physics_interpolation)
      for(const n of this[poseClients])if(!n.can_process())n[samplePose]!('pause')
  }
  #root:Node|null=null
  #deletions=new Set<Node>()
  #messages:(()=>void)[]=[]
  #phase:'idle'|'physics'|'process'|'deleting'='idle'
  ticks=0
  #processDelta=1/60
  physicsDelta:number
  get processDelta(){return this.#processDelta}
  constructor(hz=60,readonly services:Services={}){
    super()
    if(!Number.isInteger(hz)||hz<=0)throw Error('Invalid physics tick rate')
    this.dt=1/hz;this.input=services.input??new InputState();this.#viewport=services.viewport
    if((typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION)&&services.translation)
      services.translation.onChanged=()=>{if(this.#root)retranslate(this.#root)}
    if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)this.input.inject=event=>this.inputEvent(event)
    if(emitMouse||typeof GDMINI_CURSOR_SHAPE!=='undefined'&&GDMINI_CURSOR_SHAPE)this.input.pointing=services
    if(emitMouse&&this.#viewport)this.#viewport.emulatesTouch=()=>!!services.emulateTouchFromMouse
    this.physicsDelta=this.dt
    services.timing?.attachMainLoop?.(this)
    if(this.#viewport)this.input.vibration=ms=>this.#viewport?.display?.vibrate?.(ms)
    if(interpolation)this.physics_interpolation=services.physicsInterpolation??false
  }
  get root(){return this.#root}
  get_root(){return this.#root}
  #nodeCount=0
  get_node_count(){return this.#nodeCount}
  get_frame(){return this.ticks}
  quitRequested=false
  exitCode=0
  quit(exitCode=0){this.exitCode=exitCode;this.quitRequested=true}
  get_processed_tweens(){return this.services.tweens?.getProcessed?.()??[]}
  queue_delete(node:Node){if(node instanceof Node&&node[alive])this.enqueue(node)}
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
      // Also index IDs returned indirectly by space queries and collisions.
      if(typeof GDMINI_INSTANCE_SCOPE==='undefined'||GDMINI_INSTANCE_SCOPE)this.services.instances?.remember(n)
      if(typeof GDMINI_TRANSLATION==='undefined'||GDMINI_TRANSLATION){
        const changed=n[translator]!==this.services.translation
        n[translator]=this.services.translation
        if(changed||n[translator])n[translationChanged]?.()
      }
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
      this.#nodeCount++
      n[entered]()
      if(typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY)n[visibilityMounted]?.()
      notifyScript(n,10)
      n._enter_tree()
      n.tree_entered.emit()
      if(treeSignals)this.node_added.emit(n)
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
      notifyScript(n,2010)
      if(typeof GDMINI_POST_ENTER_2D==='undefined'||GDMINI_POST_ENTER_2D)n[postEntered]?.()
      notifyScript(n,27)
      if(s.request){
        s.request=false
        if(n._input!==Node.prototype._input)s.input=true
        if(emitMouse&&n._unhandled_input!==Node.prototype._unhandled_input)s.unhandled=true
        if(keyInput){
          if(n._shortcut_input!==Node.prototype._shortcut_input)s.shortcut=true
          if(n._unhandled_key_input!==Node.prototype._unhandled_key_input)s.unhandledKey=true
        }
        if(n._process!==Node.prototype._process)s.idle=true
        if(n._physics_process!==Node.prototype._physics_process)s.physics=true
        this[syncNodeLists](n)
        n[beforeReady]();n._ready();n[afterReady]();notifyScript(n,13);n.ready.emit()
      }
    }
    enter(node)
    if(!node.get_parent()||node.get_parent()!.is_node_ready())ready(node)
    if(treeSignals)this.tree_changed.emit()
  }
  detach(n:Node){
    const s=n[state]
    s.blocked++
    try{for(let i=s.children.length-1;i>=0;i--)this.detach(s.children[i])}finally{s.blocked--}
    n._exit_tree();n.tree_exiting.emit()
    notifyScript(n,11,true)
    this.#nodeCount--
    if(treeSignals)this.node_removed.emit(n)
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
    if(treeSignals)this.tree_changed.emit()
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
      beforeDelete(n)
      if(this.#root===n){this.detach(n);this.#root=null;this.afterExit(n)}
      else n.get_parent()?.remove_child(n)
      this.releaseSubtree(n)
    }
    this.#deletions.clear()
  }
  #step(physics:boolean,seconds:number,unscaled:number){
    if(this.quitRequested)return
    if(this.#phase!=='idle')throw Error('Reentrant scene step')
    if(!Number.isFinite(seconds+unscaled)||seconds<0||unscaled<0)throw Error('Invalid delta')
    const monitor=typeof GDMINI_PERFORMANCE==='undefined'||GDMINI_PERFORMANCE?this.services.performance:undefined
    const started=monitor?.ticks()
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
        if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)flushCanvasTransforms(this)
        this.ticks++;this.physics_frame.emit()
        if(picking)this.services.picking?.step(this.#root)
      }
      else {
        if(typeof GDMINI_SCENE_MULTIPLAYER==='undefined'||GDMINI_SCENE_MULTIPLAYER)this.pollMultiplayer()
        this.process_frame.emit();this.#drain();this.viewport?.flushTransforms()
        if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)flushCanvasTransforms(this)
      }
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
        if((mask&2)&&n[internalActive](physics))n[internalStep](physics,seconds,unscaled)
        if((physics?s.physics:s.idle)&&s.tree===this&&s.enteredStep!==stepId){
          if(physics)n._physics_process(seconds);else n._process(seconds)
          notifyScript(n,physics?16:17)
        }
      }
      if(groupActions)this[flushUniqueCalls]()
      this.#drain()
      if((typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)&&!physics)flushCanvasTransforms(this)
      if(!physics)this.finishProcess()
      if(timing)this.#advanceTimers(physics,seconds,unscaled)
      this.services.tweens?.step(physics,seconds,this.paused,unscaled)
      this.viewport?.flushTransforms()
      if(typeof GDMINI_CANVAS_NOTIFICATIONS==='undefined'||GDMINI_CANVAS_NOTIFICATIONS)flushCanvasTransforms(this)
      this.#flush()
      this.viewport?.flushTransforms()
      // Main::iteration drains deferred callbacks after SceneTree's delete
      // queue. A callback issued by a timer/tweener must not slip past the
      // next process_frame, even when no fixed step occurs in between.
      this.#phase=physics?'physics':'process'
      this.#drain()
      if(physics)for(const system of this[physicsSystems])if(!this.paused||system.whilePaused)system.step()
    } finally {
      this.input.endStep(physics)
      this.#phase='idle'
      if(started!==undefined)monitor!.record(physics,started)
    }
  }
  #mouseTouch?:number
  inputEvent(source:GameInputEvent,viewport=this.viewport,virtual=false){
    if((typeof GDMINI_MIDI_INPUT==='undefined'||GDMINI_MIDI_INPUT)&&source instanceof InputEventMIDI){
      this.#dispatch(source,viewport)
      return
    }
    if(shortcuts&&source instanceof InputEventShortcut){
      this.#dispatch(source,viewport)
      return
    }
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&source instanceof InputEventAction){
      this.input.actionEvent?.(source)
      this.#dispatch(source,viewport)
      return
    }
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&
        (source instanceof InputEventJoypadButton||source instanceof InputEventJoypadMotion)){
      const input=this.input as InputState&{joyButton?(id:number,button:number,down:boolean,e:InputEvent):void;
        joyMotion?(id:number,axis:number,value:number,e:InputEvent):void}
      if(source instanceof InputEventJoypadButton)input.joyButton?.(source.device,source.button_index,source.pressed,source)
      else input.joyMotion?.(source.device,source.axis,source.axis_value,source)
      this.#dispatch(source,viewport)
      return
    }
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&source instanceof InputEventKey){
      const action=this.input as InputState&{key?(physical:number,logical:number,down:boolean,modifiers:KeyModifiers,virtual:boolean,e:InputEventKey):void}
      if(!source.echo)action.key?.(source.physical_keycode,source.keycode,source.pressed,source.modifiers,virtual,source)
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
        const primary=event.is_pressed()?this.#mouseTouch===undefined:event.index===this.#mouseTouch
        if(primary){
          this.#mouseTouch=event.is_pressed()?event.index:undefined
          const mouse=new InputEventMouseButton(p,1,event.is_pressed(),event.canceled,true)
          mouse.double_click=event.double_tap
          mouse.window_id=event.window_id
          this.#dispatch(mouse,viewport)
        }
      }else if(s.emulateMouseFromTouch&&event instanceof InputEventScreenDrag&&event.index===this.#mouseTouch){
        this.#dispatch(copyMotion(event,new InputEventMouseMotion(p,event.relative,1,true)),viewport)
      }else if(s.emulateTouchFromMouse&&event instanceof InputEventMouseButton&&event.button_index===1){
        const touch=new InputEventScreenTouch(p,0,event.is_pressed(),event.canceled,true,event.double_click)
        touch.window_id=event.window_id
        this.#dispatch(touch,viewport)
      }else if(s.emulateTouchFromMouse&&event instanceof InputEventMouseMotion&&(event.button_mask&1)){
        this.#dispatch(copyMotion(event,new InputEventScreenDrag(p,0,event.relative,true)),viewport)
      }
    }
    this.#dispatch(event,viewport)
  }
  #dispatch(event:GameInputEvent,viewport=this.viewport,virtual=false){
    const source=(typeof GDMINI_WINDOW_INPUT==='undefined'||GDMINI_WINDOW_INPUT)&&viewport&&'position' in event&&
      (viewport.windowInput||event instanceof InputEventMouseButton)?viewport.windowSource(event):event
    if((typeof GDMINI_MOUSE_INPUT==='undefined'||GDMINI_MOUSE_INPUT)&&event instanceof InputEventMouseButton){
      const action=this.input as InputState&{button?(button:number,down:boolean,modifiers:KeyModifiers,emulated:boolean,virtual:boolean,e:InputEventMouseButton):void}
      action.button?.(event.button_index,event.is_pressed(),event.modifiers,event.emulated,virtual,source as InputEventMouseButton)
      if(viewport){
        const bit=1<<(event.button_index-1)
        viewport.mouseButtonMask=event.is_pressed()?viewport.mouseButtonMask|bit:viewport.mouseButtonMask&~bit
      }
    }
    if(emitMouse&&event instanceof InputEventMouseMotion)this.input.motion?.(event)
    if(nestedViewports&&event.device!==-2&&viewport?.windowInput&&
       !((typeof GDMINI_UI_DIALOG==='undefined'||GDMINI_UI_DIALOG)&&viewport.guiDialogs?.some(dialog=>dialog.exclusive))){
      if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)
        source.actionMap=(this.input as InputState&{map?:DigitalMap}).map
      viewport.windowInput(source)
    }
    this[viewportInput](event,viewport)
  }
  // Forwarded events enter at the viewport boundary. Emulation and physical
  // button state have already been processed once for the whole tree.
  [viewportInput](event:GameInputEvent,viewport:Services['viewport']){
    if(typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)
      event.actionMap=(this.input as InputState&{map?:DigitalMap}).map
    if(trackHandled&&viewport){
      viewport.beginInput()
      if(emitMouse&&'index' in event&&event.index===-1)viewport.mousePosition=event.position
      if((typeof GDMINI_UI_DIALOG==='undefined'||GDMINI_UI_DIALOG)&&viewport.guiDialogs?.length){
        const layers=viewport.guiDialogs
        for(let i=layers.length-1;i>=0;i--)if(layers[i].guiDialogInput(event)){
          viewport.set_input_as_handled()
          return
        }
      }
    }
    const sendShortcut=(n:Node)=>{
      if(event.device!==-2)n._shortcut_input(event)
      if(n[state].tree===this&&!viewport?.is_input_handled())n[nativeShortcut]?.(event)
    }
    const dispatchList=(phase:'input'|'shortcut'|'key'|'unhandled')=>{
      const unhandled=phase!=='input'
      let globalControls:Node[]|undefined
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
        if(s.tree!==this||((timing||typeof GDMINI_TOUCH_BUTTON==='undefined'||GDMINI_TOUCH_BUTTON)&&!n.can_process())||
           (nestedViewports&&nodeViewport(n)!==viewport))continue
        if(keyInput&&phase==='shortcut'){
          if(!s.shortcut)continue
          // A global Control shortcut runs after regular nodes and focused contexts.
          const context=n[shortcutContext]?.()
          if(context===null){(globalControls??=[]).push(n);continue}
          if(context){
            const focus=viewport?.guiOwner?.()
            let ancestor:Node|null=focus instanceof Node?focus:null
            while(ancestor&&ancestor!==context)ancestor=ancestor[state].parent
            if(!ancestor)continue
          }
          sendShortcut(n)
        }else if(keyInput&&phase==='key'){
          if(s.unhandledKey&&event.device!==-2)n._unhandled_key_input(event)
        }else if(emitMouse&&unhandled){
          if(s.unhandled===true&&event.device!==-2)n._unhandled_input(event)
        }else if(s.input){
          if(event.device!==-2)n._input(event)
          if((typeof GDMINI_TOUCH_BUTTON==='undefined'||GDMINI_TOUCH_BUTTON)&&s.tree===this&&!viewport?.is_input_handled())
            n[nativeInput]?.(event)
        }
      }
      if(keyInput&&globalControls)for(const n of globalControls){
        if(viewport?.is_input_handled())break
        if(n[state].tree===this&&n[state].shortcut)sendShortcut(n)
      }
    }
    if(this.#root)dispatchList('input')
    if((typeof GDMINI_GESTURE_INPUT==='undefined'||GDMINI_GESTURE_INPUT)&&event instanceof InputEventGesture){
      if(!trackHandled){viewport?.guiGesture?.(event);return}
      if(viewport&&!viewport.is_input_handled()&&viewport.guiGesture?.(event))viewport.set_input_as_handled()
      if(!viewport?.is_input_handled()&&this.#root)dispatchList('unhandled')
      return
    }
    // A script-only simulation can have an input map without a viewport. GUI
    // delivery is then absent but the remaining script phases still run.
    const actions=typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS
    const isKey=actions&&event instanceof InputEventKey
    const isButton=actions&&event instanceof InputEventJoypadButton
    const isShortcut=shortcuts&&event instanceof InputEventShortcut
    const isPointer=!(isKey||isButton||isShortcut||
      (typeof GDMINI_MIDI_INPUT==='undefined'||GDMINI_MIDI_INPUT)&&event instanceof InputEventMIDI||
      actions&&(event instanceof InputEventJoypadMotion||event instanceof InputEventAction))
    if(!trackHandled){
      if(isPointer)viewport?.guiInput?.(event as PointerEvent2D)
      return
    }
    if(viewport&&!viewport.is_input_handled()){
      if(isKey&&viewport.guiKey?.(event))viewport.set_input_as_handled()
      if(isPointer&&viewport.guiInput?.(event as PointerEvent2D))viewport.set_input_as_handled()
    }
    if(keyInput&&(isKey||isButton||isShortcut)&&!viewport?.is_input_handled()&&this.#root)dispatchList('shortcut')
    if(keyInput&&isKey&&!viewport?.is_input_handled()&&this.#root)dispatchList('key')
    if(!viewport?.is_input_handled()&&this.#root)dispatchList('unhandled')
    if(picking&&isPointer&&viewport)this.services.picking?.push(viewport,event as PointerEvent2D,viewport.is_input_handled())
  }
  physicsStep(unscaled=this.dt,scale=this.services.timing?.time_scale??1){this.#step(true,this.dt*scale,unscaled)}
  process(delta:number,unscaled=delta,scale=this.services.timing?.time_scale??1){this.#step(false,delta*scale,unscaled)}
}
