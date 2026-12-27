import {webAudio} from './audio-web.mjs'

export function douyinAudio(tt,syncLoops=false,managed=false){
  let fs
  // Douyin shares its context. WeChat and TapTap expose callback-style
  // createWebAudioContext, whose native functions can report length === 0.
  const shared=typeof tt.getAudioContext==='function'
  if(!shared&&!tt.createWebAudioContext)
    throw Error('Audio requires a Web Audio context. Audio assets also require packaged file access')
  const ctx=shared?tt.getAudioContext():tt.createWebAudioContext()
  const hide=()=>audio.suspend(),show=()=>{
    if(ctx.state==='suspended'||ctx.state==='interrupted')ctx.resume?.()?.catch?.(()=>{})
    audio.resume()
  }
  const audio=webAudio(ctx,path=>new Promise((resolve,reject)=>{
    fs??=tt.getFileSystemManager?.()
    if(!fs?.readFile)throw Error('Audio assets require packaged file access')
    fs.readFile({filePath:path,success:res=>resolve(res.data),
      fail:e=>reject(Error('Audio load failed '+path+': '+(e?.errMsg??'unknown error')))})
  }),()=>{
    if(!managed){tt.offHide?.(hide);tt.offShow?.(show)}
    if(!shared)ctx.close?.()
  },!shared,syncLoops)
  if(managed)return {...audio,resume:show}
  tt.onHide?.(hide);tt.onShow?.(show)
  return audio
}
