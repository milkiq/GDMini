import {Vector2} from './value.js'
import type {Affine} from './ports.js'

// Camera2D and Parallax2D meet through their viewport service. A camera
// project can drop this whole module when no parallax node is linked.
type View={readonly size:Vector2;readonly snap:boolean}
type Listener=(screen:Vector2,transform?:Affine,centered?:boolean)=>void
const groups=/* @__PURE__ */new WeakMap<View,Set<Listener>>()

export function trackParallax(view:View,fn:Listener,active:boolean){
  let group=groups.get(view)
  if(active){
    if(!group)groups.set(view,group=new Set())
    group.add(fn)
  }else{
    group?.delete(fn)
    if(!group?.size)groups.delete(view)
  }
}

export function scrollParallax(view:View,center:Vector2,transform?:Affine,centered=true){
  const group=groups.get(view)
  if(!group?.size)return
  const size=view.size,offset=center.minus(size.times(.5))
  const screen=view.snap?new Vector2(
    Math.floor(offset.x+(size.x%2?0:.5)),
    Math.floor(offset.y+(size.y%2?0:.5))):offset
  for(const notify of [...group])if(group.has(notify))notify(screen,transform,centered)
}
