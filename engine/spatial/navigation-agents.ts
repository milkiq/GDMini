import {watchDispose} from '../object.js'
import type {World} from './contracts.js'
import {RID} from './math.js'
import type {NavigationServer3D} from './navigation.js'
import {NavigationAgent3D,registerAgent} from './navigation-agent.js'
import {avoid,GroundAgent3D,registerAvoidance} from './navigation-agent-avoidance.js'

declare const GDMINI_SPATIAL_NAV_AVOIDANCE:boolean
const empty=/* @__PURE__ */new RID()
let registered=false,registeredMotion=false

// Only agent-owning games install the RID queries. Each server has its own
// assignments, even when two games are instantiated from the same bundle.
export class NavigationAgents {
  private readonly entries=new Map<RID,NavigationAgent3D>()
  constructor(private readonly world:World,server:NavigationServer3D){
    if(!registered){
      registered=true
      registerAgent()
    }
    const agent=(rid:RID)=>{
      const entry=this.entries.get(rid)
      if(!entry)throw RangeError('Invalid NavigationServer3D agent RID')
      return entry
    }
    Object.assign(server,{
      agent_get_map:(id:RID)=>agent(id).$mapped,
      agent_is_map_changed:(id:RID)=>agent(id).$mapChanged()
    })
    if(typeof GDMINI_SPATIAL_NAV_AVOIDANCE==='undefined'||GDMINI_SPATIAL_NAV_AVOIDANCE){
      if(!registeredMotion){registerAvoidance();registeredMotion=true}
      const motion=(id:RID)=>agent(id) as GroundAgent3D
      Object.assign(server,{
        agent_get_position:(id:RID)=>motion(id).$serverPosition(),
        agent_get_velocity:(id:RID)=>motion(id).$serverVelocity()
      })
    }
  }
  create(id:RID){
    const ctor=typeof GDMINI_SPATIAL_NAV_AVOIDANCE==='undefined'||GDMINI_SPATIAL_NAV_AVOIDANCE?
      GroundAgent3D:NavigationAgent3D
    const node=new ctor(this.world,id)
    this.entries.set(id,node)
    watchDispose(node,()=>this.entries.delete(id))
    return node
  }
  members(map:RID){
    const ids:RID[]=[]
    for(const agent of this.entries.values())if(agent.$mapped===map)ids.push(agent.$rid)
    return ids
  }
  sync(){
    for(const agent of this.entries.values())agent.$mapped=agent.$pendingMap
  }
  step(server:NavigationServer3D){
    if(typeof GDMINI_SPATIAL_NAV_AVOIDANCE==='undefined'||GDMINI_SPATIAL_NAV_AVOIDANCE)
      avoid(this.entries.values(),a=>a.$mapped.is_valid()&&server.map_is_active(a.$mapped))
  }
  removeMap(map:RID){
    for(const agent of this.entries.values()){
      if(agent.$mapped===map)agent.$mapped=empty
      if(agent.$pendingMap===map)agent.$pendingMap=empty
    }
  }
}
