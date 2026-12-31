import assert from 'node:assert/strict'
import test from 'node:test'
import {launchSpatial} from './spatial-host-fixture.mjs'

test('resize and foreground select the first valid DPR independently of logical dimensions',async t=>{
  let calls=0,ratio,system=3
  const sdk={getAppBaseInfo:()=>({language:'en'}),getDeviceInfo:()=>({platform:'ios'}),
    getWindowInfo:()=>({windowWidth:390,windowHeight:844,pixelRatio:ratio,safeArea:{top:47,height:763}}),
    getSystemInfoSync(){calls++;return {windowWidth:400,windowHeight:800,pixelRatio:system}}}
  const {session,emit}=await launchSpatial(t,{sdk})
  const check=r=>{
    assert.deepEqual([session.canvas.width,session.canvas.height],[390*r,844*r])
    assert.equal(session.host.dpi,160*r)
    assert.equal(session.mapping.safeArea.top,Math.round(47*r))
  }
  check(3)
  assert.equal(calls,1)
  emit('WindowResize',{pixelRatio:1})
  check(1)
  ratio=2
  emit('WindowResize',{pixelRatio:NaN})
  check(2)
  assert.equal(calls,1)
  ratio=0
  system=1.5
  emit('Hide')
  emit('Show')
  check(1.5)
  for(system of [NaN,0,-1,Infinity,'3']){
    emit('WindowResize',{pixelRatio:-1})
    check(1)
  }
})

test('optional system information can be missing or throw at startup',async t=>{
  for(const getSystemInfoSync of [undefined,()=>{throw Error('API unavailable')}]){
    const {session}=await launchSpatial(t,{sdk:{getSystemInfoSync}})
    assert.equal(session.canvas.width,390)
    session.dispose()
  }
  const {session}=await launchSpatial(t,{sdk:{getWindowInfo(){throw Error('not ready')},
    getSystemInfoSync:()=>({windowWidth:390,windowHeight:844,pixelRatio:3})}})
  assert.equal(session.canvas.width,1170)
})
