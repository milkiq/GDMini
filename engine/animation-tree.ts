import {Node,entered,leaving,internalActive,internalStep} from './tree.js'
import {alive,defer,Signal} from './object.js'
import {typedArray} from './collection-tags.js'
import {AnimationNode,AnimationRootNode,AnimationNodeAnimation,Parameters,remaining,stopped,
        type BlendConfig,type Evaluate,type Frame,type TimeInfo} from './animation-graph.js'
export {AnimationNode,AnimationRootNode,AnimationNodeSync,AnimationNodeOneShot,AnimationNodeAnimation,AnimationNodeTransition,
        AnimationNodeAdd2,AnimationNodeAdd3,AnimationNodeBlend2,AnimationNodeBlend3,AnimationNodeSub2,
        AnimationNodeTimeScale,AnimationNodeTimeSeek} from './animation-graph.js'
import {Color,Vector2} from './value.js'
import {type MotionValue,type PropertyChannel} from './property.js'
import {Animation,isLiveTrack,isPoseTrack,sample} from './animation.js'
import {AnimationMixer,AnimationPlayer,bindAnimationProperty,crossed,dispatchAnimationEvents,fadeCapture,mixLibraries,refreshTracks} from './animation-player.js'

export interface BlendNode extends BlendConfig {
  readonly name:string
  readonly inputs:readonly (string|null)[]
}

type Slot={node:AnimationNode|null,inputs:(string|null)[],position:Vector2,config?:BlendConfig,notify?:()=>void}
type NamedNode=[name:string,node:AnimationNode,inputs:(string|null)[],position?:[number,number]]
class Output extends AnimationNode {protected __names=['output']}
function ports(slot:Slot){
  if(slot.node&&!slot.config){
    const count=slot.node.get_input_count()
    while(slot.inputs.length<count)slot.inputs.push(null)
    slot.inputs.length=count
  }
  return slot.inputs
}

