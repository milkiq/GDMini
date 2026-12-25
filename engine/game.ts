import {Simulation} from './simulation.js'
import {Renderer2D} from './renderer.js'
import {Viewport2D} from './viewport.js'
import {flushLayoutSort,type Node,SceneTree} from './tree.js'
import type {Services} from './ports.js'
declare const GDMINI_SHADERS:boolean

export class Game extends Simulation {
  readonly renderer:Renderer2D
  readonly viewport:Viewport2D
  constructor(root:Node,hz=60,services:Services={},tree=new SceneTree(hz,services)){
    const viewport=tree.viewport??services.viewport??new Viewport2D()
    tree.viewport=viewport
    super(root,hz,services,tree)
    this.viewport=viewport
    this.renderer=new Renderer2D(viewport)
  }
  frame(seconds:number){
    super.frame(seconds)
    if(typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)this.renderer.advance(seconds)
    this.tree[flushLayoutSort]()
    if(seconds===0)this.viewport.flushTransforms()
    return this.renderer.collect(this.tree.root)
  }
}
