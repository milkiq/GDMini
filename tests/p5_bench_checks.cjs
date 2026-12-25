'use strict'
const assert=require('node:assert/strict')
const {stage,modes,order,visible,total,perPage,pageCount,plan}=require('./p5_bench_workload.cjs')

function counts(name,first,layout='grouped'){
  const arm=modes[name]
  const images=arm.unculled?pageCount:stage.bands
  const quads=arm.unculled?total:visible
  const uploads=arm.evict||first?images:0
  return {drawCalls:arm.single||layout==='interleaved'?quads:images,vertices:6*quads,triangles:2*quads,
    uploads,textures:images,textureBytes:images*perPage}
}

function checkStats(actual,name,first,bufferBytes,layout){
  if(!modes[name].gl)return assert.equal(actual,null)
  assert.deepEqual(actual,{...counts(name,first,layout),bufferBytes},'unexpected draw or upload count: '+name)
  assert.ok(Number.isSafeInteger(bufferBytes)&&bufferBytes>=6*12*4)
}

function checkRow(row,name,i,proof,bufferBytes,layout){
  const arm=modes[name]
  const index=i%stage.events.length
  assert.equal(row.index,index)
  assert.equal(row.event,stage.events[index].name)
  assert.equal(row.commands,total)
  checkStats(row.stats,name,proof&&i===0,bufferBytes,layout)
  if(!proof)return assert.equal(row.counters,undefined,'timed calls must be unwrapped')
  if(!arm.gl)return assert.deepEqual(row.counters,{drawImage:total,fillRect:2})
  const s=row.stats
  assert.deepEqual(row.counters,{draws:s.drawCalls,vertices:s.vertices,writes:s.drawCalls,
    vertexBytes:s.vertices*12*4,reservedBytes:i?0:s.bufferBytes,
    uploads:s.uploads,uploadBytes:s.uploads*perPage,deletes:i&&arm.evict?s.textures:0},
    'WebGL counters disagree with observed driver operations: '+name)
}

function checkProof(record,name,layout='grouped'){
  const {env,init,firstStats,rows}=record
  assert.equal(env.layout,layout)
  assert.equal(env.width,stage.width);assert.equal(env.height,stage.height);assert.equal(env.dpr,1)
  assert.equal(env.type,modes[name].gl?'webgl2':'canvas2d')
  assert.equal(rows.length,stage.events.length)
  if(modes[name].gl){
    assert.ok(env.gpu&&env.version.startsWith('WebGL 2.0'))
    for(const k of ['alpha','antialias','preserveDrawingBuffer','depth','stencil'])assert.equal(env.attrs[k],false)
    assert.deepEqual(init,{draws:0,vertices:0,writes:0,vertexBytes:0,reservedBytes:0,uploads:1,uploadBytes:4,deletes:0})
  }else assert.deepEqual(init,{drawImage:0,fillRect:0})
  assert.deepEqual(rows[0].stats,firstStats)
  rows.forEach((r,i)=>checkRow(r,name,i,true,firstStats?.bufferBytes,layout))
}

const finite=x=>Number.isFinite(x)&&x>=0
function checkRun(record,job,proof){
  assert.deepEqual(record.job,job,'missing or reordered benchmark block')
  assert.deepEqual(record.env,proof.env,'different GL context or screen in timed run')
  assert.deepEqual(record.firstStats,proof.firstStats,'cold draw changed')
  assert.ok(finite(record.firstSubmit),'invalid first submission cost')
  assert.equal(record.rows.length,job.samples)
  for(const [i,r] of record.rows.entries()){
    checkRow(r,job.name,i,false,proof.firstStats?.bufferBytes,job.layout)
    assert.ok([r.submit,r.present,r.eviction,r.interval].every(finite)&&r.interval>0,'invalid clock')
    assert.ok(Math.abs(r.submit-r.present-r.eviction)<1e-6,'incorrect CPU cost')
    if(!modes[job.name].evict)assert.equal(r.eviction,0)
    if(job.path==='readback'){
      assert.ok([r.read,r.completed].every(finite)&&Math.abs(r.completed-r.read-r.submit)<1e-6,'invalid readback timing')
    }else assert.ok(!('read' in r||'completed' in r),'readback in ordinary RAF run')
  }
}

