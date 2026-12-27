// The native loader, not a host directory walk, determines which resources
// and dependency strings are visible in a particular exported project.
import {markPacked} from './value.js'
export type ResourceInfo=Record<string,readonly [string,readonly string[]]>
export class ResourceIndex {
  constructor(private readonly info:ResourceInfo){}
  getType(path:string){return this.info[path]?.[0]??''}
  getDependencies(path:string){return markPacked([...(this.info[path]?.[1]??[])],34)}
  list(path:string){
    const root=path.endsWith('/')?path:path+'/'
    const entries=new Set<string>()
    for(const key of Object.keys(this.info))if(key.startsWith(root)){
      const name=key.slice(root.length),end=name.indexOf('/')
      if(name)entries.add(end<0?name:name.slice(0,end+1))
    }
    return markPacked([...entries].sort(),34)
  }
}
