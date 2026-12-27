import {Node,childrenOf,nodeViewport,subCanvasMarker} from './tree.js'
import {Signal} from './object.js'
import {Vector2} from './value.js'
import {compose,identity,local,Transform2D} from './affine.js'
import {CanvasItem,layerInfo,parentVisibility,syncSubtreeVisibility} from './canvas.js'
declare const GDMINI_VISIBILITY:boolean
declare const GDMINI_GUI_FOCUS:boolean
declare const GDMINI_LAYER_TRANSFORM:boolean

class LayerPosition extends Node {
  offset=new Vector2()
  rotation=0
  scale=new Vector2(1,1)
  protected canvasPose(_drawSize?:Vector2){return local(this.offset,this.rotation,this.scale)}
}
class LayerTransform extends LayerPosition {
  follow_viewport_enabled=false
  follow_viewport_scale=1
  #skew=0
  get transform(){return new Transform2D(this.rotation,this.scale,this.#skew,this.offset)}
  set transform(v:Transform2D){
    this.offset=v.origin;this.rotation=v.get_rotation();this.scale=v.get_scale();this.#skew=v.get_skew()
  }
  get_transform(){return this.transform}
  set_transform(value:Transform2D){this.transform=value}
  set_follow_viewport(value:boolean){this.follow_viewport_enabled=value}
  is_following_viewport(){return this.follow_viewport_enabled}
  set_follow_viewport_scale(value:number){this.follow_viewport_scale=value}
  get_follow_viewport_scale(){return this.follow_viewport_scale}
  protected override canvasPose(drawSize?:Vector2){
    const matrix=this.#skew?this.transform.affine:super.canvasPose()
    if(!this.follow_viewport_enabled)return matrix
    const view=nodeViewport(this)?.canvasTransform??identity,k=this.follow_viewport_scale
    // RendererViewport scales about the viewport centre after applying the
    // camera. CanvasLayer.get_final_transform() reports a local-origin scale.
    if(drawSize&&k!==1)return compose([k,0,0,k,drawSize.x*(1-k)*.5,drawSize.y*(1-k)*.5],compose(view,matrix))
    return compose(view,compose([k,0,0,k,0,0],matrix))
  }
  get_final_transform(){return Transform2D.fromAffine(this.canvasPose())}
}
const LayerBase=(typeof GDMINI_LAYER_TRANSFORM==='undefined'||GDMINI_LAYER_TRANSFORM?
  LayerTransform:LayerPosition) as typeof LayerTransform

// A CanvasLayer starts a separate canvas. Its offset is expressed in viewport
// units, not in the parent Node2D's coordinates or the camera's world.
export class CanvasLayer extends LayerBase {
  readonly visibility_changed=new Signal(this)
  get [subCanvasMarker]():true{return true}
  layer=1
  #shown=true
  get visible(){return this.#shown}
  set visible(v:boolean){
    if(v===this.#shown)return
    this.#shown=v
    this.visibility_changed.emit()
    if(this.is_inside_tree()){
      for(const child of childrenOf(this))if(child instanceof CanvasItem)child[syncSubtreeVisibility](v)
      if(typeof GDMINI_VISIBILITY==='undefined'||GDMINI_VISIBILITY||
         typeof GDMINI_GUI_FOCUS==='undefined'||GDMINI_GUI_FOCUS){
        for(const child of childrenOf(this))if(child instanceof CanvasItem)child[parentVisibility](v)
      }
    }
  }
  get_layer(){return this.layer}
  set_layer(layer:number){this.layer=layer}
  get_offset(){return this.offset}
  set_offset(value:Vector2){this.offset=value}
  get_rotation(){return this.rotation}
  set_rotation(value:number){this.rotation=value}
  get_scale(){return this.scale}
  set_scale(value:Vector2){this.scale=value}
  set_visible(value:boolean){this.visible=value}
  is_visible(){return this.visible}
  show(){this.visible=true}
  hide(){this.visible=false}
  [layerInfo](drawSize?:Vector2){return {layer:this.layer,visible:this.visible,matrix:this.canvasPose(drawSize)}}
}
