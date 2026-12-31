import {bootSpatial} from '../hosts/spatial.mjs'

// Drive the mini-game lifecycle without a browser or a GPU.
export async function launchSpatial(t,{sdk={},game={},data={},gl={},raf=()=>1}={}){
  const handlers=new Map()
  const context={createVertexArray(){},drawElementsInstanced(){},createSampler(){},
    getParameter:()=>16,pixelStorei(){},frontFace(){},vertexAttrib3f(){},vertexAttrib4f(){},
    bindVertexArray(){},measureText(){},...gl}
  const canvas={getContext:()=>context}
  const platform={createCanvas:()=>canvas,createOffscreenCanvas:()=>({getContext:()=>context}),
    getWindowInfo:()=>({windowWidth:390,windowHeight:844}),...sdk}
  for(const name of ['Hide','Show','WindowResize','TouchStart','TouchEnd']){
    platform['on'+name]=fn=>{
      if(handlers.has(name))throw Error('Duplicate listener '+name)
      handlers.set(name,fn)
    }
    platform['off'+name]=fn=>{if(handlers.get(name)===fn)handlers.delete(name)}
  }
  const old=globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame=raf
  t.after(()=>{if(old)globalThis.requestAnimationFrame=old;else delete globalThis.requestAnimationFrame})
  const session=await bootSpatial({project:{width:390,height:844},textures:{},catalog:{},...data},
    ()=>({root:{get_children:()=>[],get_camera_3d:()=>null},tree:{input:{}},
      resize(){},startGame(){},step(){},dispatch(){},...game}),platform)
  if(!session)throw Error('Failed to boot spatial host')
  t.after(()=>session.dispose())
  return {session,handlers,emit:(name,event)=>handlers.get(name)?.(event)}
}
