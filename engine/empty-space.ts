import type {MotionQuery2D} from './ports.js'
import type {Vector2} from './value.js'
// Only for a world certified to contain no collision shapes.
export class EmptySpace2D implements MotionQuery2D {
  testMotion(_origin:Vector2,motion:Vector2){return {travel:motion,collided:false}}
}
