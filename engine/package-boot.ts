import {attachHost} from './boot.js'
import {PackageManager,type PackageHost,type PackageManifest} from './packages.js'
import type {Simulation} from './simulation.js'
import type {PreviewHost,DisplaySize} from './ports.js'

type Factory=(root:undefined,readImage:undefined,display:DisplaySize|undefined,
    audio:PreviewHost['audio'],packages:PackageManager)=>Simulation

// Packages are separate from boot(), so single-package games without an
// asynchronous load site import neither the state machine nor the transport.
export async function bootPackages(host:PreviewHost,transport:PackageHost,manifest:PackageManifest,
    create:Factory,prefetch:readonly string[]=[]){
  const packages=new PackageManager(manifest,transport)
  let firstPresent=true
  try{
    await packages.start()
    const game=create(undefined,undefined,host.mapping?.(),host.audio,packages)
    host.onMemoryWarning?.(()=>{firstPresent=false;packages.lowMemory()})
    attachHost(host,game,()=>{
      packages.endFrame()
      if(firstPresent){
        firstPresent=false
        for(const name of prefetch){
          const ticket=packages.prefetch(name)
          // Speculation must not take the active game down. An explicit
          // request can retry after failure or a memory warning.
          void ticket.ready.catch(()=>ticket.release())
        }
      }
    })
    return {game,packages}
  }catch(error){
    packages.dispose()
    throw error
  }
}