/** The exported graph carries no phase, player binding or parameter state. */
export class AnimationNodeBlendTree extends AnimationRootNode {
  readonly #slots=new Map<string,Slot>()
  readonly node_changed=new Signal<[string]>(this)
  graph_offset:Vector2
  constructor(path='',nodes:readonly (BlendNode|NamedNode)[]=[],output='',position:[number,number]=[300,150],
              offset:[number,number]=[0,0]){
    super(path)
    this.graph_offset=new Vector2(...offset)
    this.#slots.set('output',{node:new Output(),inputs:[output||null],position:new Vector2(...position)})
    for(const row of nodes){
      if(Array.isArray(row)){
        const [name,node,inputs,pos=[0,0]]=row
        this.#slots.set(name,{node,inputs,position:new Vector2(...pos)})
      }else{
        // Continue to accept descriptors emitted by pre-state-machine SDKs.
        this.#slots.set(row.name,{node:row.root??row.transition??null,config:row,inputs:[...row.inputs],position:new Vector2()})
      }
    }
    for(const slot of this.#slots.values())this.#observe(slot)
  }
  #observe(slot:Slot){
    const node=slot.node
    if(!node)return
    this.attachNode(node)
    if(!node.changed)return
    slot.notify=()=>{
      for(const [key,item] of this.#slots)if(item===slot){
        const size=item.inputs.length
        if(ports(item).length!==size)this.__revision++
        this.node_changed.emit(key)
        break
      }
    }
    node.changed.connect(slot.notify)
  }
  __slot(name:string){return this.#slots.get(name)!}
  get output(){return this.#slots.get('output')!.inputs[0]??''}
  get nodes():readonly BlendNode[]{
    const nodes:BlendNode[]=[]
    for(const [name,slot] of this.#slots)if(name!=='output'){
      const {config,node}=slot
      nodes.push({...(config??node!.__config()),name,inputs:ports(slot)})
    }
    return nodes
  }
  has_node(name:string){return this.#slots.has(name)}
  get_node(name:string){return this.#slots.get(name)?.node??null}
  get_node_list(){return typedArray([...this.#slots.keys()].sort(),'StringName')}
  get_node_position(name:string){return this.#slots.get(name)?.position??new Vector2()}
  set_node_position(name:string,pos:Vector2){
    const slot=this.#slots.get(name)
    if(slot)slot.position=pos
  }
  get_graph_offset(){return this.graph_offset}
  set_graph_offset(value:Vector2){this.graph_offset=value}
  rename_node(name:string,next:string){
    const slot=this.#slots.get(name)
    if(!slot||name==='output'||!next||/[/:]/.test(next)||this.has_node(next))return
    this.#slots.delete(name)
    this.#slots.set(next,slot)
    for(const item of this.#slots.values()){
      const i=item.inputs.indexOf(name)
      if(i!==-1)item.inputs[i]=next
    }
    this.__revision++
    this.animation_node_renamed.emit(this.get_instance_id(),name,next)
    this.tree_changed.emit()
  }
  remove_node(name:string){
    const slot=this.#slots.get(name)
    if(!slot||name==='output')return
    if(slot.node){
      this.detachNode(slot.node)
      if(slot.notify)slot.node.changed?.disconnect(slot.notify)
    }
    this.#slots.delete(name)
    for(const item of this.#slots.values()){
      const i=item.inputs.indexOf(name)
      if(i!==-1)item.inputs[i]=null
    }
    this.__revision++
    this.animation_node_removed.emit(this.get_instance_id(),name)
    this.changed?.emit()
    this.tree_changed.emit()
  }
  add_node(name:string,node:AnimationNode,position=new Vector2()){
    if(!name||/[/:]/.test(name)||this.has_node(name)||!(node instanceof AnimationNode)||node===this)
      throw Error('Invalid BlendTree node '+name)
    const slot={node,position,inputs:new Array(node.get_input_count()).fill(null)}
    this.#observe(slot)
    this.#slots.set(name,slot)
    this.structureChanged()
  }
  connect_node(name:string,index:number,source:string){
    const slot=this.#slots.get(name)
    if(!slot||!Number.isInteger(index)||index<0||index>=ports(slot).length||source==='output'||!this.has_node(source))
      throw Error('Invalid BlendTree connection')
    for(const other of this.#slots.values())if(ports(other).includes(source))throw Error('BlendTree output already connected')
    const pending=[source],visited=new Set<string>()
    while(pending.length){
      const key=pending.pop()!
      if(key===name||visited.has(key))throw Error('Cyclic BlendTree connection')
      visited.add(key)
      for(const input of this.#slots.get(key)!.inputs)if(input)pending.push(input)
    }
    slot.inputs[index]=source
    this.__revision++
    this.changed?.emit()
    if(slot.node)this.node_updated.emit(slot.node.get_instance_id())
  }
  disconnect_node(name:string,index:number){
    const slot=this.#slots.get(name)
    if(!slot||!Number.isInteger(index)||index<0||index>=ports(slot).length)throw Error('Invalid BlendTree input')
    slot.inputs[index]=null
    this.__revision++
    if(slot.node)this.node_updated.emit(slot.node.get_instance_id())
  }
}

type Weights=number|ReadonlyMap<string,number>
const f=Math.fround,epsilon=f(1e-5)
const weightAt=(weights:Weights,key:string)=>typeof weights==='number'?weights:weights.get(key)??0
const used=(k:number)=>Math.abs(k)>=epsilon
function anyWeight(weights:Weights){
  if(typeof weights==='number')return used(weights)
  for(const w of weights.values())if(used(w))return true
  return false
}
function mod(n:number,d:number){return n<0?((n%d)+d)%d:n%d}

type Sample={clip:Animation,from:number,to:number,seek:boolean,external?:boolean,backward:boolean,wrapped:boolean,weights:Weights}
type Migration={params:Parameters,paths:Map<string,string>}
class State {
  readonly args:State[]=[]
  readonly children=new Map<object,State>()
  readonly filter?:Set<string>
  evaluate?:Evaluate
  leaf?:AnimationNodeAnimation
  time:TimeInfo=stopped
  reverse=false
  fadeIn=0
  fadeOut=0
  restart=-1
  constructor(readonly row:BlendNode,readonly prefix:string,readonly source?:AnimationNode|null) {
    if(row.filters)this.filter=new Set(row.filters)
  }
  migrate(old?:State,move?:Migration){
    if(!old||!move||old.source!==this.source)return
    move.paths.set(this.prefix,old.prefix)
    this.time=old.time
    this.reverse=old.reverse
    this.fadeIn=old.fadeIn
    this.fadeOut=old.fadeOut
    this.restart=old.restart
  }
}

function zeroLike(value:MotionValue):MotionValue{
  if(value instanceof Vector2)return new Vector2()
  if(value instanceof Color)return new Color(0,0,0,0)
  switch(typeof value){
    case 'number':return 0
    case 'boolean':return false
    case 'string':return ''
    default:return null
  }
}

/** Accumulate differences from the first RESET key. Missing tracks contribute
 * zero difference, even if every branch omits the property for one sample. */
class Accumulator {
  current:MotionValue=null
  discrete=false
  continuous=false
  constructor(readonly channel:PropertyChannel,readonly base:MotionValue,readonly round:boolean){}
  reset(){
    this.current=typeof this.base==='boolean'?Number(this.base):this.base
    this.discrete=false;this.continuous=false
  }
  add(v:MotionValue,w:number){
    this.continuous=true
    const b=this.base,x=this.current
    if(typeof x==='number'&&(typeof v==='number'||typeof v==='boolean'))
      this.current=x+(Number(v)-Number(b))*w
    else if(x instanceof Vector2&&b instanceof Vector2&&v instanceof Vector2)
      this.current=x.plus(v.minus(b).times(w))
    else if(x instanceof Color&&b instanceof Color&&v instanceof Color){
      const mix=(sum:number,key:number,seed:number)=>f(sum+f(f(key-seed)*w))
      this.current=new Color(mix(x.r,v.r,b.r),mix(x.g,v.g,b.g),mix(x.b,v.b,b.b),mix(x.a,v.a,b.a))
    }else if(v!=null)this.current=v
  }
  write(){
    const x=this.current
    this.channel.write(typeof x!=='number'?x:
      typeof this.base==='boolean'?f(x)>=0.5:
        this.round?Math.sign(x)*Math.round(Math.abs(x)):x)
  }
}

export class AnimationTree extends AnimationMixer {
  readonly animation_player_changed=new Signal(this)
  #graph:AnimationRootNode|null=null
  #entry:State|null=null
  #player=''
  #start=true
  #epoch=0
  #states=new Map<string,State>()
  #versions=new Map<AnimationRootNode,number>()
  #params=new Parameters()
  #tracks=new Set<string>()
  #pose=new Map<string,Accumulator>()
  #root:Node|null=null
  #samples:Sample[]=[]
  #processing=false
  constructor(...libraries:ConstructorParameters<typeof AnimationMixer>){
    super(...libraries)
    this.deterministic=true
    this.callback_mode_discrete=2
  }
  [refreshTracks](){
    this.#root=null
    this.#pose.clear()
    this.#tracks.clear()
    this.#epoch++
  }
  get tree_root(){return this.#graph}
  set tree_root(graph:AnimationRootNode|null){
    if(graph!==null&&!(graph instanceof AnimationRootNode))throw TypeError('Expected an AnimationRootNode')
    if(graph===this.#graph)return
    this.#graph=graph
    this.#states.clear()
    this.#versions.clear()
    this.#params=new Parameters()
    this.#entry=null
    this.#reset()
  }
  #prepare(){
    const root=this.#graph
    if(!root)return
    if(this.#entry){
      let dirty=false
      for(const [graph,version] of this.#versions)if(graph.__revision!==version){dirty=true;break}
      if(!dirty)return
    }
    // Rebuild on structural edits only. Slot identities distinguish two
    // occurrences of the same shared Resource, even after a rename.
    const states=this.#states,versions=this.#versions,params=this.#params
    const move=this.#entry?{params,paths:new Map<string,string>()}:undefined
    this.#states=new Map()
    this.#versions=new Map()
    this.#params=new Parameters()
    try{
      const next=this.#build(root,'parameters/',new Set(),this.#entry??undefined,move)
      if(move)for(const [path,value] of this.#params){
        const split=path.lastIndexOf('/conditions/')>=0?path.lastIndexOf('/conditions/')+1:path.lastIndexOf('/')+1
        const prefix=move.paths.get(path.slice(0,split))
        if(!prefix)continue
        const saved=params.get(prefix+path.slice(split))
        if(saved!==undefined&&typeof saved===typeof value&&
           (typeof value!=='object'||value instanceof Vector2&&saved instanceof Vector2))this.#params.set(path,saved)
      }
      this.#entry=next
    }catch(error){
      this.#states=states
      this.#versions=versions
      this.#params=params
      throw error
    }
  }
  #build(graph:AnimationRootNode|null,key:string,ancestors:Set<AnimationRootNode>,old?:State,move?:Migration):State{
    if(old?.source!==graph)old=undefined
    const state=new State({name:'',kind:'Root',inputs:[]},key,graph)
    state.migrate(old,move)
    this.#states.set(key,state)
    if(!graph)return state // Start and End have no animation.
    this.#versions.set(graph,graph.__revision)
    if(ancestors.has(graph))throw Error('Recursive animation graph')
    ancestors.add(graph)
    if(graph instanceof AnimationNodeBlendTree){
      const nodes=new Map<string,State>(),rows=graph.nodes
      for(const row of rows){
        const path=key+row.name+'/',slot=graph.__slot(row.name),prev=old?.children.get(slot)
        if(row.root){
          const child=this.#build(row.root,path,ancestors,prev,move)
          state.children.set(slot,child)
          nodes.set(row.name,child)
          continue
        }
        const child=new State(row,path,slot.config?null:slot.node)
        child.migrate(prev,move)
        state.children.set(slot,child)
        nodes.set(row.name,child)
        this.#states.set(path,child)
        switch(row.kind){
          case 'Transition':child.evaluate=row.transition!.__create(path,this.#params);break
          case 'OneShot':
            this.#params.set(path+'request',0)
            this.#params.output(path+'active',false)
            this.#params.output(path+'internal_active',false)
            break
          case 'TimeSeek':this.#params.set(path+'seek_request',-1);break
          case 'TimeScale':this.#params.set(path+'scale',1);break
          case 'Sub2':this.#params.set(path+'sub_amount',0);break
          case 'Add2':case 'Add3':this.#params.set(path+'add_amount',0);break
          case 'Blend2':case 'Blend3':this.#params.set(path+'blend_amount',0);break
        }
      }
      for(const row of rows)for(const name of row.inputs){
        if(name===null)continue // Disconnected editor-only node.
        const child=nodes.get(name)
        if(!child)throw Error('Unknown AnimationTree input '+name)
        nodes.get(row.name)!.args.push(child)
      }
      const out=nodes.get(graph.output)
      if(out){
        const reachable=[out],visited=new Set<State>()
        while(reachable.length){
          const child=reachable.pop()!
          if(visited.has(child))throw Error('Cyclic or reused animation output '+child.prefix)
          visited.add(child)
          if(child.row.inputs.includes(null))throw Error('Missing input on animation node '+child.prefix)
          if(child.row.kind!=='Root')reachable.push(...child.args)
        }
        state.args.push(out)
      }
      this.#states.set(key+'output/',state)
    }else if(graph instanceof AnimationNodeAnimation)state.leaf=graph
    else{
      const binding=graph.__create(key,this.#params,old&&move?.params.get(old.prefix+'playback'))
      state.evaluate=binding.evaluate
      for(const item of binding.children){
        const child=this.#build(item[1],key+item[0]+'/',ancestors,old?.children.get(item),move)
        state.children.set(item,child)
        state.args.push(child)
      }
    }
    ancestors.delete(graph)
    return state
  }
  get_tree_root(){return this.tree_root}
  set_tree_root(v:AnimationRootNode|null){this.tree_root=v}
  get anim_player(){return this.#player}
  set anim_player(path:string){
    if(path===this.#player){this.animation_player_changed.emit();return}
    this.#player=path
    if(!path){this[mixLibraries](null);this.root_node='..'}
    this.animation_player_changed.emit()
    this.#setup()
  }
  set_animation_player(path:string){this.anim_player=path}
  get_animation_player(){return this.anim_player}
  get active(){return super.active}
  set active(v:boolean){
    if(v!==super.active){super.active=v;this.#start=v}
  }
  set gdmini_parameters(values:Record<string,unknown>){
    this.#prepare()
    for(const [path,value] of Object.entries(values)){
      if(path.endsWith('/current_index')&&this.#params.outputs.has(path)&&typeof value==='number')
        this.#params.set(path,value) // Stored Transition selection, read-only from game scripts.
      else this._setAnimationParameter(path,Array.isArray(value)?new Vector2(value[0],value[1]):value)
    }
  }
  _getAnimationParameter(path:string){
    this.#prepare()
    const value=this.#params.get(path)
    if(value!==undefined)return value
    const i=path.lastIndexOf('/')+1,time=this.#states.get(path.slice(0,i))?.time
    if(time)switch(path.slice(i)){
      case 'current_position':return time.position
      case 'current_length':return time.length
      case 'current_delta':return time.delta
    }
    throw Error('Invalid AnimationTree parameter '+path)
  }
  _setAnimationParameter(path:string,value:unknown){
    this.#prepare()
    this.#params.write(path,value)
  }
  #reset(){
    this.#start=true
    this[refreshTracks]()
  }
  #setup(){
    this.#reset()
    if(!this.is_inside_tree()||!this.#player)return
    const player=this.get_node(this.#player)
    if(!(player instanceof AnimationPlayer))throw TypeError('Expected an AnimationPlayer')
    this[mixLibraries](player)
    this.root_node=this.get_path_to(player.get_node(player.root_node),true)
  }
  [entered](){this.#setup()}
  [leaving](){this.__clearPlayback();this.#reset()}
  [internalActive](physics:boolean){
    return this.active&&this.#graph!==null&&this.callback_mode_process===(physics?0:1)
  }
  [internalStep](_physics:boolean,delta:number){this.advance(delta)}

  #bind(root:Node){
    this.#tracks.clear()
    this.#pose.clear()
    const reset=new Map(this.get_animation('RESET')?.tracks.filter(t=>isLiveTrack(t)&&isPoseTrack(t)).map(t=>[t.path,t.values[0]]))
    for(const name of this.get_animation_list()){
      for(const track of this.get_animation(name)!.tracks){
        if(!isLiveTrack(track))continue
        const key=track.path
        this.#tracks.add(key)
        if(!isPoseTrack(track)||this.#pose.has(key))continue
        const base=reset.has(key)?reset.get(key)!:zeroLike(track.values[0])
        this.#pose.set(key,new Accumulator(bindAnimationProperty(root,key),base,!!track.round))
      }
    }
    this.#root=root
  }
  #weights(src:Weights,k:number,filter?:Set<string>,pass=false):Weights{
    if(!filter&&typeof src==='number')return f(src*f(k))
    if(!filter&&k===1)return src
    const result=new Map<string,number>()
    for(const key of this.#tracks){
      const ratio=!filter||filter.has(key)?k:pass?0:1
      result.set(key,f(weightAt(src,key)*f(ratio)))
    }
    return result
  }
  #sample(state:State,frame:Frame,w:Weights):TimeInfo{
    const row=state.row,leaf=state.leaf,name=leaf?.animation??row.clip!,clip=this.get_animation(name)
    if(!clip)throw Error('Missing AnimationTree clip '+name)
    const timeline=leaf?.use_custom_timeline?leaf:null
    const length=timeline?.timeline_length??clip.length,loop=timeline?.loop_mode??clip.loop_mode,prev=state.time.position
    if(timeline&&(!(length>0)||!Number.isFinite(length)||!Number.isFinite(timeline.start_offset)||
       !Number.isInteger(loop)||loop<0||loop>2))throw RangeError('Invalid AnimationNodeAnimation timeline')
    const {delta,external,test}=frame,seek=frame.seek!==undefined,started=frame.seek===0&&!external
    const advance=started&&(leaf?.advance_on_start??row.advance),back=leaf?leaf.play_mode===1:row.backward
    let reverse=frame.reverse??state.reverse
    let step=seek&&external?prev-frame.seek!:delta
    let pos=seek?(advance?delta:frame.seek!):prev+(reverse?-step:step)
    let wrapped=loop===1&&(pos<0||pos>=length)
    const willEnd=pos+delta>=length-1e-7
    if(loop===1)pos=mod(pos,length)
    else if(loop===2){
      if(pos<0||pos>length)reverse=!reverse
      pos=length-Math.abs(mod(pos,2*length)-length)
    }else{
      pos=Math.max(0,Math.min(length,pos))
      if(!seek)step=pos-prev
    }
    // The graph reports the custom duration and position. Map only the
    // sample and event range into source animation time.
    let before=prev,after=pos,backward=(back?step>=0:step<0)!==reverse
    if(timeline){
      const factor=timeline.stretch_time_scale?clip.length/length:1
      before=(prev+timeline.start_offset)*factor
      after=(pos+timeline.start_offset)*factor
      if(loop===1){
        before=mod(before,clip.length)
        after=mod(after,clip.length)
        wrapped=step<0?after>before:after<before
      }else if(loop===2){
        const cycle=2*clip.length
        if(mod(after,cycle)>=clip.length)backward=!backward
        before=clip.length-Math.abs(mod(before,cycle)-clip.length)
        after=clip.length-Math.abs(mod(after,cycle)-clip.length)
      }else after=Math.max(0,Math.min(clip.length,after))
    }
    if(!test&&!loop){
      if(started)this[defer](()=>{if(this[alive])this.animation_started.emit(name)})
      if(before<clip.length&&after>=clip.length)this[defer](()=>{if(this[alive])this.animation_finished.emit(name)})
    }
    if(!test)state.reverse=reverse
    if(!test&&anyWeight(w)){
      const from=back?clip.length-before:before,to=back?clip.length-after:after
      if(advance){
        const offset=timeline&&!timeline.stretch_time_scale&&!loop?timeline.start_offset:0
        const start=back?clip.length-offset:offset
        this.#samples.push({clip,from:start,to:start,seek:true,backward,wrapped:false,weights:this.#weights(w,epsilon)})
      }
      this.#samples.push({clip,from,to,seek,external,backward,wrapped,weights:w})
    }
    return {position:pos,length,delta:step,loop,willEnd,reverse}
  }
  #step(state:State,frame:Frame,weights:Weights):TimeInfo{
    const time=this.#evaluate(state,frame,weights)
    if(!frame.test)state.time=time
    return time
  }
  #evaluate(state:State,frame:Frame,weights:Weights):TimeInfo{
    const key=state.prefix,{delta,test}=frame,seek=frame.seek!==undefined
    const row=state.row.kind!=='Root'&&state.source?state.source.__config():state.row
    if(row.kind==='Animation'||state.leaf)return this.#sample(state,frame,weights)
    if(state.evaluate)return state.evaluate(frame,(i,w,at)=>this.#step(state.args[i],at,this.#weights(weights,w)))
    const input=(index:number,ratio:number,filter:'ignore'|'blend'|'pass'='ignore',
                 reset=seek,sync=row.sync,dt=delta)=>{
      const childWeights=this.#weights(weights,ratio,filter==='ignore'?undefined:state.source?state.source.__activeFilter():state.filter,filter==='pass')
      const step=!reset&&!sync&&!anyWeight(childWeights)?0:dt
      const child=reset===seek&&step===delta?frame:
        {...frame,delta:step,seek:reset?frame.seek??0:undefined}
      return this.#step(state.args[index],child,childWeights)
    }
    const value=(field:string)=>this.#params.get(key+field) as number
    switch(row.kind){
      case 'Root':return state.args.length?this.#step(state.args[0],frame,weights):stopped
      case 'Transition':throw Error('Missing AnimationNodeTransition')
      case 'TimeSeek':{
        const pos=value('seek_request')
        if(pos<0)return this.#step(state.args[0],frame,weights)
        if(!test)this.#params.set(key+'seek_request',-1)
        return this.#step(state.args[0],{delta,seek:pos,external:row.explicit,test},weights)
      }
      case 'TimeScale':
        return input(0,1,'ignore',seek,true,seek?delta:delta*value('scale'))
      case 'Sub2':
        input(1,-value('sub_amount'),'pass')
        return input(0,1)
      case 'Add2':{
        const a=input(0,1)
        input(1,value('add_amount'),'pass')
        return a
      }
      case 'Blend2':{
        const k=value('blend_amount')
        const a=input(0,1-k,'blend'),b=input(1,k,'pass')
        return k>0.5?b:a
      }
      case 'Add3':case 'Blend3':{
        const add=row.kind==='Add3',k=value(add?'add_amount':'blend_amount')
        const a=input(0,Math.max(0,-k),add?'pass':'ignore')
        const b=input(1,add?1:1-Math.abs(k))
        const c=input(2,Math.max(0,k),add?'pass':'ignore')
        return add?b:k>0.5?c:k< -0.5?a:b
      }
      case 'OneShot':{
        if(test)return input(this.#params.get(key+'internal_active')?1:0,1)
        const request=value('request')
        this.#params.set(key+'request',0)
        const active=!!this.#params.get(key+'active'),internal=!!this.#params.get(key+'internal_active')
        let firing=request===1
        let fading=active&&!internal
        const dt=Math.abs(delta)
        const status=(on:boolean,playing:boolean)=>{
          this.#params.set(key+'active',on)
          this.#params.set(key+'internal_active',playing)
        }
        if(request===2||seek&&!firing&&(fading||row.abortOnReset&&active)){
          status(false,false)
          state.restart=-1;state.fadeOut=0
          return input(0,1)
        }
        if(seek&&internal)firing=true
        if(request===3&&!fading){
          state.restart=-1
          if(!active)return input(0,1)
          fading=true
          state.fadeOut=row.fadeOut!
          state.fadeIn=0
          status(true,false)
        }else if(!firing&&!active){
          if(!seek&&state.restart>=0)firing=(state.restart-=dt)<0
          if(!firing)return input(0,1)
        }
        if(firing){
          if(!internal)state.fadeIn=row.fadeIn!
          status(true,true)
          fading=false
          state.fadeOut=0
        }
        const start=row.fadeIn!,end=row.fadeOut!
        let k=1
        if(state.fadeIn>0){
          k=start>0?1-state.fadeIn/start:0
          if(start>0&&row.fadeInCurve)k=row.fadeInCurve.sample(k)
        }
        if(fading){
          k=end>0?state.fadeOut/end:0
          if(end>0&&row.fadeOutCurve)k=1-row.fadeOutCurve.sample(1-k)
        }
        const base=row.add?input(0,1):input(0,1-k,'blend',seek&&!!(row.sync||state.fadeIn>0||fading))
        const shot=input(1,used(k)?k:epsilon,'pass',firing||seek,true)
        const left=remaining(shot,row.breakLoop)
        if(state.fadeIn<=0&&!firing&&!fading){
          const adjusted=left*(dt&&shot.delta?dt/Math.abs(shot.delta):1)
          if(adjusted<=end+1e-7){
            fading=true;state.fadeOut=adjusted+dt;state.fadeIn=0
            status(true,false)
          }
        }
        if(!seek&&(left<=1e-7||fading&&state.fadeOut<=1e-7)){
          status(false,false)
          // Godot consumes a global random draw for every restart, even
          // when the configured random delay is zero.
          state.restart=row.restart===undefined?-1:row.restart+
            (row.random?row.random.randi()/4294967295:Math.random())*(row.restartRandom??0)
        }
        if(!firing){
          state.fadeIn=Math.max(0,state.fadeIn-dt)
          state.fadeOut=Math.max(0,state.fadeOut-dt)
        }
        return this.#params.get(key+'internal_active')?shot:base
      }
    }
  }
  advance(delta:number){
    this.#prepare()
    const entry=this.#entry
    if(!entry||this.#graph instanceof AnimationNodeBlendTree&&!this.#graph.output)return
    if(!Number.isFinite(delta))throw RangeError('Non-finite animation step')
    if(this.#processing)throw Error('Recursive animation tree update')
    const epoch=this.#epoch,root=this.get_node(this.root_node)
    if(this.#root!==root)this.#bind(root)
    const start=this.#start
    this.#start=false
    this.#processing=true
    try{
      this.#step(entry,{delta,seek:start?0:undefined},1)
      if(epoch!==this.#epoch)return
      for(const slot of this.#pose.values())slot.reset()
      const capture=this[fadeCapture](delta),scale=capture?1-capture.weight:1
      const totals=new Map<string,number>()
      if(!this.deterministic){
        for(const {clip,weights} of this.#samples)for(const track of clip.tracks){
          if(!isLiveTrack(track)||!isPoseTrack(track))continue
          const key=track.path
          totals.set(key,(totals.get(key)??0)+weightAt(weights,key)*scale)
        }
        if(capture)for(const key of capture.values.keys())totals.set(key,(totals.get(key)??0)+capture.weight)
      }
      const normalized=(key:string,value:number)=>this.deterministic?value:value/(totals.get(key)||1)
      for(const {clip,weights,from,to,seek,external,wrapped,backward} of this.#samples){
        for(const track of clip.tracks){
          if(!isLiveTrack(track)||!isPoseTrack(track))continue
          const w=normalized(track.path,weightAt(weights,track.path)*scale)
          if(!used(w))continue
          const slot=this.#pose.get(track.path)!
          if(track.update===1&&this.callback_mode_discrete!==2){
            crossed(track,from,to,{initial:seek,externalSeek:external,backwards:backward,wrapped},i=>{
              slot.discrete=true;slot.channel.write(track.values[i])
            })
          }else slot.add(sample(track,to,track.update===1&&backward)??slot.base,w)
          if(epoch!==this.#epoch)return
        }
        dispatchAnimationEvents(root,clip,from,to,{
          nested:this.__nested,owner:this,
          backwards:backward,wrapped,initial:seek,externalSeek:external,immediate:this.callback_mode_method===1,
          valid:()=>epoch===this.#epoch,include:path=>used(weightAt(weights,path)*scale)
        })
        if(epoch!==this.#epoch)return
      }
      if(capture)for(const [key,value] of capture.values)
        this.#pose.get(key)?.add(value,normalized(key,capture.weight))
      for(const slot of this.#pose.values()){
        if(slot.discrete&&this.callback_mode_discrete===0||!slot.continuous&&(!this.deterministic||this.callback_mode_discrete!==2))continue
        slot.write()
        if(epoch!==this.#epoch)return
      }
      this.mixer_applied.emit()
    }finally{
      this.#samples.length=0
      this.#processing=false
    }
  }
}
