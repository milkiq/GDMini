import {registerNativeTypes,matchesClass,type GDObject} from '../object.js'
import {AudioStream,AudioStreamWAV,AudioStreamPlayback,AudioStreamPlaybackResampled} from '../audio.js'
import {AudioBusLayout,AudioServer} from '../audio-server.js'
import {AudioEffect,AudioEffectInstance,AudioEffectReverb,AudioEffectCapture,AudioEffectSpectrumAnalyzer,
  AudioEffectSpectrumAnalyzerInstance} from '../audio-effects.js'
import {AudioStreamGenerator,AudioStreamGeneratorPlayback} from '../audio-generator.js'
import {AudioStreamPlaylist,AudioStreamPlaybackPlaylist} from '../audio-playlist.js'
import {AudioStreamPolyphonic,AudioStreamRandomizer,AudioStreamSynchronized,
  AudioStreamPlaybackPolyphonic,AudioStreamPlaybackSynchronized} from '../audio-streams.js'
import {AudioStreamMP3,AudioStreamOggVorbis,AudioStreamInteractive,AudioStreamPlaybackInteractive} from '../interactive-music.js'
import type {RandomStream} from '../random.js'
import type {World} from './contracts.js'

declare const GDMINI_AUDIO_PLAYBACK:boolean
declare const GDMINI_AUDIO_PLAYLIST:boolean
declare const GDMINI_AUDIO_GENERATOR:boolean
declare const GDMINI_AUDIO_EFFECTS:boolean
declare const GDMINI_AUDIO_EFFECT_INSTANCES:boolean
declare const GDMINI_AUDIO_CAPTURE:boolean
declare const GDMINI_AUDIO_REVERB:boolean
declare const GDMINI_AUDIO_SPECTRUM:boolean
declare const GDMINI_PACKAGES:boolean
declare const GDMINI_SPATIAL_AUDIO_WAV:boolean
declare const GDMINI_SPATIAL_AUDIO_SERVER:boolean
declare const GDMINI_SPATIAL_AUDIO_COMPRESSED:boolean
declare const GDMINI_SPATIAL_AUDIO_INTERACTIVE:boolean
declare const GDMINI_SPATIAL_AUDIO_GROUPS:boolean

type Entry={path:string|null,db?:number|null,weight?:number}

// Native constructor names are minified in the delivered games.
export function audioTypes(){
  if(typeof GDMINI_AUDIO_EFFECT_INSTANCES==='undefined'||GDMINI_AUDIO_EFFECT_INSTANCES){
    const resource=['AudioEffect','Resource','RefCounted','Object']
    const instance=['AudioEffectInstance','RefCounted','Object']
    registerNativeTypes([[AudioEffect,resource],[AudioEffectInstance,instance]])
    if(typeof GDMINI_AUDIO_REVERB==='undefined'||GDMINI_AUDIO_REVERB)
      registerNativeTypes([[AudioEffectReverb,['AudioEffectReverb',...resource]]])
    if(typeof GDMINI_AUDIO_CAPTURE==='undefined'||GDMINI_AUDIO_CAPTURE)
      registerNativeTypes([[AudioEffectCapture,['AudioEffectCapture',...resource]]])
    if(typeof GDMINI_AUDIO_SPECTRUM==='undefined'||GDMINI_AUDIO_SPECTRUM)
      registerNativeTypes([[AudioEffectSpectrumAnalyzer,['AudioEffectSpectrumAnalyzer',...resource]],
        [AudioEffectSpectrumAnalyzerInstance,['AudioEffectSpectrumAnalyzerInstance',...instance]]])
  }
  if(typeof GDMINI_AUDIO_PLAYBACK==='undefined'||GDMINI_AUDIO_PLAYBACK){
    const playback=['AudioStreamPlayback','RefCounted','Object']
    const resampled=['AudioStreamPlaybackResampled',...playback]
    registerNativeTypes([[AudioStreamPlayback,playback],[AudioStreamPlaybackResampled,resampled]])
    if(typeof GDMINI_AUDIO_GENERATOR==='undefined'||GDMINI_AUDIO_GENERATOR)
      registerNativeTypes([[AudioStreamGeneratorPlayback,['AudioStreamGeneratorPlayback',...resampled]]])
    if(typeof GDMINI_AUDIO_PLAYLIST==='undefined'||GDMINI_AUDIO_PLAYLIST)
      registerNativeTypes([[AudioStreamPlaybackPlaylist,['AudioStreamPlaybackPlaylist',...playback]]])
    if(typeof GDMINI_SPATIAL_AUDIO_GROUPS==='undefined'||GDMINI_SPATIAL_AUDIO_GROUPS)
      registerNativeTypes([[AudioStreamPlaybackPolyphonic,['AudioStreamPlaybackPolyphonic',...playback]],
        [AudioStreamPlaybackSynchronized,['AudioStreamPlaybackSynchronized',...playback]]])
    if(typeof GDMINI_SPATIAL_AUDIO_INTERACTIVE==='undefined'||GDMINI_SPATIAL_AUDIO_INTERACTIVE)
      registerNativeTypes([[AudioStreamPlaybackInteractive,['AudioStreamPlaybackInteractive',...playback]]])
  }
  if(typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)
    registerNativeTypes([[AudioServer,['AudioServer','Object']],[AudioBusLayout,['AudioBusLayout','Resource','RefCounted','Object']]])
}

