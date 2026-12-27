import type {AudioBackend,AudioOptions,AudioVoice} from '../audio-port.js'
import type {ProjectData,SpatialHost} from './contracts.js'

// Headless module exports have no device. Keep their timeline deterministic
// using unscaled game steps. A supplied AudioBackend owns its clock instead.
export function moduleAudio(project:ProjectData,legacy?:Extract<SpatialHost['audio'],Function>){
  const lengths=new Map<string,number>()
  for(const item of Object.values(project.catalog))if(item.file&&item.kind.startsWith('AudioStream'))
    lengths.set(item.file,item.duration??item.length)
  const voices=new Set<{step:(dt:number)=>void,stop:()=>void}>()
  let clock=0,paused=false
  function play(asset:string,options:AudioOptions,done:()=>void):AudioVoice{
    const duration=lengths.get(asset)
    if(!(duration&&duration>0))throw Error('Unknown packaged sound '+asset)
    const {loop,loopOffset=0}=options
    let at=options.offset,rate=options.pitch,count=0
    let output:ReturnType<NonNullable<typeof legacy>>|undefined
    function finish(){if(voices.delete(voice))done()}
    function stop(){if(voices.delete(voice))output?.stop()}
    const voice={stop,step(dt:number){
      at+=dt*rate
      if(at<duration)return
      if(loop&&loopOffset<duration){
        count+=Math.floor((at-loopOffset)/(duration-loopOffset))
        at=loopOffset+(at-loopOffset)%(duration-loopOffset)
      }else{
        at=duration
        if(!output)finish()
      }
    }}
    voices.add(voice)
    try{output=legacy?.(asset,loop,rate,options.gain,finish,options.pan,at)}
    catch(error){voices.delete(voice);throw error}
    return {position:()=>output?.position?.()??at,loops:()=>count,stop,
      mix(gain,pan,pitch){
        rate=pitch
        if(output?.mix)output.mix(gain,pan,pitch)
        else output?.volume(gain)
      }}
  }
  const audio:AudioBackend={
    play,audioTime:()=>clock,
    async load(asset){if(!lengths.has(asset))throw Error('Unknown packaged sound '+asset)},
    suspend(){paused=true},resume(){paused=false},
    dispose(){for(const voice of voices)voice.stop()}
  }
  return {audio,advance(delta:number){
    if(paused)return
    clock+=delta
    for(const voice of voices)voice.step(delta)
  }}
}
