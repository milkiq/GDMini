// A voice is one playback, never the shared sample or the player node.
// Gain is linear. A spatial voice applies gain*(1-pan,1+pan) to L/R.
export type AudioOptions={offset:number;gain:number;pan:number;pitch:number;loop:boolean;loopOffset?:number;spatial?:boolean;
  synchronized?:boolean;server?:AudioBusMixer;route?:()=>readonly AudioStage[]|undefined;
  shelf?:{cutoff:number;db:number}}
export type AudioFilterStage={kind:'lowpass'|'highpass'|'bandpass'|'notch'|'lowshelf'|'highshelf';
  cutoff:number;q:number;gain:number;stages:number}
export type AudioTap={kind:'capture'|'spectrum';feed(left:Float32Array,right:Float32Array):void;
  window?:number;read?:()=>void}
export type AudioReverbStage={kind:'reverb';wet:number;dry:number;
  impulse(rate:number,channel:number,output:Float32Array):void}
export type AudioStage={kind:'pan';pan:number}|AudioFilterStage|AudioTap|AudioReverbStage|
  {kind:'level';gain:number}|{kind:'send';target:readonly AudioStage[]}
export interface AudioBusMixer {
  readonly playback_speed_scale:number
  get_bus_index(name:string):number
  busGain(name:string):number
  busEffects?(name:string):readonly AudioStage[]|undefined
  subscribeMix(listener:()=>void):()=>void
}
export interface AudioVoice {
  position():number
  loops?():number
  // Release a voice while preserving the position used to restart it.
  // Synchronized layers can share a single mixer-time snapshot.
  pause?():number
  mix(gain:number,pan:number,pitch:number):void
  stop():void
}
// Times are seconds on the voice's own pitch-adjusted clock, including
// silence. The host copies both channels before enqueue() returns.
export interface AudioPCMVoice extends AudioVoice {
  enqueue(at:number,rate:number,left:Float32Array,right:Float32Array):void
  setPaused(paused:boolean):void
}
export type AudioChannels={rate:number;left:Float32Array;right:Float32Array}
// Detached playbacks read channels and rates, never a device output.
// An AudioServer can supply the rate scale for its own game instance.
export interface AudioMixSource {
  readonly sampleRate?:number
  readonly inputSampleRate?:number
  readonly playback_speed_scale?:number
  channels?(asset:string):AudioChannels|undefined
}
export interface AudioBackend extends AudioMixSource {
  // Keep shared bus processors connected for silent capture and reverb tails.
  busRoutes?(routes:readonly (readonly AudioStage[])[]):void
  // Monotonic seconds on the mixer clock. Pauses when the host is hidden
  // or its context is locked. Clockless hosts can supply deterministic dt.
  audioTime?():number
  outputLatency?():number
  stream?(options:AudioOptions):AudioPCMVoice
  load(asset:string):Promise<void>
  play(asset:string,options:AudioOptions,ended:()=>void):AudioVoice
  suspend():void
  resume():void
  dispose():void
}
