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
  try{
    await packages.start()
    const game=create(undefined,undefined,host.mapping?.(),host.audio,packages)
    host.onMemoryWarning?.(()=>packages.lowMemory())
    attachHost(host,game,()=>packages.endFrame(prefetch))
    return {game,packages}
  }catch(error){
    packages.dispose()
    throw error
  }
}
