import test from 'node:test'
import assert from 'node:assert/strict'
import {launchSpatial} from './spatial-host-fixture.mjs'

for(const mode of ['running','suspended','interrupted','reject','throw']){
  test('spatial audio unlock and foreground playback: '+mode,async t=>{
    const starts=[],levels=[],presses=[]
    let attempts=0,closed=false
    const ctx={
      state:mode==='running'||mode==='interrupted'?mode:'suspended',currentTime:0,
      resume(){
        attempts++
        if(attempts===1){
          if(mode==='throw')throw Error('gesture required')
          if(mode==='reject')return Promise.reject(Error('gesture required'))
        }
        this.state='running'
      },
      createBufferSource(){return {connect(){},disconnect(){},stop(){},start:(_,offset)=>starts.push(offset)}},
      createGain(){const gain={};levels.push(gain);return {gain,connect(){},disconnect(){}}},
      decodeAudioData(bytes,ok){ok({duration:30,numberOfChannels:1})},
      close(){closed=true}
    }
    const sdk={createWebAudioContext:()=>ctx,
      getFileSystemManager:()=>({readFile:({success})=>success({data:new ArrayBuffer(8)})})}
    const data={catalog:{loop:{kind:'AudioStreamWAV',file:'loop.wav'}}}
    const {session,emit,handlers}=await launchSpatial(t,{sdk,data,
      game:{dispatch(e){if(e.pressed)presses.push(ctx.state)}}})
    assert.equal(attempts,mode==='running'?0:1)
    session.host.audio.play('loop.wav',{loop:true,offset:0,gain:0,pan:0,pitch:1},()=>{})
    const touch={changedTouches:[{identifier:1,x:50,y:80}]}
    for(let n=0;n<2;n++){
      emit('TouchStart',touch)
      emit('TouchEnd',touch)
    }
    assert.deepEqual(presses,['running','running'])
    assert.equal(attempts,mode==='running'?0:['throw','reject'].includes(mode)?2:1)
    assert.deepEqual(starts,[0])
    ctx.currentTime=12
    emit('Hide')
    ctx.state='interrupted'
    emit('TouchStart',touch)
    assert.equal(ctx.state,'interrupted')
    ctx.currentTime=20
    emit('Show')
    assert.equal(ctx.state,'running')
    assert.deepEqual(starts,[0,12])
    assert.deepEqual(levels.map(x=>x.value),[0,0])
    session.dispose()
    assert.ok(closed)
    assert.equal(handlers.size,0)
  })
}
