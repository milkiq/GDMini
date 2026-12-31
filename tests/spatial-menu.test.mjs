import assert from 'node:assert/strict'
import test from 'node:test'
import {launchSpatial} from './spatial-host-fixture.mjs'
import defines from '../build/defines.cjs'

const windowInfo={windowWidth:390,windowHeight:844,pixelRatio:3,
  safeArea:{left:3,top:47,width:384,height:763}}
const project={width:390,height:844,avoid_wechat_menu:true}

test('menu avoidance is opt-in and limited to spatial WeChat builds',async t=>{
  let calls=0
  const sdk={getWindowInfo:()=>windowInfo,getMenuButtonBoundingClientRect(){calls++;return {bottom:76}}}
  const {session}=await launchSpatial(t,{sdk})
  assert.equal(calls,0)
  assert.equal(session.mapping.safeArea.top,141)
  const enabled=(target,renderer,p=project)=>defines('.',{features:[],actions:{},project:p},target,renderer).GDMINI_WECHAT_MENU
  assert.equal(enabled('wechat','webgl3d'),'true')
  assert.equal(enabled('wechat','webgl3d',{}),'false')
  assert.equal(enabled('wechat','webgl2'),'false')
  assert.equal(enabled('taptap','webgl3d'),'false')
})

test('menu bottom is mapped once and preserves the other safe edges',async t=>{
  let menu={bottom:76}
  const sdk={getWindowInfo:()=>windowInfo,getMenuButtonBoundingClientRect:()=>menu}
  const {session,emit}=await launchSpatial(t,{sdk,data:{project}})
  const check=(top,r=3)=>assert.deepEqual(session.mapping.safeArea,
    {left:3*r,top:top*r,width:384*r,height:(810-top)*r})
  check(76)
  menu={left:290,right:380,top:51,bottom:83,width:90,height:32}
  emit('WindowResize',{pixelRatio:2})
  check(83,2)
  menu={bottom:39}
  emit('Hide')
  emit('Show')
  check(47)
  for(menu of [undefined,{}, {bottom:NaN},{bottom:811},{top:79,bottom:76},{bottom:76,width:-3}]){
    emit('WindowResize',{pixelRatio:1})
    check(47,1)
  }
})

test('missing, throwing and late APIs fall back safely on a smaller drawing buffer',async t=>{
  const gl={drawingBufferWidth:780,drawingBufferHeight:1688}
  let ready=false
  const sdk={getWindowInfo:()=>windowInfo}
  const {session}=await launchSpatial(t,{gl,sdk,data:{project}})
  assert.equal(session.mapping.safeArea.top,94)
  session.dispose()
  sdk.getMenuButtonBoundingClientRect=()=>{if(!ready)throw Error('not ready');return {bottom:76}}
  const next=await launchSpatial(t,{gl,sdk,data:{project}})
  assert.equal(next.session.mapping.safeArea.top,94)
  ready=true
  next.emit('Hide')
  next.emit('Show')
  assert.deepEqual(next.session.mapping.safeArea,{left:6,top:152,width:768,height:1468})
})
