import {watchDispose} from './object.js'
import {Resource,ResourceLoader,ResourceNotReady} from './resources.js'
import type {ResourceSpec,ResourceTable} from './resources.js'
import {retainDuplicates,type Node} from './tree.js'
declare const GDMINI_NODE_DUPLICATE:boolean

// Payloads never name a property, constructor or executable callback. The
// compiled factory owns those bindings. Rebuild mutable Godot collections
// on every construction so content-deduplicated resources stay independent.
export function decodePackageValue(table:unknown,index:number):unknown{
  if(!Array.isArray(table)||table[0]!==1||!Number.isSafeInteger(index)||index<0||index+1>=table.length)
    throw TypeError('Invalid package resource table')
  function decode(value:unknown,depth:number):unknown{
    if(depth>64)throw Error('Invalid package resource depth')
    if(value===null||typeof value==='string'||typeof value==='boolean')return value
    if(typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER)return value
    if(!Array.isArray(value))throw TypeError('Invalid package resource value')
    if(value[0]===0){
      const items:unknown[]=[]
      for(let i=1;i<value.length;i++)items.push(decode(value[i],depth+1))
      return items
    }
    if(value[0]!==1||value.length%2!==1)throw TypeError('Invalid package resource collection')
    const result=new Map()
    for(let i=1;i<value.length;i+=2){
      const key=value[i]
      // The v1 wire format only encodes scalar keys (distribution._pure_value).
      if(typeof key!=='string'&&typeof key!=='boolean'&&!Number.isSafeInteger(key))
        throw TypeError('Invalid package Dictionary key')
      if(result.has(key))throw Error('Duplicate package Dictionary key')
      result.set(key,decode(value[i+1],depth+1))
    }
    return result
  }
  return decode(table[index+1],0)
}

export type PackageAsset={
  path:string;kind:'image'|'audio'|'data'|'font';bytes:number;crc32:number
  encoding?:'zlib';plainBytes?:number;plainCrc32?:number
}
type PackageGroup={assets:readonly string[],dependencies?:readonly string[],mounts?:readonly string[]}
export type PackageManifest={
  version:1
  startup?:readonly string[]
  assets:Readonly<Record<string,PackageAsset>>
  packages:Readonly<Record<string,PackageGroup>>
  resources:Readonly<Record<string,string>>
}
export interface PackageSignal {
  readonly aborted:boolean
  onAbort(fn:()=>void):()=>void
}
export interface PackageHost {
  mount(name:string,signal:PackageSignal):Promise<void>
  load(key:string,asset:PackageAsset,signal:PackageSignal):Promise<unknown>
  // Publish staged multi-file media only once every member has loaded.
  commit?(name:string):void
  release(key:string,asset:PackageAsset):void
}
export interface PackageTicket {
  ready:Promise<void>
  cancel():void
  release():void
}
class Attempt implements PackageSignal {
  aborted=false
  readonly started:string[]=[]
  readonly callbacks=new Set<()=>void>()
  onAbort(fn:()=>void){
    if(this.aborted)fn()
    else this.callbacks.add(fn)
    return ()=>this.callbacks.delete(fn)
  }
  abort(errors:unknown[]){
    this.aborted=true
    for(const fn of this.callbacks)try{fn()}catch(e){errors.push(e)}
    this.callbacks.clear()
  }
  check(){if(this.aborted)throw Error('Package request cancelled')}
}

type Group={
  name:string; files:readonly string[]; dependencies:string[]; mounts:readonly string[]
  phase:'idle'|'mounting'|'loading'|'ready'|'failed'
  users:number; loaded:number; attempts:number; error?:string
  pending?:{token:Attempt,promise:Promise<void>}
}

