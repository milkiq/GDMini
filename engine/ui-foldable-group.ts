import {Signal} from './object.js'
import {Resource} from './resource.js'
import {typedArray} from './collection-tags.js'
import type {FoldableContainer} from './ui-foldable.js'

export class FoldableGroup extends Resource {
  readonly expanded=new Signal<[FoldableContainer]>(this)
  readonly #members=new Set<FoldableContainer>()
  #allow=false
  constructor(path='',allow=false){super(path);this.#allow=allow}
  get allow_folding_all(){return this.#allow}
  set allow_folding_all(value:boolean){
    this.#allow=value
    if(!value&&!this.get_expanded_container()){
      const first=this.#members.values().next().value
      if(first)first.folded=false
    }
  }
  get_expanded_container():FoldableContainer|null{
    for(const member of this.#members)if(!member.folded)return member
    return null
  }
  get_containers(){return typedArray(Array.from(this.#members),'FoldableContainer')}
  set_allow_folding_all(enabled:boolean){this.allow_folding_all=enabled}
  is_allow_folding_all(){return this.allow_folding_all}
  override duplicate(){return new FoldableGroup('',this.#allow)}
  $join(member:FoldableContainer){this.#members.add(member)}
  $leave(member:FoldableContainer){this.#members.delete(member)}
}
