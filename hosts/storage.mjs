// Some SDKs return an empty string for missing keys. Tag mini-game values to
// preserve the distinction between a missing file and an empty text file.
export function saveStorage(sdk,spatial=false){
  const tag=spatial?'\0gdmini:slot:':'1:'
  const session=new Map(),pending=new Set()
  let unreadable=false,warned=false
  function warn(error){
    if(!warned)console.warn('Save storage unavailable, using session memory',error)
    warned=true
  }
  function read(fn){
    if(unreadable)return
    try{return fn()}catch(error){
      // A default save must never replace an old save we couldn't read.
      unreadable=true
      warn(error)
    }
  }
  function write(key,fn){
    // Keep failed writes (including deletions) visible until an explicit
    // write succeeds. Never replay stale data just because a read succeeded.
    pending.add(key)
    if(unreadable)return
    try{fn();pending.delete(key)}catch(error){warn(error)}
  }
  return {
    isPending:key=>pending.has(key),
    getItem(key){
      if(pending.has(key))return session.get(key)??null
      const value=read(()=>{
        if(!sdk)return window.localStorage.getItem(key)
        const stored=sdk.getStorageSync(key)
        if(typeof stored!=='string'||!stored)return null
        if(stored.startsWith(tag))return stored.slice(tag.length)
        return spatial?stored:null
      })
      if(!unreadable){
        if(typeof value==='string')session.set(key,value)
        else session.delete(key)
      }
      return session.get(key)??null
    },
    setItem(key,value){
      session.set(key,value)
      write(key,()=>sdk?sdk.setStorageSync(key,tag+value):window.localStorage.setItem(key,value))
    },
    removeItem(key){
      session.delete(key)
      write(key,()=>{
        if(!sdk)return window.localStorage.removeItem(key)
        if(sdk.removeStorageSync)sdk.removeStorageSync(key)
        else sdk.setStorageSync(key,'')
      })
    },
    keys(){
      const names=read(()=>{
        if(sdk)return sdk.getStorageInfoSync?.().keys
        const store=window.localStorage
        return Array.from({length:store.length},(_,i)=>store.key(i)).filter(k=>typeof k==='string')
      })
      if(!names)return [...session.keys()]
      if(!pending.size)return names
      const result=new Set(names)
      for(const key of pending)session.has(key)?result.add(key):result.delete(key)
      return [...result]
    }
  }
}
