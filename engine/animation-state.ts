import {typedArray} from './collection-tags.js'
import {Signal,CONNECT_REFERENCE_COUNTED} from './object.js'
import {Resource} from './resource.js'
import type {Curve} from './curve.js'
import {Vector2} from './value.js'
import {AnimationRootNode,remaining,stopped,type Binding,type Frame,type Input,type Parameters,type TimeInfo} from './animation-graph.js'

type Options={
  advance_mode:number,advance_condition:string,switch_mode:number,priority:number,
  xfade_time:number,reset:boolean,break_loop_at_end:boolean
}
export class AnimationNodeStateMachineTransition extends Resource implements Options {
  static readonly SWITCH_MODE_IMMEDIATE=0
  static readonly SWITCH_MODE_SYNC=1
  static readonly SWITCH_MODE_AT_END=2
  static readonly ADVANCE_MODE_DISABLED=0
  static readonly ADVANCE_MODE_ENABLED=1
  static readonly ADVANCE_MODE_AUTO=2
  advance_mode=1
  readonly advance_condition_changed=new Signal(this)
  #condition=''
  get advance_condition(){return this.#condition}
  set advance_condition(value:string){
    if(/[/:]/.test(value))return
    this.#condition=value
    this.advance_condition_changed.emit()
  }
  switch_mode=0
  priority=1
  xfade_time=0
  reset=true
  break_loop_at_end=false
  constructor(path='',options?:Options,public xfade_curve:Curve|null=null){
    super(path)
    if(options)Object.assign(this,options)
  }
  set_advance_mode(v:number){this.advance_mode=v}
  get_advance_mode(){return this.advance_mode}
  set_advance_condition(v:string){this.advance_condition=v}
  get_advance_condition(){return this.advance_condition}
  set_switch_mode(v:number){this.switch_mode=v}
  get_switch_mode(){return this.switch_mode}
  set_priority(v:number){this.priority=v}
  get_priority(){return this.priority}
  set_xfade_time(v:number){this.xfade_time=Math.fround(v)}
  get_xfade_time(){return this.xfade_time}
  get_xfade_curve(){return this.xfade_curve}
  set_xfade_curve(value:Curve|null){this.xfade_curve=value}
  set_reset(v:boolean){this.reset=v}
  is_reset(){return this.reset}
  set_break_loop_at_end(v:boolean){this.break_loop_at_end=v}
  is_loop_broken_at_end(){return this.break_loop_at_end}
}

type State=[name:string,node:AnimationRootNode|null,pos:[number,number]]
type Edge=[from:string,to:string,options:AnimationNodeStateMachineTransition]
type Lookup={index:number,edges:Edge[]}
class Endpoint extends AnimationRootNode {
  __create():Binding{return {children:[],evaluate:()=>stopped}}
}
export class AnimationNodeStateMachine extends AnimationRootNode {
  static readonly STATE_MACHINE_TYPE_ROOT=0
  static readonly STATE_MACHINE_TYPE_NESTED=1
  #offset:Vector2
  readonly #conditionChanged=()=>this.structureChanged()
  constructor(path='',readonly states:State[]=[['Start',null,[200,100]],['End',null,[900,100]]],
              readonly transitions:Edge[]=[],public state_machine_type=0,public allow_transition_to_self=false,
              public reset_ends=false,offset:[number,number]=[0,0]){
    super(path)
    this.#offset=new Vector2(...offset)
    for(const [, ,edge] of transitions)edge.advance_condition_changed.connect(this.#conditionChanged,CONNECT_REFERENCE_COUNTED)
    for(const state of states){
      if(!state[1])state[1]=new Endpoint()
      this.attachNode(state[1])
    }
  }
  get_graph_offset(){return this.#offset}
  set_graph_offset(value:Vector2){this.#offset=value}
  has_node(name:string){return this.states.some(s=>s[0]===name)}
  get_node(name:string){return this.states.find(s=>s[0]===name)?.[1]??null}
  get_node_name(node:AnimationRootNode){return this.states.find(s=>s[1]===node)?.[0]??''}
  get_node_list(){return typedArray(this.states.map(s=>s[0]).sort(),'StringName')}
  get_node_position(name:string){return new Vector2(...(this.states.find(s=>s[0]===name)?.[2]??[0,0]))}
  set_node_position(name:string,pos:Vector2){
    const state=this.states.find(s=>s[0]===name)
    if(state)state[2]=[pos.x,pos.y]
  }
  has_transition(from:string,to:string){return this.transitions.some(e=>e[0]===from&&e[1]===to)}
  get_transition(i:number){return this.transitions[i]?.[2]??null}
  get_transition_from(i:number){return this.transitions[i]?.[0]??''}
  get_transition_to(i:number){return this.transitions[i]?.[1]??''}
  get_transition_count(){return this.transitions.length}
  get_state_machine_type(){return this.state_machine_type}
  set_state_machine_type(v:number){this.state_machine_type=v}
  is_allow_transition_to_self(){return this.allow_transition_to_self}
  set_allow_transition_to_self(v:boolean){this.allow_transition_to_self=v}
  are_ends_reset(){return this.reset_ends}
  set_reset_ends(v:boolean){this.reset_ends=v}
  add_node(name:string,node:AnimationRootNode,position=new Vector2()){
    if(!name||/[/:]/.test(name)||this.has_node(name)||!(node instanceof AnimationRootNode)||node===this)
      throw Error('Invalid animation state '+name)
    this.attachNode(node)
    this.states.push([name,node,[position.x,position.y]])
    this.structureChanged()
  }
  replace_node(name:string,node:AnimationRootNode){
    const entry=this.states.find(s=>s[0]===name)
    if(!entry||name==='Start'||name==='End'||!(node instanceof AnimationRootNode))return
    this.attachNode(node)
    if(entry[1])this.detachNode(entry[1])
    entry[1]=node
    this.structureChanged()
  }
  remove_node(name:string){
    const index=this.states.findIndex(s=>s[0]===name)
    if(index<0||name==='Start'||name==='End')return
    for(let i=this.transitions.length-1;i>=0;i--){
      const [from,to]=this.transitions[i]
      if(from===name||to===name)this.remove_transition_by_index(i)
    }
    const node=this.states.splice(index,1)[0][1]
    if(node)this.detachNode(node)
    this.__revision++
    this.animation_node_removed.emit(this.get_instance_id(),name)
    this.changed?.emit()
    this.tree_changed.emit()
  }
  rename_node(name:string,next:string){
    const entry=this.states.find(s=>s[0]===name)
    if(!entry||name==='Start'||name==='End'||!next||/[/:]/.test(next)||this.has_node(next))return
    entry[0]=next
    for(const edge of this.transitions){
      if(edge[0]===name)edge[0]=next
      if(edge[1]===name)edge[1]=next
    }
    this.__revision++
    this.animation_node_renamed.emit(this.get_instance_id(),name,next)
    this.changed?.emit()
    this.tree_changed.emit()
  }
  remove_transition(from:string,to:string){
    this.remove_transition_by_index(this.transitions.findIndex(e=>e[0]===from&&e[1]===to))
  }
  remove_transition_by_index(index:number){
    if(!this.transitions[index])return
    const [, ,edge]=this.transitions.splice(index,1)[0]
    edge.advance_condition_changed.disconnect(this.#conditionChanged)
    this.__revision++
  }
  add_transition(from:string,to:string,edge:AnimationNodeStateMachineTransition){
    if(!this.has_node(from)||!this.has_node(to)||from===to||from==='End'||to==='Start'||this.has_transition(from,to)||
       !(edge instanceof AnimationNodeStateMachineTransition))throw Error('Invalid state transition '+from+' -> '+to)
    edge.advance_condition_changed.connect(this.#conditionChanged,CONNECT_REFERENCE_COUNTED)
    this.transitions.push([from,to,edge])
    this.__revision++
  }
  __create(key:string,params:Parameters,playback?:unknown):Binding{
    if(this.state_machine_type!==0&&this.state_machine_type!==1)throw Error('Grouped state machine is not supported')
    const pb=playback instanceof AnimationNodeStateMachinePlayback?playback:new AnimationNodeStateMachinePlayback()
    const lookup=new Map<string,Lookup>()
    this.states.forEach(([name],index)=>lookup.set(name,{index,edges:[]}))
    params.output(key+'playback',pb)
    for(const edge of this.transitions){
      lookup.get(edge[0])!.edges.push(edge)
      const name=edge[2].advance_condition
      if(name)params.set(key+'conditions/'+name,false)
    }
    return {children:this.states,evaluate:(frame,input)=>pb.__evaluate(this,lookup,params,key,frame,input)}
  }
}

// Godot uses graph editor positions and priority for travel. A direct edge
// wins immediately. An unreachable destination is handled as a teleport.
function route(sm:AnimationNodeStateMachine,from:string,to:string):string[]|null{
  if(from===to)return sm.allow_transition_to_self?null:[]
  const positions=new Map(sm.states.map(([name,,pos])=>[name,pos]))
  const distance=(a:string,b:string)=>{
    const x=positions.get(a)!,y=positions.get(b)!
    return Math.fround(Math.hypot(x[0]-y[0],x[1]-y[1]))
  }
  const costs=new Map<string,{prev:string,cost:number}>()
  const open:string[]=[from]
  while(open.length){
    let best=0,min=Infinity
    for(let i=0;i<open.length;i++){
      const n=open[i],score=(costs.get(n)?.cost??0)+distance(n,to)
      if(score<min){min=score;best=i}
    }
    const at=open.splice(best,1)[0],origin=costs.get(at)
    for(const [src,dst,edge] of sm.transitions){
      if(src!==at||edge.advance_mode===0||dst===from||dst===origin?.prev)continue
      const cost=Math.fround((origin?.cost??0)+Math.fround(distance(src,dst)*edge.priority))
      const old=costs.get(dst)
      if(old&&old.cost<=cost)continue
      costs.set(dst,{prev:at,cost})
      if(dst===to){
        const path=[dst]
        for(let n=at;n!==from;n=costs.get(n)!.prev){
          if(path.length>=sm.states.length)return null
          path.push(n)
        }
        return path.reverse()
      }
      if(!old)open.push(dst)
    }
  }
  return null
}

const f=Math.fround
class PlaybackState {
  current='Start'
  time=stopped
  fading=''
  previous=stopped
  duration=0
  curve:Curve|null=null
  elapsed=0
  path:string[]=[]
  playing=false
  start=''
  travel=''
  stop=false
  next=false
  reset=false
  teleportReset=false
  fadeReset=false
}

export class AnimationNodeStateMachinePlayback extends Resource {
  readonly state_started=new Signal<[string]>(this)
  readonly state_finished=new Signal<[string]>(this)
  #state=new PlaybackState()
  start(node:string,reset=true){
    const s=this.#state
    s.start=node;s.reset=reset;s.stop=false;s.travel='';s.path=[]
  }
  travel(node:string,reset_on_teleport=true){
    const s=this.#state
    s.travel=node;s.teleportReset=reset_on_teleport;s.stop=false
  }
  next(){this.#state.next=true}
  stop(){this.#state.stop=true}
  is_playing(){return this.#state.playing}
  get_current_node(){return this.#state.current}
  get_current_play_position(){return f(this.#state.time.position)}
  get_current_length(){return f(this.#state.time.length)}
  get_fading_from_node(){return this.#state.fading}
  get_fading_from_play_position(){return f(this.#state.previous.position)}
  get_fading_from_length(){return f(this.#state.previous.length)}
  get_fading_position(){return this.#state.elapsed}
  get_fading_length(){return this.#state.duration}
  get_travel_path(){return typedArray(this.#state.path.slice(),'StringName')}

  __evaluate(sm:AnimationNodeStateMachine,lookup:Map<string,Lookup>,params:Parameters,key:string,frame:Frame,input:Input):TimeInfo{
    // Length probes must never consume requests, move children or send signals.
    const s=frame.test?{...this.#state,path:this.#state.path.slice()}:this.#state
    const seek=frame.seek!==undefined,dt=frame.delta
    const sample=(name:string,weight:number,at:Frame)=>input(lookup.get(name)!.index,weight,at)
    const enter=(name:string)=>{
      if(!lookup.has(name))throw Error('Unknown animation state '+name)
      s.current=name
      if(!frame.test)this.state_started.emit(name)
    }
    const finish=(name:string)=>{
      if(name&&!frame.test)this.state_finished.emit(name)
      s.fading='';s.previous=stopped
    }
    let teleport=false
    const start=()=>{
      s.playing=true
      enter(s.start||'Start')
      s.start='';s.stop=false;teleport=true
    }
    if(frame.seek===0&&!frame.external){
      if(!sm.state_machine_type||!s.playing||s.current==='End'&&!s.fading){s.path=[];start()}
      s.reset=true;teleport=true
    }
    if(s.stop){
      s.start='';s.travel='';s.path=[];s.playing=false;s.stop=false;s.next=false
      return stopped
    }
    if(s.start){s.path=[];start()}
    if(s.travel){
      const target=s.travel
      s.travel=''
      if(!lookup.has(target))throw Error('Unknown animation state '+target)
      if(!s.playing)start()
      const path=route(sm,s.current,target)
      s.path=path??[]
      if(!path&&(s.current!==target||s.teleportReset)){
        enter(target);s.reset=s.teleportReset;teleport=true
      }
    }
    if(!lookup.has(s.current)){
      s.current='Start'
      s.time=stopped
      s.playing=false
      s.path=[]
      return stopped
    }
    if(s.fading&&!lookup.has(s.fading))finish(s.fading)
    const next=()=>{
      let best:Edge|undefined
      for(const edge of lookup.get(s.current)!.edges){
        const [,dst,t]=edge
        if(!t.advance_mode)continue
        if(s.path.length){
          if(dst===s.path[0])return edge
        }else if(t.advance_mode===2&&(!t.advance_condition||params.get(key+'conditions/'+t.advance_condition))&&
                 (!best||t.priority<=best[2].priority))best=edge
      }
      return best
    }
    const reset:Frame={delta:dt,seek:0,test:frame.test}
    const follow=()=>{
      s.fadeReset=false
      let visited:Set<string>|undefined
      for(;;){
        const edge=next()
        if(!edge)return false
        const [,dst,t]=edge
        if(!s.next&&(s.fading||s.current!=='Start'&&t.switch_mode===2&&
            remaining(s.time,t.break_loop_at_end)>t.xfade_time+1e-7))return dst==='End'
        s.next=false
        visited??=new Set([s.current])
        if(visited.has(dst))return false
        visited.add(dst)
        if(t.xfade_time)s.fading=s.current
        else{
          if(s.reset)sample(s.current,0,reset)
          finish(s.current)
        }
        s.duration=f(t.xfade_time);s.elapsed=0
        s.curve=t.xfade_curve
        s.path.shift()
        enter(dst)
        if(dst==='End')return true
        s.fadeReset=s.reset
        s.reset=t.reset
        s.previous=s.time
        if(t.switch_mode===1)sample(dst,0,{...reset,seek:s.time.position})
        s.time=sample(dst,0,{delta:dt,seek:t.reset?0:undefined,test:true})
        if(s.duration)return false
      }
    }
    if(teleport){
      s.fading='';s.previous=stopped;s.elapsed=0
      s.time=sample(s.current,0,{...reset,test:true})
      follow()
    }

    // Travel changes current_node after this frame's pose. A start or a
    // teleport resolves its first chain of immediate edges before sampling.
    if(s.fading&&!seek)s.elapsed=f(s.elapsed+Math.abs(dt))
    let k=s.fading?Math.min(1,f(s.elapsed/s.duration)):1
    if(s.curve)k=s.curve.sample(k)
    if(k<1e-5)k=1e-5
    const fromStart=!sm.reset_ends&&s.fading==='Start',toEnd=!sm.reset_ends&&s.current==='End'
    s.time=sample(s.current,fromStart?1:toEnd?0:k,s.reset?reset:frame)
    s.reset=false
    if(s.fading){
      const previous=fromStart?0:toEnd?1:1-k<1e-5?1e-5:1-k
      s.previous=sample(s.fading,previous,s.fadeReset?reset:frame)
      s.fadeReset=false
      if(s.elapsed>=s.duration-1e-7)finish(s.fading)
    }
    const end=follow()||s.current==='End'
    s.next=false;s.stop=false;s.teleportReset=false;s.start=''
    if(end||sm.state_machine_type&&!lookup.get(s.current)!.edges.length){
      return s.fading&&remaining(s.previous)>=remaining(s.time)?s.previous:s.time
    }
    return {...s.time,infinite:true}
  }
}
