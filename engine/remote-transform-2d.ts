import {CanvasItem,Node2D} from './canvas.js'
import {remoteTransform} from './remote-transform.js'
import {write2D} from './remote-affine.js'

export class RemoteTransform2D extends /* @__PURE__ */remoteTransform(Node2D,{
  localEvent:35,
  accepts:node=>node instanceof Node2D,
  parent:node=>{
    const p=node.get_parent()
    return p instanceof CanvasItem?p:null
  },
  write:write2D,
}){}