const round=x=>Math.round(x*10000)/10000
function distribution(samples){
  const values=[...samples].sort((a,b)=>a-b)
  assert.ok(values.length&&values.every(finite),'invalid distribution')
  const percentile=p=>{
    const k=(values.length-1)*p,a=Math.floor(k),r=k-a
    return round(values[a]+r*(values[Math.ceil(k)]-values[a]))
  }
  return {n:values.length,min:round(values[0]),p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:round(values.at(-1))}
}

function summarize(options,proof,runs){
  const jobs=plan(options.rounds,options.warmup,options.samples,options.layout)
  assert.equal(runs.length,jobs.length,'missing runs')
  assert.deepEqual(Object.keys(proof).sort(),[...order].sort(),'missing control')
  for(const name of order){
    checkProof(proof[name],name,options.layout)
    if(modes[name].gl)assert.deepEqual(proof[name].env,proof.webgl2.env)
  }
  jobs.forEach((job,i)=>checkRun(runs[i],job,proof[job.name]))
  const results={}
  for(const name of order){
    const {firstStats,rows}=proof[name]
    const steady=rows.at(-1)
    const metrics={}
    for(const [key,path] of Object.entries({submit:'submit',present:'submit',eviction:'submit',interval:'submit',
                                             completed:'readback',read:'readback'})){
      const blocks=runs.filter(r=>r.job.name===name&&r.job.path===path)
      const values=blocks.map(block=>block.rows.map(r=>r[key]))
      const events=Object.fromEntries(stage.events.map((e,i)=>[e.name,
        distribution(blocks.flatMap(block=>block.rows.filter(row=>row.index===i).map(row=>row[key])))]))
      metrics[key]={...distribution(values.flat()),events,blockMedians:values.map(v=>distribution(v).p50)}
    }
    metrics.initial=distribution(runs.filter(r=>r.job.name===name&&r.job.path==='submit').map(r=>r.firstSubmit))
    const gpu=firstStats?{
      calls:steady.stats.drawCalls,vertices:steady.stats.vertices,
      firstUploads:firstStats.uploads,steadyUploads:steady.stats.uploads,
      uploadBytes:steady.counters.uploadBytes,vertexTransferBytes:steady.counters.vertexBytes,
      images:firstStats.textures,textureBytes:firstStats.textureBytes,
      bufferBytes:firstStats.bufferBytes,whiteBytes:4,
      estimatedResidentBytes:firstStats.textureBytes+firstStats.bufferBytes+4
    }:null
    results[name]={metrics,gpu,canvasCalls:gpu?null:steady.counters}
  }
  const first=results.webgl2.gpu
  for(const name of order){
    const ratios={}
    for(const key of ['submit','completed']){
      const base=results.webgl2.metrics[key].blockMedians
      const current=results[name].metrics[key].blockMedians
      ratios[key]=base.every(v=>v>0)?distribution(current.map((v,i)=>v/base[i])):null
    }
    results[name].pairedMedianRatios=ratios
  }
  if(options.layout==='interleaved')assert.equal(first.calls,results.noBatch.gpu.calls)
  else assert.ok(first.calls<results.noBatch.gpu.calls)
  assert.ok(first.images<results.noCull.gpu.images&&
    first.steadyUploads<results.noCache.gpu.steadyUploads,'optimization control missing')
  return {results,rawDecodedImageBytes:pageCount*perPage,oneRGBA8Surface:stage.width*stage.height*4,
    runs:jobs.length,samples:jobs.length*options.samples,discardedWarmup:jobs.length*options.warmup}
}
module.exports={checkProof,checkRun,summarize,distribution,counts}
