import {Node2D} from './canvas.js'
import type {Curve2D} from './curve.js'

export class Path2D extends Node2D {
  curve:Curve2D|null=null
  get_curve(){return this.curve}
  set_curve(curve:Curve2D|null){this.curve=curve}
}
