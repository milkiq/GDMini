import {Joint2D,jointState} from './joint.js'
import {alive} from './object.js'
import {ridOwner} from './variants.js'

type Handle=object|null
function resolve(id:Handle,kind?:number){
  const node=ridOwner(id)
  if(!(node instanceof Joint2D)||!node[alive])throw TypeError('Expected a live Joint2D RID')
  const state=node[jointState]
  if(kind!==undefined&&state.type!==kind)throw TypeError('Joint2D is unbound or has a different type')
  return state
}
function index(i:number,count:number){
  if(!Number.isInteger(i)||i<0||i>=count)throw RangeError('Invalid Joint2D parameter')
  return i
}

// The server-facing values belong to the configured constraint. Direct
// writes do not replace the node properties used on its next attachment.
export class JointServer {
  static joint_get_type(id:Handle){return resolve(id).type}
  static joint_get_param(id:Handle,i:number){return resolve(id).common[index(i,3)]}
  static joint_set_param(id:Handle,i:number,v:number){resolve(id).common[index(i,3)]=Math.fround(v)}
  static joint_is_disabled_collisions_between_bodies(id:Handle){return resolve(id).excluded}
  static joint_disable_collisions_between_bodies(id:Handle,v:boolean){resolve(id).setExclusion(v)}
  static pin_joint_get_param(id:Handle,i:number){return resolve(id,0).params[index(i,4)]}
  static pin_joint_set_param(id:Handle,i:number,v:number){resolve(id,0).params[index(i,4)]=Math.fround(v)}
  static pin_joint_get_flag(id:Handle,i:number){return resolve(id,0).flags[index(i,2)]}
  static pin_joint_set_flag(id:Handle,i:number,v:boolean){resolve(id,0).flags[index(i,2)]=v}
  static damped_spring_joint_get_param(id:Handle,i:number){return resolve(id,2).params[index(i,3)]}
  static damped_spring_joint_set_param(id:Handle,i:number,v:number){resolve(id,2).params[index(i,3)]=Math.fround(v)}
}