// A group commits atomically. Shared files have one physical owner. A ticket
// also holds every dependency, so releasing a child cannot break its peers.
export class PackageManager {
  #groups=new Map<string,Group>()
  #owners:Map<string,string>
  #data=new Map<string,unknown>()
  #instances=new WeakSet<Node>()
  #prefetch=new Map<PackageTicket,{name:string,take:()=>void}>()
  #eviction=new Set<(name:string)=>void>()
  #teardown=new Set<()=>void>()
  #closed=false
  #firstPresent=true
  constructor(readonly manifest:PackageManifest,private readonly host:PackageHost){
    if(manifest.version!==1)throw Error('Unsupported package manifest')
    const startup=manifest.startup??[]
    if(!Array.isArray(startup)||startup.some((name,i)=>name!=='gmboot'+(i+1)||Object.prototype.hasOwnProperty.call(manifest.packages,name)))
      throw Error('Invalid startup package table')
    this.#owners=new Map(Object.entries(manifest.resources))
    const seen=new Set<string>(),paths=new Set<string>(),physical=new Set<string>()
    for(const [name,item] of Object.entries(manifest.packages)){
      // Logical resources and leases refer to the group. SDK packages are
      // physical installation units and must all mount before any read.
      if(!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)||!Array.isArray(item.assets)||
         (item.mounts!==undefined&&(name==='main'||!Array.isArray(item.mounts)||!item.mounts.length)))
        throw Error('Invalid package mounts for '+name)
      const mounts=name==='main'?startup:item.mounts??[name]
      for(const pack of mounts){
        if(typeof pack!=='string'||!/^[A-Za-z][A-Za-z0-9_-]*$/.test(pack)||physical.has(pack.toLowerCase())||
           (name!=='main'&&startup.includes(pack))||pack.toLowerCase()==='main')
          throw Error('Invalid or duplicate package mount '+pack)
        physical.add(pack.toLowerCase())
      }
      const unused=new Set(mounts)
      for(const key of item.assets){
        const asset=manifest.assets[key]
        if(seen.has(key)||!asset||!['image','audio','data','font'].includes(asset.kind)||
           !Number.isSafeInteger(asset.bytes)||asset.bytes<0||!Number.isInteger(asset.crc32)||
           asset.crc32<0||asset.crc32>0xffffffff||typeof asset.path!=='string'||
           asset.path.split('/').some(part=>!(/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/).test(part)||part.endsWith('.'))||
           (asset.encoding!==undefined&&(asset.kind!=='data'||asset.encoding!=='zlib'||
             asset.plainBytes===undefined||!Number.isSafeInteger(asset.plainBytes)||
             asset.plainBytes<=0||asset.plainBytes>8*1024*1024||
             asset.plainCrc32===undefined||!Number.isInteger(asset.plainCrc32)||
             asset.plainCrc32<0||asset.plainCrc32>0xffffffff))||
           paths.has(asset.path.toLowerCase()))
          throw Error('Invalid or duplicate package asset '+key)
        seen.add(key)
        paths.add(asset.path.toLowerCase())
        if((name==='main'&&startup.length)||item.mounts||asset.path.startsWith('packs/')){
          const root=asset.path.split('/')
          if(root.length<4||root[0]!=='packs'||!mounts.includes(root[1])||root[2]!=='assets')
            throw Error('Unmapped '+(name==='main'?'startup':'package')+' asset '+key)
          unused.delete(root[1])
        }
      }
      if(unused.size&&(name==='main'||item.mounts))throw Error('Empty '+(name==='main'?'startup ':'')+'package mount')
      const deps=new Set(item.dependencies)
      if(name!=='main')deps.add('main')
      this.#groups.set(name,{name,files:item.assets,dependencies:[...deps],mounts:mounts.slice(),phase:'idle',users:0,loaded:0,attempts:0})
    }
    this.#group('main')
    for(const key of Object.keys(manifest.assets))if(!seen.has(key))throw Error('Unassigned package asset '+key)
    for(const name of this.#owners.values())this.#group(name)
    for(const name of this.#groups.keys())this.#closure(name)
  }
  #group(name:string){
    const group=this.#groups.get(name)
    if(!group)throw Error('Unknown package '+name)
    return group
  }
  #closure(name:string){
    const visiting=new Set<string>(),result=new Set<Group>()
    const visit=(key:string)=>{
      const group=this.#group(key)
      if(result.has(group))return
      if(visiting.has(key))throw Error('Package dependency cycle at '+key)
      visiting.add(key)
      for(const dep of group.dependencies)visit(dep)
      visiting.delete(key)
      result.add(group)
    }
    visit(name)
    return [...result]
  }
  owner(path:string){return this.#owners.get(path)??'main'}
  ready(name='main'){return this.#group(name).phase==='ready'}
  data(key:string){
    if(!this.#data.has(key))throw new ResourceNotReady('package',key)
    return this.#data.get(key)
  }
  snapshot(){
    const result:Record<string,Pick<Group,'phase'|'users'|'loaded'|'error'|'attempts'>&{total:number}>={}
    for(const {name,phase,users,loaded,files,error,attempts} of this.#groups.values())
      result[name]={phase,users,loaded,total:files.length,error,attempts}
    return result
  }
  progress(name:string){
    const group=this.#group(name)
    return group.phase==='ready'?1:group.files.length?group.loaded/group.files.length:0
  }
  onEvict(callback:(name:string)=>void){
    if(this.#closed)throw Error('Package manager disposed')
    this.#eviction.add(callback)
    return ()=>this.#eviction.delete(callback)
  }
  onDispose(callback:()=>void){
    if(this.#closed)throw Error('Package manager disposed')
    this.#teardown.add(callback)
    return ()=>this.#teardown.delete(callback)
  }
  #unload(group:Group,failure?:string){
    const task=group.pending
    if(!task&&group.phase!=='ready')return
    const keys=task?task.token.started:group.files
    group.pending=undefined
    const generation=group.attempts
    group.phase=failure===undefined?'idle':'failed'
    group.error=failure
    group.loaded=0
    const errors:unknown[]=[]
    task?.token.abort(errors)
    for(const key of keys){
      this.#data.delete(key)
      try{this.host.release(key,this.manifest.assets[key])}catch(e){errors.push(e)}
    }
    for(const cb of this.#eviction)try{cb(group.name)}catch(e){errors.push(e)}
    // Isolate broken SDK callbacks, but keep diagnostics visible in snapshot().
    if(errors.length&&group.attempts===generation)
      group.error=(failure?failure+' / ':'')+'Cleanup: '+errors.map(String).join(', ')
  }
  async #prepare(group:Group,token:Attempt){
    await Promise.all(group.dependencies.map(dep=>this.#ensure(this.#group(dep))))
    token.check()
    if(group.mounts.length){
      let cursor=0
      const mount=async()=>{
        while(cursor<group.mounts.length){
          token.check()
          await this.host.mount(group.mounts[cursor++],token)
        }
      }
      await Promise.all(Array.from({length:Math.min(group.mounts.length,3)},mount))
    }
    token.check()
    group.phase='loading'
    const staged=new Map<string,unknown>()
    let cursor=0
    const consume=async()=>{
      while(cursor<group.files.length){
        token.check()
        const key=group.files[cursor++],asset=this.manifest.assets[key]
        token.started.push(key)
        const value=await this.host.load(key,asset,token)
        token.check()
        if(asset.kind==='data')staged.set(key,value)
        group.loaded++
      }
    }
    // Limit transient decoded buffers when a late scene contains many files.
    await Promise.all(Array.from({length:Math.min(group.files.length,4)},consume))
    token.check()
    this.host.commit?.(group.name)
    token.check()
    for(const [key,value] of staged)this.#data.set(key,value)
    token.callbacks.clear()
    group.phase='ready'
    group.pending=undefined
  }
  #ensure(group:Group):Promise<void>{
    if(this.#closed)return Promise.reject(Error('Package manager disposed'))
    if(group.phase==='ready')return Promise.resolve()
    if(group.pending)return group.pending.promise
    const token=new Attempt()
    group.attempts++
    group.phase='mounting'
    group.error=undefined
    // A host is allowed to ignore cancellation. The public request still has
    // to settle at disposal; token.check() fences off all late publications.
    const stopped=new Promise<never>((_,reject)=>token.onAbort(()=>reject(Error('Package request cancelled: '+group.name))))
    const promise=Promise.race([this.#prepare(group,token),stopped]).catch(error=>{
      if(group.pending?.token===token)this.#unload(group,String(error))
      throw error
    })
    group.pending={token,promise}
    return promise
  }
  start(){return this.#ensure(this.#group('main'))}
  #retain(name:string){
    if(this.#closed)throw Error('Package manager disposed')
    const groups=this.#closure(name)
    for(const group of groups)group.users++
    let held=true
    return ()=>{
      if(!held||this.#closed)return
      held=false
      for(const group of groups){
        group.users--
        if(!group.users&&group.name!=='main'&&group.pending)this.#unload(group)
      }
    }
  }
  // A prepared result may stay detached from SceneTree for several frames.
  // Observe actual destruction, not tree_exited (which also fires on reparent).
  retain(name:string){
    if(!this.ready(name))throw new ResourceNotReady('package',name)
    return this.#retain(name)
  }
  holdInstance<T extends Node>(node:T,name:string):T{
    if(name==='main'||this.#instances.has(node))return node
    this.#instances.add(node)
    const drop=this.retain(name)
    // An authored child can be detached or reparented during _ready and
    // outlive the original root. All original nodes share one lease.
    let count=0
    const destroyed=()=>{if(!--count)drop()}
    // A cloned subtree can combine authored nodes from more than one package
    // after reparenting. Hold exactly the nodes associated with this lease.
    const copies=(nodes:Node[])=>{
      const release=this.retain(name)
      let remaining=nodes.length
      const done=()=>{if(!--remaining)release()}
      for(const copy of nodes){
        retainDuplicates.set(copy,copies)
        watchDispose(copy,done)
      }
    }
    const visit=(n:Node)=>{
      count++
      watchDispose(n,destroyed)
      if(typeof GDMINI_NODE_DUPLICATE==='undefined'||GDMINI_NODE_DUPLICATE)retainDuplicates.set(n,copies)
      for(const child of n.get_children())visit(child)
    }
    visit(node)
    return node
  }
  #request(name:string,speculative:boolean):PackageTicket{
    const drop=this.#retain(name)
    let cancel!:()=>void,take!:()=>void,dropped=false
    const ready=new Promise<void>((resolve,reject)=>{
      cancel=()=>{
        dropped=true
        drop()
        this.#prefetch.delete(ticket)
        reject(Error('Package request cancelled: '+name))
      }
      take=()=>{resolve();cancel()}
      this.#ensure(this.#group(name)).then(()=>{
        if(this.#closed){cancel();return}
        resolve()
        if(!speculative&&!dropped){
          // Transfer only once a real consumer has a successful ticket. A
          // speculative peer may itself still be awaiting this same promise.
          for(const pending of this.#prefetch.values())if(pending.name===name)pending.take()
        }
      },error=>{
        drop()
        this.#prefetch.delete(ticket)
        reject(error)
      })
    })
    const ticket={ready,cancel,release:cancel}
    if(speculative)this.#prefetch.set(ticket,{name,take})
    return ticket
  }
  request(name:string){return this.#request(name,false)}
  prefetch(name:string){
    const ticket=this.#request(name,true)
    // A caller may deliberately ignore speculative work. Its original ready
    // promise remains observable, including rejection on pressure or failure.
    ticket.ready.catch(()=>{})
    return ticket
  }
  lowMemory(){
    this.#firstPresent=false
    for(const item of this.#prefetch.keys())item.cancel()
  }
  // A simulation-only step may release stale groups, but only a presented
  // frame can trigger speculation. A pressure event suppresses it at boot.
  endFrame(prefetch?:readonly string[]){
    for(const group of this.#groups.values()){
      if(!group.users&&group.name!=='main'&&group.phase==='ready')this.#unload(group)
    }
    if(this.#firstPresent&&prefetch){
      this.#firstPresent=false
      // A foreground request made during _ready may have finished already.
      // Adding a speculative lease now would pin it after its final user.
      for(const name of prefetch)if(!this.#group(name).users)this.prefetch(name)
    }
  }
  dispose(){
    if(this.#closed)return
    this.#closed=true
    this.lowMemory()
    for(const group of this.#groups.values()){
      group.users=0
      this.#unload(group)
    }
    for(const cb of this.#teardown)try{cb()}catch(e){
      const main=this.#group('main')
      main.error=(main.error?main.error+' / ':'')+'Teardown: '+String(e)
    }
    this.#teardown.clear()
    this.#eviction.clear()
  }
}

type Job<T>={status:number;users:number;ticket:PackageTicket;result?:T}

// Both scene runtimes have their own factories. Jobs, cache readiness, UID
// aliases, reference counts and transfers to scene instances are shared.
export class PackageRequests<T> {
  #jobs=new Map<string,Job<T>>()
  #held=new Map<string,(()=>void)[]>()
  #aliases:Map<string,string>
  constructor(private readonly packages:PackageManager,aliases:Readonly<Record<string,string>>,
              private readonly exists:(path:string,hint?:string)=>boolean,
              private readonly load:(path:string,hint?:string)=>T){
    this.#aliases=new Map(Object.entries(aliases))
    packages.onDispose(()=>{
      this.#jobs.clear()
      this.#held.clear()
    })
  }
  #key(path:string){return this.#aliases.get(path)??path}
  ready(path:string){return this.packages.ready(this.packages.owner(this.#key(path)))}
  check(path:string){
    const key=this.#key(path),owner=this.packages.owner(key)
    if(!this.packages.ready(owner))throw new ResourceNotReady(key,owner)
    return key
  }
  holdInstance(path:string,node:Node){
    const key=this.#key(path)
    this.packages.holdInstance(node,this.packages.owner(key))
    this.#drop(key)
  }
  #hold(key:string,release:()=>void){
    if(this.packages.owner(key)==='main'){release();return}
    if(!this.#held.has(key))this.#held.set(key,[])
    this.#held.get(key)!.push(release)
  }
  #drop(key:string){
    const held=this.#held.get(key)
    held?.pop()?.()
    if(!held?.length)this.#held.delete(key)
  }
  release(path:string){
    const key=this.#key(path),job=this.#jobs.get(key)
    if(job){
      if(!--job.users){
        this.#jobs.delete(key)
        job.ticket.cancel()
      }
    }else this.#drop(key)
  }
  async preload(path:string){
    const key=this.#key(path)
    if(!this.exists(key))throw Error('Unknown resource '+key)
    const ticket=this.packages.request(this.packages.owner(key))
    try{
      await ticket.ready
      const result=this.load(key)
      this.#hold(key,ticket.release)
      return result
    }catch(error){ticket.release();throw error}
  }
  load_threaded_request(path:string,type_hint='',use_sub_threads=false,cache_mode=1):number{
    if(use_sub_threads||cache_mode!==1)throw Error('Only default threaded resource options are supported')
    if(!this.exists(path,type_hint))return 19 // ERR_CANT_OPEN
    const key=this.#key(path),prior=this.#jobs.get(key)
    if(prior&&prior.status!==2){prior.users++;return 0}
    const ticket=this.packages.request(this.packages.owner(key))
    const job:Job<T>={status:1,users:1,ticket}
    this.#jobs.set(key,job)
    ticket.ready.then(()=>{
      if(this.#jobs.get(key)!==job)return
      job.result=this.load(key,type_hint)
      job.status=3
    }).catch(()=>{
      if(this.#jobs.get(key)===job)job.status=2
      ticket.release()
    })
    return 0
  }
  load_threaded_get_status(path:string,progress?:number[]){
    const key=this.#key(path),status=this.#jobs.get(key)?.status??0
    if(progress){
      progress.length=1
      progress[0]=status===3?1:status===1?Math.min(0.99,this.packages.progress(this.packages.owner(key))):0
    }
    return status
  }
  load_threaded_get(path:string):T|null{
    const key=this.#key(path),job=this.#jobs.get(key)
    if(!job)return null
    if(job.status===1)throw new ResourceNotReady(key,this.packages.owner(key))
    if(!--job.users)this.#jobs.delete(key)
    if(job.status!==3)return null
    // A second successful request has its own lease even though I/O was shared.
    this.#hold(key,job.users?this.packages.retain(this.packages.owner(key)):job.ticket.release)
    return job.result!
  }
}

// Keep the synchronous load/instantiate surface intact. Only the threaded
// request boundary and the engine's preload helper initiate asynchronous I/O.
export class PackagedResourceLoader extends ResourceLoader {
  #requests:PackageRequests<Resource>
  constructor(entries:ResourceTable,aliases:Readonly<Record<string,string>>,packages:PackageManager){
    const wrapped:Record<string,ResourceSpec>=Object.create(null)
    const paths=new Map<string,string[]>()
    for(const [path,spec] of Object.entries(entries)){
      const owner=packages.owner(path)
      if(!paths.has(owner))paths.set(owner,[])
      paths.get(owner)!.push(path)
      wrapped[path]=owner==='main'||spec.kind!=='PackedScene'?spec:{...spec,create:()=>{
        this.#requests.check(path)
        const node=spec.create()
        this.#requests.holdInstance(path,node)
        return node
      }}
    }
    super(wrapped,aliases,undefined,Object.keys(packages.manifest.assets))
    this.#requests=new PackageRequests(packages,aliases,(key,hint)=>this.exists(key,hint),(key,hint)=>this.load(key,hint))
    packages.onEvict(name=>this.discard(paths.get(name)??[]))
  }
  release(path:string){this.#requests.release(path)}
  override has_cached(path:string){return this.#requests.ready(path)&&super.has_cached(path)}
  override load(path:string,type_hint='',cache_mode=1){
    return super.load(this.#requests.check(path),type_hint,cache_mode)
  }
  override preload(path:string){return this.#requests.preload(path)}
  load_threaded_request(path:string,type_hint='',use_sub_threads=false,cache_mode=1){
    return this.#requests.load_threaded_request(path,type_hint,use_sub_threads,cache_mode)
  }
  load_threaded_get_status(path:string,progress?:number[]){return this.#requests.load_threaded_get_status(path,progress)}
  load_threaded_get(path:string){return this.#requests.load_threaded_get(path)}
}
