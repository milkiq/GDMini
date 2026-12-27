import {Resource} from './resource.js'

function coefficient(value:number){
  if(!Number.isFinite(value)||value<0||value>1)throw RangeError('Physics material coefficient must be in [0,1]')
  return Math.fround(value)
}

export class PhysicsMaterial extends Resource {
  #friction=1
  #bounce=0
  rough=false
  absorbent=false
  constructor(friction=1,bounce=0,rough=false,absorbent=false,path=''){
    super(path)
    this.friction=friction;this.bounce=bounce;this.rough=rough;this.absorbent=absorbent
  }
  get friction(){return this.#friction}
  set friction(value:number){this.#friction=coefficient(value)}
  get bounce(){return this.#bounce}
  set bounce(value:number){this.#bounce=coefficient(value)}
  set_friction(value:number){this.friction=value}
  get_friction(){return this.friction}
  set_bounce(value:number){this.bounce=value}
  get_bounce(){return this.bounce}
  set_rough(value:boolean){this.rough=value}
  is_rough(){return this.rough}
  set_absorbent(value:boolean){this.absorbent=value}
  is_absorbent(){return this.absorbent}
  override duplicate(_deep=false):PhysicsMaterial{
    return new PhysicsMaterial(this.friction,this.bounce,this.rough,this.absorbent)
  }
}
