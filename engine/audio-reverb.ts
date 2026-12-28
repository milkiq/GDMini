import {AudioEffect,finite} from './audio-effect-core.js'
import type {AudioReverbStage} from './audio-port.js'

type Room={
  predelay_msec:number;predelay_feedback:number;room_size:number;damping:number;
  spread:number;hipass:number;dry:number;wet:number
}
const clamp=(x:number)=>Math.max(0,Math.min(x,1))

// Render the wet impulse of Godot's stereo Freeverb network. All its
// sections are linear, so the device can convolve the complete bus once.
function impulse(room:Room,rate:number,channel:number,output:Float32Array){
  const size=output.length,input=new Float32Array(size)
  const delay=Math.max(10,Math.min(Math.floor(rate*.5),Math.round(room.predelay_msec*rate/1000)))
  input[0]=1
  for(let i=delay;i<size;i+=delay)input[i]=input[i-delay]*room.predelay_feedback
  if(room.hipass>0){
    const pole=Math.exp(-2*Math.PI*clamp(room.hipass)*6000/rate)
    let prior=0,filtered=0
    for(let i=0;i<size;i++){
      const sample=input[i]
      filtered=(sample-prior)*(.5+.5*pole)+filtered*pole
      prior=sample;input[i]=filtered
    }
  }
  const width=channel?Math.round(.000521*rate):0
  const distance=(base:number)=>Math.max(5,Math.round(base*rate/44100)+width-Math.round(width*(1-clamp(room.spread))))
  const feedback=.7+.28*clamp(room.room_size)
  const damp=Math.exp(-2*Math.PI*(room.damping*.5+.5)**2*10000/rate)
  output.fill(0)
  for(const base of [1116,1188,1277,1356,1422,1491,1557,1617]){
    const len=distance(base),line=new Float32Array(len)
    let last=0,pos=0
    for(let i=0;i<size;i++){
      last=line[pos]*feedback*(1-damp)+last*damp
      line[pos]=input[i]+last
      output[i]+=last
      if(++pos===len)pos=0
    }
  }
  for(const base of [225,341,441,556]){
    const len=distance(base),line=new Float32Array(len)
    let pos=0
    for(let i=0;i<size;i++){
      const delayed=line[pos]
      line[pos]=output[i]+.7*delayed
      output[i]=delayed-.7*line[pos]
      if(++pos===len)pos=0
    }
  }
  for(let i=0;i<size;i++)output[i]*=.6
}

export class AudioEffectReverb extends AudioEffect {
  private readonly room:Room
  constructor(settings:Partial<Room>={},path=''){
    super(path)
    this.room={predelay_msec:150,predelay_feedback:.4,room_size:.8,damping:.5,spread:1,hipass:0,dry:1,wet:.5}
    for(const key of Object.keys(this.room) as (keyof Room)[])this.room[key]=finite(settings[key]??this.room[key])
    this.room.predelay_feedback=Math.max(0,Math.min(Math.fround(.98),this.room.predelay_feedback))
    this.refresh()
  }
  private refresh(){
    const room=this.room
    this._notify({kind:'reverb',dry:room.dry,wet:room.wet,impulse:(rate,ch,out)=>impulse(room,rate,ch,out)})
  }
  private setRoom(key:keyof Room,value:number){
    value=finite(value)
    if(value===this.room[key])return
    this.room[key]=value
    if(key==='dry'||key==='wet'){
      const stage=this._stage as AudioReverbStage
      stage[key]=value
      this._notify(stage)
    }else this.refresh()
  }
  get predelay_msec(){return this.room.predelay_msec}
  set predelay_msec(value:number){this.setRoom('predelay_msec',value)}
  get predelay_feedback(){return this.room.predelay_feedback}
  set predelay_feedback(value:number){this.setRoom('predelay_feedback',Math.max(0,Math.min(.98,value)))}
  get room_size(){return this.room.room_size}
  set room_size(value:number){this.setRoom('room_size',value)}
  get damping(){return this.room.damping}
  set damping(value:number){this.setRoom('damping',value)}
  get spread(){return this.room.spread}
  set spread(value:number){this.setRoom('spread',value)}
  get hipass(){return this.room.hipass}
  set hipass(value:number){this.setRoom('hipass',value)}
  get dry(){return this.room.dry}
  set dry(value:number){this.setRoom('dry',value)}
  get wet(){return this.room.wet}
  set wet(value:number){this.setRoom('wet',value)}
  get_predelay_msec(){return this.predelay_msec}
  set_predelay_msec(value:number){this.predelay_msec=value}
  get_predelay_feedback(){return this.predelay_feedback}
  set_predelay_feedback(value:number){this.predelay_feedback=value}
  get_room_size(){return this.room_size}
  set_room_size(value:number){this.room_size=value}
  get_damping(){return this.damping}
  set_damping(value:number){this.damping=value}
  get_spread(){return this.spread}
  set_spread(value:number){this.spread=value}
  get_hpf(){return this.hipass}
  set_hpf(value:number){this.hipass=value}
  get_dry(){return this.dry}
  set_dry(value:number){this.dry=value}
  get_wet(){return this.wet}
  set_wet(value:number){this.wet=value}
  override duplicate(){return new AudioEffectReverb(this.room)}
}
