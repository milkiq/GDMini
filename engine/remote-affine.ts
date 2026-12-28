import {Transform2D} from './affine.js'

interface Pose2D {
  transform:Transform2D
  global_transform:Transform2D
}
export function write2D(source:Pose2D,target:Pose2D,world:boolean,mask:number){
  if(!mask)return
  const key=world?'global_transform':'transform'
  const from=source[key]
  if(mask===7){target[key]=from;return}
  const to=target[key]
  const rotation=mask&2?from:to
  const size=mask&4?from:to
  const origin=mask&1?from.origin:to.origin
  if(!!(mask&2)===!!(mask&4)){target[key]=rotation.withOrigin(origin);return}
  // Transform2D.set_scale() normalizes the existing columns before applying
  // the signed scale from the other frame, including a negative second axis.
  const s=size.get_scale()
  target[key]=new Transform2D(rotation.x.normalized().times(s.x),rotation.y.normalized().times(s.y),origin)
}
