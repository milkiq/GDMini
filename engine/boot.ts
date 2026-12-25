import type {PreviewHost,DisplaySize} from './ports.js'
import type {Simulation} from './simulation.js'
declare const GDMINI_TOUCH_CONTROLS:boolean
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
  const frame=(dt:number)=>{
    sync()
    host.present(game.frame(dt))
    afterPresent?.()
  }
  if(typeof GDMINI_TOUCH_CONTROLS==='undefined'||GDMINI_TOUCH_CONTROLS){
    const tree=game.tree
    host.start(frame,tree.input,(event,virtual)=>{sync();tree.inputEvent(event,undefined,virtual)},
      ()=>'current_scene' in tree?tree.current_scene:tree.root)
  }else host.start(frame,game.tree.input,event=>{sync();game.tree.inputEvent(event)})
  return game
}
