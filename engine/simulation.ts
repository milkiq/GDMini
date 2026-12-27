import {Node,SceneTree,interpolation} from './tree.js'
import {FrameClock} from './frame-clock.js'
import type {DrawCommand,Services} from './ports.js'
export class Simulation {
  readonly tree:SceneTree
  readonly clock:FrameClock
  constructor(root:Node,hz=60,services:Services={},tree=new SceneTree(hz,services)){
    if(tree.dt!==1/hz)throw Error('SceneTree and frame clock rates disagree')
    // SceneTree disables jitter correction when the project enables physics
    // interpolation. Correcting twice changes both the step count and alpha.
    // Engine writes after SceneTree initialization override that initial value.
    this.clock=new FrameClock(hz,interpolation&&tree.physics_interpolation?0:services.jitter,services.maxSteps,services.timing)
    this.tree=tree
    this.tree.mount(root)
  }
  frame(seconds:number):DrawCommand[]{
    const {steps,delta}=this.clock.advance(seconds)
    if(interpolation)this.tree.interpolationFraction=this.clock.interpolationFraction
    // One scale per iteration. A script may request a hit stop mid-frame,
    // while timers that ignore time scale still count elapsed wall time.
    const scale=this.tree.services.timing?.time_scale??1
    for(let i=0;i<steps;i++)this.tree.physicsStep(this.clock.unscaledDelta,scale)
    if(seconds>0)this.tree.process(delta,this.clock.unscaledDelta,scale)
    return []
  }
}
