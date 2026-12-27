import type {PreviewHost,DisplaySize} from './ports.js'
import type {Simulation} from './simulation.js'
declare const GDMINI_TOUCH_CONTROLS:boolean
declare const GDMINI_NOTIFICATIONS:boolean
declare const GDMINI_WINDOW_EVENTS:boolean
export async function boot(host:PreviewHost,assets:readonly string[],
    create:(root?:undefined,loadImage?:(key:string)=>Promise<void>,display?:DisplaySize,audio?:PreviewHost['audio'])=>Simulation,
    audioAssets:readonly string[]=[]){
  if(audioAssets.length&&!host.audio)throw Error('Audio backend required')
  const jobs=[...new Set(assets)].map(name=>host.loadImage(name))
  for(const key of new Set(audioAssets))jobs.push(host.audio!.load(key))
  await Promise.all(jobs)
  const game=create(undefined,key=>host.loadImage(key),host.mapping?.(),host.audio)
  return attachHost(host,game)
}

export function attachHost(host:PreviewHost,game:Simulation,afterPresent?:()=>void){
  function sync(){
    const size=host.mapping?.()
    if(size){
      game.tree.viewport?.setDisplay(size)
      game.tree.viewport?.resize(size.width,size.height,size.renderWidth,size.renderHeight)
    }
  }
  let ended=false
  const frame=(dt:number)=>{
    if(ended)return false
    if(!game.tree.quitRequested){
      sync()
      host.present(game.frame(dt))
      afterPresent?.()
    }
    if(game.tree.quitRequested){
      ended=true
      host.audio?.dispose()
      host.dispose?.()
      return false
    }
    return true
  }
  if(typeof GDMINI_WINDOW_EVENTS==='undefined'||GDMINI_WINDOW_EVENTS)host.onWindowEvent?.(event=>{
    if(ended)return
    sync()
    const tree=game.tree,view=tree.viewport
    if(typeof GDMINI_NOTIFICATIONS==='undefined'||GDMINI_NOTIFICATIONS){
      const code={focus_entered:1004,focus_exited:1005,mouse_entered:1002,mouse_exited:1003,
        size_changed:1008,dpi_changed:1009,paused:2015,resumed:2014,orientation_changed:0}[event]
      if(code)tree.root?.propagate_notification?.(code)
      if(code===1004||code===1005)tree.root?.propagate_notification?.(code===1004?2016:2017)
    }
    if(event==='orientation_changed')view?.orientationChanged?.()
    view?.windowEvent?.(event)
  })
  if(typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS){
    const tree=game.tree
    host.start(frame,tree.input,(event,virtual)=>{if(!ended){sync();tree.inputEvent(event,undefined,virtual)}},
      ()=>'current_scene' in tree?tree.current_scene:tree.root)
  }else host.start(frame,game.tree.input,event=>{if(!ended){sync();game.tree.inputEvent(event)}})
  return game
}
