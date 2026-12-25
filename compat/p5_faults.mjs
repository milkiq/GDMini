// Test-only host adapter. The untouched game bundle is always played separately.
import {host as browser} from '../hosts/browser.mjs'

export function host(config){
  const real=browser(config)
  const f=window.inject
  if(!f||!['clip','shift','desync','seam','sampler'].includes(f.kind))return real
  return {...real,present(items){
    let changed=false
    const commands=items.map(cmd=>{
      if(f.kind==='clip'&&cmd.clip){
        const [x,y,w,h]=cmd.clip
        changed=true
        return {...cmd,clip:[x,y,Math.max(0,w+f.width_delta),h]}
      }
      if(f.kind==='shift'||(f.kind==='desync'&&window.__p5Frame===f.frame)){
        const transform=cmd.transform.slice()
        transform[4]+=f.x
        changed=true
        return {...cmd,transform}
      }
      if(f.kind==='sampler'&&cmd.kind==='image'&&cmd.sampling!=='nearest'){
        changed=true
        return {...cmd,sampling:'nearest'}
      }
      return cmd
    })
    if(f.kind==='seam'){
      const [x,y,w,h]=f.clip
      commands.push({kind:'rect',transform:[1,0,0,1,x,y],size:{x:w,y:h},color:{r:1,g:0,b:1,a:1}})
      changed=true
    }
    if(changed)window.__p5Mutations++
    return real.present(commands)
  }}
}
