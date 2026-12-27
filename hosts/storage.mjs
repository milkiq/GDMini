// Some SDKs return an empty string for missing keys. Tag mini-game values to
// preserve the distinction between a missing file and an empty text file.
export function saveStorage(sdk){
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
        return typeof stored==='string'&&stored.startsWith('1:')?stored.slice(2):null
      })
      if(!disabled){
        if(typeof value==='string')session.set(key,value)
        else session.delete(key)
      }
      return session.get(key)??null
    },
    setItem(key,value){
      session.set(key,value)
      access(()=>sdk?sdk.setStorageSync(key,'1:'+value):window.localStorage.setItem(key,value))
    }
  }
}
