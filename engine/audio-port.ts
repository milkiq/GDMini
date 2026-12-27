// A voice is one playback, never the shared sample or the player node.
// Gain is linear. A spatial voice applies gain*(1-pan,1+pan) to L/R.
export type AudioOptions={offset:number;gain:number;pan:number;pitch:number;loop:boolean;loopOffset?:number;spatial?:boolean}
export interface AudioVoice {
  position():number
  // Release a voice while preserving the position used to restart it.
  // Synchronized layers can share a single mixer-time snapshot.
  pause?():number
  mix(gain:number,pan:number,pitch:number):void
  stop():void
}
export interface AudioBackend {
  // Monotonic seconds on the mixer clock. Pauses when the host is hidden
  // or its context is locked. Clockless hosts can supply deterministic dt.
  audioTime?():number
  load(asset:string):Promise<void>
  play(asset:string,options:AudioOptions,ended:()=>void):AudioVoice
  suspend():void
  resume():void
  dispose():void
}
