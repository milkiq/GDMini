import {CanvasNode,canvasPoseParent} from './canvas.js'
import {remoteTransform} from '../remote-transform.js'
import {write2D} from '../remote-affine.js'

// CanvasNode represents both Control and Node2D in mixed 3D projects.
export class SpatialRemoteTransform2D extends /* @__PURE__ */remoteTransform(CanvasNode,{
  localEvent:35,
  accepts:node=>node instanceof CanvasNode&&!node.$control&&node.$kind!=='CanvasLayer',
  parent:canvasPoseParent,
  write:write2D,
}){}
