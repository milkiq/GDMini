import {Node,childrenOf,subCanvasMarker} from './tree.js'
import {Vector2} from './value.js'
import {local} from './affine.js'
import {CanvasItem,layerInfo,parentVisibility,syncSubtreeVisibility} from './canvas.js'
declare const GDMINI_VISIBILITY:boolean
declare const GDMINI_GUI_FOCUS:boolean

// A CanvasLayer starts a separate canvas. Its offset is expressed in viewport
// units, not in the parent Node2D's coordinates or the camera's world.
export class CanvasLayer extends Node {
  get [subCanvasMarker]():true{return true}
  layer=1
  #shown=true
  get visible(){return this.#shown}
  set visible(v:boolean){
    if(v===this.#shown)return
    this.#shown=v
    if(this.is_inside_tree()){
      for(const child of childrenOf(this))if(child instanceof CanvasItem)child[syncSubtreeVisibility](v)
      if(typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY||
         typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
        for(const child of childrenOf(this))if(child instanceof CanvasItem)child[parentVisibility](v)
      }
    }
  }
  offset=new Vector2()
  rotation=0
  scale=new Vector2(1,1);
  [layerInfo](){return {layer:this.layer,visible:this.visible,matrix:local(this.offset,this.rotation,this.scale)}}
}
