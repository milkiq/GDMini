import {Resource} from './resource.js'
import {issueRID,objectRID} from './variants.js'
import type {SceneTree} from './tree.js'

const worlds=/* @__PURE__ */ new WeakMap<SceneTree,World2D>()

// Navigation-only games can fetch World2D.navigation_map without loading
// the motion provider. The provider creates its own state on the first query.
export class World2D extends Resource {
  readonly space=objectRID(this)
  readonly canvas=issueRID()
  readonly navigation_map:object
  constructor(private readonly tree?:SceneTree){
    super()
    this.navigation_map=tree?objectRID(tree):issueRID()
  }
  get direct_space_state(){
    const result=this.tree?.services.motion?.directSpace2D?.(this.tree)
    if(!result)throw Error('World2D has no physics query service')
    return result
  }
  get_space(){return this.space}
  get_canvas(){return this.canvas}
  get_navigation_map(){return this.navigation_map}
  get_direct_space_state(){return this.direct_space_state}
}

export function sceneWorld2D(tree:SceneTree){
  let world=worlds.get(tree)
  if(!world){world=new World2D(tree);worlds.set(tree,world)}
  return world
}
