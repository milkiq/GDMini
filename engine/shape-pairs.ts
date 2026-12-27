import {Signal,type GDObject} from './object.js'
import type {Node2D} from './canvas.js'

type Indices={rid:object;remote:number;local:number}
type ShapeSignal<T> = Signal<[object,T,number,number]>

function same(a:Indices,b:Indices){
  return a.rid===b.rid&&a.remote===b.remote&&a.local===b.local
}

// Broad phase proxies can outnumber server shapes, e.g. the edges of a
// segment chain. Emit each server shape pair once, then retain it until
// the next flush even if its geometry moves between simulation steps.
export class ShapePairs<T extends Node2D> {
  readonly entered:ShapeSignal<T>
  readonly exited:ShapeSignal<T>
  #current=new Map<T,Indices[]>()
  #pending=new Map<T,Indices[]>()
  constructor(owner:GDObject){
    this.entered=new Signal(owner)
    this.exited=new Signal(owner)
  }
  begin(){this.#pending.clear()}
  add(node:T,rid:object,remote:number,local:number){
    let contacts=this.#pending.get(node)
    if(!contacts)this.#pending.set(node,contacts=[])
    const pair={rid,remote,local}
    if(!contacts.some(p=>same(p,pair)))contacts.push(pair)
  }
  nodes(){return new Set(this.#pending.keys())}
  replaced(node:T){
    const before=this.#current.get(node),after=this.#pending.get(node)
    return !!before?.length&&!!after?.length&&!before.some(p=>after.some(q=>same(p,q)))
  }
  sync(node:T){
    const before=this.#current.get(node)??[],after=this.#pending.get(node)??[]
    this.#current.set(node,after)
    this.#pending.delete(node)
    for(const pair of before)if(!after.some(p=>same(p,pair)))
      this.exited.emit(pair.rid,node,pair.remote,pair.local)
    for(const pair of after)if(!before.some(p=>same(p,pair)))
      this.entered.emit(pair.rid,node,pair.remote,pair.local)
  }
  leave(node:T,exit:()=>void,mode:'flush'|'tree'|'clear'){
    const before=this.#current.get(node)??[]
    this.#current.delete(node)
    // During normal delivery the last removed shape also releases the
    // body. Tree exits and explicit monitoring resets have separate order.
    const at=mode==='clear'?before.length:mode==='tree'?0:Math.max(0,before.length-1)
    for(let i=0;i<=before.length;i++){
      if(i===at)exit()
      const pair=before[i]
      if(pair)this.exited.emit(pair.rid,node,pair.remote,pair.local)
    }
  }
}
