import type {SceneTree} from './tree.js'
import type {Texture} from './ports.js'

// Atlas animation uses a common clock per scene tree. Painting a new cell
// or re-enabling a layer must not restart each tile's animation.
const clocks=/* @__PURE__ */ new WeakMap<SceneTree,{elapsed:number}>()
export function tileClock(tree:SceneTree){
  let clock=clocks.get(tree)
  if(!clock){
    const value={elapsed:0}
    tree.process_frame.connect(()=>{value.elapsed+=tree.processDelta})
    clocks.set(tree,value)
    clock=value
  }
  return clock
}

export type AnimationSpec={
  columns:number
  separation:readonly [number,number]
  speed:number
  durations:readonly number[]
}
export class TileAnimation {
  readonly total:number
  readonly ends:number[]=[]
  readonly frames:Texture[]=[]
  #last=-1
  #frame=0
  constructor(readonly data:AnimationSpec){
    let t=0
    for(const d of data.durations)this.ends.push(t+=d)
    this.total=t
  }
  textureAt(seconds:number){
    if(seconds!==this.#last){
      this.#last=seconds
      const phase=(seconds*this.data.speed)%this.total
      this.#frame=this.ends.findIndex(end=>phase<end)
    }
    return this.frames[this.#frame]
  }
}
