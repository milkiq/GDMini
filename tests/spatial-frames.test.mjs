import assert from 'node:assert/strict'
import test from 'node:test'
import {launchSpatial} from './spatial-host-fixture.mjs'

test('synchronous RAF crosses a cancellable task boundary on every frame',async t=>{
  const queue=new Map()
  let depth=0,peak=0,id=0,steps=0
  t.mock.method(globalThis,'setTimeout',fn=>{queue.set(++id,fn);return id})
  t.mock.method(globalThis,'clearTimeout',key=>queue.delete(key))
  const {session,emit}=await launchSpatial(t,{game:{step(){steps++}},raf(fn){
    if(++depth>2)throw Error('recursive frame registration')
    peak=Math.max(peak,depth)
    try{fn(steps*16)}finally{depth--}
    return 1
  }})
  for(let n=0;n<500;n++){
    assert.equal(steps,n)
    assert.equal(queue.size,1)
    const [key,run]=queue.entries().next().value
    queue.delete(key)
    run()
  }
  assert.equal(peak,1)
  const stale=[...queue.values()][0]
  emit('Hide')
  assert.equal(queue.size,0)
  emit('Show')
  stale()
  assert.equal(steps,500)
  assert.equal(queue.size,1)
  session.dispose()
  assert.equal(queue.size,0)
})

test('asynchronous RAF steps directly and ignores late callbacks without cancellation',async t=>{
  const queue=[]
  let steps=0
  const {session,emit}=await launchSpatial(t,{game:{step(){steps++}},raf:fn=>queue.push(fn)})
  emit('Hide')
  emit('Show')
  queue.shift()(1)
  assert.equal(steps,0)
  queue.shift()(2)
  assert.equal(steps,1)
  session.dispose()
  queue.shift()(3)
  assert.equal(steps,1)
})
