// Some SDKs return an empty string for missing keys. Tag mini-game values to
// preserve the distinction between a missing file and an empty text file.
export function saveStorage(sdk,spatial=false){
  const tag=spatial?'\0gdmini:slot:':'1:'
  const session=new Map()
  let disabled=false
  function access(fn){
    if(disabled)return
    try{return fn()}catch(error){
      // Do not overwrite an inaccessible save with a fresh default on a
      // later write if access was denied while loading this game.
      disabled=true
      console.warn('Save storage unavailable, using session memory',error)
    }
  }
  return {
    getItem(key){
      const value=access(()=>{
        if(!sdk)return window.localStorage.getItem(key)
        const stored=sdk.getStorageSync(key)
        if(typeof stored!=='string'||!stored)return null
        if(stored.startsWith(tag))return stored.slice(tag.length)
        return spatial?stored:null
      })
      if(!disabled){
        if(typeof value==='string')session.set(key,value)
        else session.delete(key)
      }
      return session.get(key)??null
    },
    setItem(key,value){
      session.set(key,value)
      access(()=>sdk?sdk.setStorageSync(key,tag+value):window.localStorage.setItem(key,value))
    },
    removeItem(key){
      session.delete(key)
      access(()=>{
        if(!sdk)return window.localStorage.removeItem(key)
        if(sdk.removeStorageSync)sdk.removeStorageSync(key)
        else sdk.setStorageSync(key,'')
      })
    },
    keys(){
      const names=access(()=>{
        if(sdk)return sdk.getStorageInfoSync?.().keys
        const store=window.localStorage
        return Array.from({length:store.length},(_,i)=>store.key(i)).filter(k=>typeof k==='string')
      })
      return names??[...session.keys()]
    }
  }
}