export function isAudio(value:unknown,type:string){
  return (value instanceof AudioStreamPlayback||value instanceof AudioStream||
    (typeof GDMINI_AUDIO_EFFECT_INSTANCES==='undefined'||GDMINI_AUDIO_EFFECT_INSTANCES)&&
      (value instanceof AudioEffectInstance||value instanceof AudioEffect)||
    (typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)&&
      (value instanceof AudioBusLayout||value instanceof AudioServer))&&value[matchesClass](type)
}

function create(world:World,kind:string,path:string,spec:any,random:RandomStream){
  const audio=world.tree.services.audio
  const server=world.tree.services.audioServer as AudioServer|undefined
  const source=server??audio
  if((typeof GDMINI_SPATIAL_AUDIO_SERVER==='undefined'||GDMINI_SPATIAL_AUDIO_SERVER)&&kind==='AudioBusLayout')
    return new AudioBusLayout(spec?.buses,path,server?._rack)
  if((typeof GDMINI_AUDIO_EFFECTS==='undefined'||GDMINI_AUDIO_EFFECTS)&&kind.startsWith('AudioEffect'))
    return server!._effectResource(spec?.effect??{kind,properties:{}})
  if((typeof GDMINI_AUDIO_GENERATOR==='undefined'||GDMINI_AUDIO_GENERATOR)&&kind==='AudioStreamGenerator')
    return new AudioStreamGenerator(spec,path,source)
  if((typeof GDMINI_AUDIO_PLAYLIST==='undefined'||GDMINI_AUDIO_PLAYLIST)&&kind==='AudioStreamPlaylist')
    return new AudioStreamPlaylist(spec,spec?.streams.map((s:Entry)=>s.path?world.load(s.path):null),path,random,source)
  if(typeof GDMINI_SPATIAL_AUDIO_GROUPS==='undefined'||GDMINI_SPATIAL_AUDIO_GROUPS){
    if(kind==='AudioStreamPolyphonic')return new AudioStreamPolyphonic(spec?.polyphony,path)
    if(kind==='AudioStreamRandomizer')
      return new AudioStreamRandomizer(spec,spec?.streams.map((s:Entry)=>({
        stream:s.path?world.load(s.path):null,weight:s.weight})),path,random)
    if(kind==='AudioStreamSynchronized')
      return new AudioStreamSynchronized(spec?.streams.map((s:Entry)=>({
        stream:s.path?world.load(s.path):null,db:s.db??-Infinity})),path)
  }
  if((typeof GDMINI_SPATIAL_AUDIO_INTERACTIVE==='undefined'||GDMINI_SPATIAL_AUDIO_INTERACTIVE)&&kind==='AudioStreamInteractive')
    return new AudioStreamInteractive(spec,spec?.clips.map((clip:Entry)=>({...clip,stream:world.load(clip.path!)})),path)
  const sample=spec&&{...spec,asset:spec.file}
  if((typeof GDMINI_SPATIAL_AUDIO_WAV==='undefined'||GDMINI_SPATIAL_AUDIO_WAV)&&kind==='AudioStreamWAV')
    return new AudioStreamWAV(sample,path,source)
  if(typeof GDMINI_SPATIAL_AUDIO_COMPRESSED==='undefined'||GDMINI_SPATIAL_AUDIO_COMPRESSED){
    if(kind==='AudioStreamMP3')return new AudioStreamMP3(sample,path,source)
    if(kind==='AudioStreamOggVorbis')return new AudioStreamOggVorbis(sample,path,source)
  }
}

export function soundResource(world:World,kind:string,random:RandomStream,path='',spec?:any):GDObject|undefined{
  const value=create(world,kind,path,spec,random)
  if(!value)return
  const bases=world.project.lineage[kind]??(value instanceof AudioStream?['AudioStream','Resource','RefCounted','Object']:[])
  registerNativeTypes([[value.constructor,[kind,...bases]]])
  if((typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)&&path&&value instanceof AudioStream){
    const packages=world.host.packages
    if(packages){
      const owner=packages.owner(path)
      if(owner!=='main')value._retain=()=>packages.retain(owner)
    }
  }
  return Object.assign(value,{$kind:kind})
}
