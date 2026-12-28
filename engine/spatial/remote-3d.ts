import {Basis,Transform3D,length,normalized,times} from '../space-math.js'
import {Node3D} from './nodes.js'
import {remoteTransform} from '../remote-transform.js'

function write3D(source:Node3D,target:Node3D,world:boolean,mask:number){
  const key=world?'global_transform':'transform'
  const from=source[key]
  if(mask===7){target[key]=from;return}
  const to=target[key]
  const a=mask&2?from.basis:to.basis
  const b=mask&4?from.basis:to.basis
  // Reflections stay on the orientation columns, not in the unsigned lengths.
  const basis=!!(mask&2)===!!(mask&4)?a:new Basis(
    times(normalized(a.x),length(b.x)),times(normalized(a.y),length(b.y)),times(normalized(a.z),length(b.z)))
  // Stock writes even for mask 0. A chained 3D link observes this assignment.
  target[key]=new Transform3D(basis,mask&1?from.origin:to.origin)
}

export class RemoteTransform3D extends /* @__PURE__ */remoteTransform(Node3D,{
  localEvent:44,
  accepts:node=>node instanceof Node3D,
  parent:node=>(node as Node3D).get_parent_node_3d(),
  write:write3D,
}){}
