'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {stage,modes,order,plan,total,perPage,oracle,variant}=require('./p5_bench_workload.cjs')
const {counts,checkProof,checkRun,distribution,summarize}=require('./p5_bench_checks.cjs')
const {options,verifyImage}=require('./p5_bench.cjs')

function fixture(name){
  const arm=modes[name],gl=arm.gl
  const env={width:stage.width,height:stage.height,dpr:1,layout:'grouped',type:gl?'webgl2':'canvas2d',
    attrs:{alpha:false,antialias:false,preserveDrawingBuffer:false,depth:false,stencil:false},
    version:gl?'WebGL 2.0 (test)':null,gpu:gl?'test':null}
  const init=gl?{draws:0,vertices:0,writes:0,vertexBytes:0,reservedBytes:0,uploads:1,uploadBytes:4,deletes:0}:
    {fillRect:0,drawImage:0}
  const rows=stage.events.map(({name:event},index)=>{
    const stats=gl?{...counts(name,index===0),bufferBytes:arm.single?9216:294912}:null
    const counters=gl?{draws:stats.drawCalls,vertices:stats.vertices,writes:stats.drawCalls,
      vertexBytes:stats.vertices*48,reservedBytes:index?0:stats.bufferBytes,uploads:stats.uploads,
      uploadBytes:stats.uploads*perPage,deletes:index&&arm.evict?stats.textures:0}:
      {drawImage:total,fillRect:2}
    return {index,event,commands:total,stats,counters}
  })
  return {env,firstStats:{...rows[0].stats},init,rows,...(!gl&&{firstStats:null})}
}

function mockRun(job,record){
  const rows=record.rows.map(({index,event,commands})=>({index,event,commands,stats:record.rows.at(-1).stats,
    submit:1,present:.9,eviction:.1,interval:16,
    ...(job.path==='readback'&&{read:2,completed:3})}))
  if(!modes[job.name].evict)for(const row of rows){row.eviction=0;row.present=1}
  return {job,env:record.env,firstStats:record.firstStats,firstSubmit:3,rows}
}

test('the six-round plan covers each arm in every position, per measurement path',()=>{
  const jobs=plan(6,8,12)
  for(const path of ['submit','readback']){
    const group=jobs.filter(job=>job.path===path)
    for(let i=0;i<order.length;i++){
      assert.deepEqual(group.filter((_,k)=>k%order.length===i).map(j=>j.name).sort(),[...order].sort())
    }
  }
  assert.equal(options({}).scope,'balanced')
  assert.equal(options({quick:true}).scope,'smoke')
  assert.equal(options({interleaved:true}).layout,'interleaved')
  assert.equal(counts('webgl2',false,'interleaved').drawCalls,counts('noBatch',false).drawCalls)
  assert.equal(counts('noCull',false,'interleaved').drawCalls,total)
  assert.equal(options({rounds:'2'}).scope,'diagnostic')
  assert.throws(()=>options({samples:7}))
  assert.throws(()=>options({warmup:0}))
})

test('single-quad and visibility controls target one known backend expression each',()=>{
  const src=fs.readFileSync(path.join(__dirname,'../dist/webgl.js'),'utf8')
  assert.equal(variant(src,modes.webgl2),src)
  assert.equal(variant(src,modes.noCache),src)
  assert.equal(variant(variant(src,modes.noBatch),modes.noCull),variant(src,modes.allOff))
  assert.throws(()=>variant(src+src,modes.noBatch),/Renderer changed/)
  assert.throws(()=>variant('no such condition',modes.noCull),/Renderer changed/)
})

test('pixel gate rejects a one-column bleed, swapped states and empty captures',()=>{
  const start=oracle(stage.events[0])
  const bleed=oracle(stage.events[0],true)
  verifyImage(start,0,'start')
  verifyImage(bleed,-1,'fault')
  assert.throws(()=>verifyImage(bleed,0,'start'),/"changed":8/)
  assert.throws(()=>verifyImage(start,1,'pan'))
  assert.throws(()=>verifyImage(start,-1,'fault'))
  assert.throws(()=>verifyImage(Buffer.alloc(8),0,'truncated'))
})

test('proof gate catches hidden uploads, fallback, omitted commands and byte-count drift',()=>{
  for(const name of order)checkProof(fixture(name),name)
  for(const mutate of [
    r=>r.env.type='canvas2d',
    r=>r.env.attrs.preserveDrawingBuffer=true,
    r=>r.rows[1].stats.uploads++,
    r=>r.rows[1].counters.draws--,
    r=>r.rows[2].counters.vertexBytes--,
    r=>r.rows[3].stats.textureBytes++,
    r=>r.rows[3].commands--,
    r=>r.rows.pop()
  ]){
    const r=fixture('webgl2')
    mutate(r)
    assert.throws(()=>checkProof(r,'webgl2'))
  }
  const canvas=fixture('canvas2d')
  canvas.rows[2].counters.drawImage--
  assert.throws(()=>checkProof(canvas,'canvas2d'))
})

test('submission and full readback samples cannot be swapped, dropped or silently timed with wrappers',()=>{
  const cfg=options({quick:true})
  const proof=Object.fromEntries(order.map(k=>[k,fixture(k)]))
  const jobs=plan(cfg.rounds,cfg.warmup,cfg.samples)
  const samples=jobs.map(job=>mockRun(job,proof[job.name]))
  const summary=summarize(cfg,proof,samples)
  assert.equal(summary.samples,48)
  assert.equal(summary.results.webgl2.metrics.completed.p95,3)
  assert.equal(summary.results.webgl2.metrics.submit.p95,1)
  assert.throws(()=>summarize(cfg,proof,samples.slice(1)))
  for(const mutate of [
    r=>r.rows[1].read=1,
    r=>r.rows[0].counters={},
    r=>r.rows[2].submit=NaN,
    r=>r.rows[3].interval=0,
    r=>r.rows.reverse(),
    r=>r.rows.pop()
  ]){
    const changed=structuredClone(samples[0])
    mutate(changed)
    assert.throws(()=>checkRun(changed,jobs[0],proof.webgl2))
  }
  assert.deepEqual(distribution([3,2,1,4]),{n:4,min:1,p50:2.5,p95:3.85,p99:3.97,max:4})
})
