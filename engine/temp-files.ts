import {dispose,type RefCounted} from './object.js'

// An unkept temporary root owns an in-memory table for its whole subtree.
// Pending writers capture the table, so a later close cannot resurrect a
// released directory in persistent storage or overwrite a reused name.
type Records=Map<string,string>
class TempFiles {
  readonly #roots=new Map<string,Records>()
  #serial=0
  records(key:string){
    const slash=key.indexOf('/')
    return this.#roots.get(slash<0?key:key.slice(0,slash))
  }
  *keys(){
    for(const records of this.#roots.values())yield* records.keys()
  }
  reserve(prefix:string,extension:string,keep:boolean,valid:(key:string)=>boolean,exists:(key:string)=>boolean){
    if(typeof prefix!=='string'||typeof extension!=='string'||prefix.includes('/')||extension.includes('/'))return null
    if(extension.startsWith('.'))extension=extension.slice(1)
    if(prefix&&!valid(prefix)||extension&&!valid(extension))return null
    let name:string
    do{
      name=(prefix?prefix+'-':'')+(++this.#serial)+(extension?'.'+extension:'')
      if(!valid(name))return null
    }while(this.#roots.has(name)||exists(name))
    if(!keep)this.#roots.set(name,new Map())
    return {name,release:()=>{
      if(keep)return
      this.#roots.get(name)?.clear()
      this.#roots.delete(name)
    }}
  }
}

const tables=/* @__PURE__ */new WeakMap<object,TempFiles>()
export function tempFiles(fs:object){
  let table=tables.get(fs)
  if(!table)tables.set(fs,table=new TempFiles())
  return table
}

const holders=/* @__PURE__ */new WeakMap<RefCounted,()=>void>()
export function holdTemporary<T extends RefCounted>(owner:T,release:()=>void){
  holders.set(owner,release)
  return owner
}
export function releaseTemporary(owner:RefCounted){
  holders.get(owner)?.()
  holders.delete(owner)
}

// Exporters tag local stores only when every handle alias stays in this
// function. Scope exit and the last assignment to null are both deterministic
// on mini-game hosts without FinalizationRegistry.
export class TemporaryScope {
  readonly #locals=new Map<number,RefCounted>()
  set<T>(slot:number,value:T):T{
    const previous=this.#locals.get(slot)
    if(holders.has(value as RefCounted))this.#locals.set(slot,value as RefCounted)
    else this.#locals.delete(slot)
    if(previous){
      for(const other of this.#locals.values())if(other===previous)return value
      previous[dispose]()
    }
    return value
  }
  close(){
    for(const owner of new Set(this.#locals.values()))owner[dispose]()
    this.#locals.clear()
  }
}
