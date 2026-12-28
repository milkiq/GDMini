import {Resource} from './resource.js'
import {RefCounted} from './object.js'
import type {AudioStage} from './audio-port.js'

export function finite(value:number){
  value=Math.fround(value)
  if(!Number.isFinite(value))throw RangeError('Invalid audio effect value')
  return value
}

export class AudioEffectInstance extends RefCounted {
  constructor(readonly _stage?:AudioStage,private readonly nativeName='AudioEffectInstance'){super()}
  get_class(){return this.nativeName}
}

export class AudioEffect extends Resource {
  readonly _listeners=new Set<()=>void>()
  _stage?:AudioStage
  declare _instantiate?:(rate:number)=>AudioEffectInstance
  _notify(stage?:AudioStage){
    this._stage=stage
    for(const listener of [...this._listeners])listener()
  }
}
