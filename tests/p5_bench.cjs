'use strict'
// Browser benchmark for the actual emitted renderers. Never patches the SDK on disk.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const zlib=require('node:zlib')
const {parseArgs}=require('node:util')
const report=require('./p5_bench_report.cjs')
const {stage,modes,order,visible,total,pageCount,digest,atlas,png,oracle,plan,variant}=require('./p5_bench_workload.cjs')
const {checkProof,checkRun,summarize}=require('./p5_bench_checks.cjs')
const home=path.resolve(__dirname,'..')
const origin='https://gdmini.test'
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n')
const expected=stage.events.map(event=>oracle(event))
const wrong=oracle(stage.events[0],true)
const last=expected.length-1
const audit=['p5_bench.cjs','p5_bench_workload.cjs','p5_bench_checks.cjs','p5_bench_report.cjs']
const units=['webgl','raster','viewport','coverage']

function options(values){
  const layout=values.interleaved?'interleaved':'grouped'
  if(values.quick)return {rounds:1,warmup:4,samples:4,scope:'smoke',layout}
  const result={rounds:Number(values.rounds??6),warmup:Number(values.warmup??8),samples:Number(values.samples??12)}
  for(const [k,v] of Object.entries(result)){
    assert.ok(Number.isSafeInteger(v)&&v>0&&v<=512,'Invalid '+k)
    if(k!=='rounds')assert.equal(v%stage.events.length,0,k+' must cover full event cycles')
  }
  assert.ok(result.rounds<=24,'Too many rounds')
  result.scope=result.rounds%order.length===0&&result.samples>=12&&result.warmup>=8?'balanced':'diagnostic'
  result.layout=layout
  return result
}

async function bundle(name,mode){
  const {build}=require('esbuild')
  let visits=0
  const source=fs.readFileSync(path.join(home,'dist/webgl.js'),'utf8')
  const derived=variant(source,mode)
  const result=await build({
    entryPoints:['tests/p5_bench_page.mjs'],absWorkingDir:home,target:'es2020',format:'iife',
    platform:'neutral',bundle:true,metafile:true,treeShaking:true,write:false,minify:true,
    define:{BENCH_GL:JSON.stringify(mode.gl),GDMINI_MATERIALS:'false'},
    plugins:[{name:'test-only-controls',setup(es){
      es.onLoad({filter:/[\\/]dist[\\/]webgl\.js$/},args=>{
        assert.equal(path.resolve(args.path),path.join(home,'dist/webgl.js'))
        visits++
        return {contents:derived,loader:'js'}
      })
    }}]
  })
  assert.equal(visits,1,'unexpected GL module count')
  const inputs=Object.values(result.metafile.outputs)[0].inputs
  const used=key=>(inputs[key]?.bytesInOutput??0)>0
  assert.ok(used('dist/viewport.js')&&used('dist/webgl.js')===mode.gl&&used('dist/raster.js')!==mode.gl,
    'expected one production backend: '+name)
  const binary=Buffer.from(result.outputFiles[0].contents)
  return {binary,info:{bundle:digest(binary),source:digest(source),controlSource:digest(derived),
                        bytes:binary.length,modules:inputs}}
}

function verifyImage(bytes,index,where){
  const ref=index===-1?wrong:expected[index]
  assert.ok(ref&&ref.length===bytes.length,'unexpected dimensions '+where)
  if(ref.equals(bytes))return
  let changed=0,first
  for(let i=0;i<bytes.length;i+=4){
    if(bytes.readUInt32LE(i)===ref.readUInt32LE(i))continue
    changed++
    first??={x:i/4%stage.width,y:Math.floor(i/4/stage.width),got:[...bytes.subarray(i,i+4)],want:[...ref.subarray(i,i+4)]}
  }
  throw Error(JSON.stringify({where,index,changed,first}))
}

async function execute(browser,binary,assets,job,out){
  const {name}=job
  const page=await browser.newPage({viewport:{width:stage.width,height:stage.height},deviceScaleFactor:1,serviceWorkers:'block'})
  const errors=[],loaded=[]
  page.setDefaultTimeout(60000)
  page.on('pageerror',error=>errors.push(String(error)))
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      const reject=()=>{errors.push('unexpected URL '+url.href);return route.abort()}
      if(url.origin!==origin)return reject()
      loaded.push(key)
      if(key==='index.html')return route.fulfill({contentType:'text/html',headers:{
        'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'},
        body:'<!doctype html><style>body{margin:0}canvas{display:block}</style><canvas></canvas><script src="app.js"></script>'})
      if(key==='app.js')return route.fulfill({contentType:'text/javascript',body:binary})
      if(!assets.has(key))return reject()
      return route.fulfill({contentType:'image/png',body:assets.get(key)})
    })
    await page.goto(origin+'/index.html')
    const result=await page.evaluate(([stage,mode,job])=>window.runBench(stage,mode,job),[stage,modes[name],job])
    assert.deepEqual(errors,[])
    assert.deepEqual(loaded.sort(),['index.html','app.js',...assets.keys()].sort())
    const proof=job.path==='proof'
    assert.deepEqual(result.shots.map(s=>s.index),proof?[...expected.keys(),-1]:[last])
    result.witness=[]
    for(const shot of result.shots){
      const bytes=Buffer.from(shot.data,'base64')
      const label=shot.index<0?'one-column-fault':stage.events[shot.index].name
      const file=path.join(out,'images',name+'-'+label+'.rgba.gz')
      if(proof)fs.writeFileSync(file,zlib.gzipSync(bytes))
      verifyImage(bytes,shot.index,name+' '+job.path)
      result.witness.push({index:shot.index,hash:digest(bytes)})
    }
    delete result.shots
    return result
  }finally{await page.close()}
}

function sources(){
  const files=[...units.flatMap(key=>['dist/'+key+'.js','engine/'+key+'.ts']),
    'tests/p5_bench_report.cjs',
    'tests/p5_bench.cjs','tests/p5_bench_workload.cjs','tests/p5_bench_checks.cjs','tests/p5_bench_page.mjs']
  return Object.fromEntries(files.map(k=>[k,digest(fs.readFileSync(path.join(home,k)))]))
}

function verifyCompiled(){
  const ts=require('typescript')
  for(const unit of units){
    const fileName=path.join(home,'engine',unit+'.ts')
    const js=ts.transpileModule(fs.readFileSync(fileName,'utf8'),{fileName,compilerOptions:{
      target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ES2020,useDefineForClassFields:true,
      newLine:ts.NewLineKind.LineFeed}}).outputText
    assert.ok(fs.readFileSync(path.join(home,'dist',unit+'.js'),'utf8').replaceAll('\r\n','\n')===js,
      'Run the SDK build before measuring '+unit)
  }
}

function verify(out,record){
  assert.equal(record.schema,1)
  const {options:cfg,proof,runs,bundles}=record
  assert.deepEqual(cfg,options({...cfg,quick:cfg.scope==='smoke',interleaved:cfg.layout==='interleaved'}))
  assert.deepEqual(record.stage,stage)
  assert.deepEqual(record.modes,modes)
  assert.equal(record.metadata.gpu,proof.webgl2.env.gpu)
  assert.equal(record.metadata.crossOriginIsolated,proof.webgl2.env.isolated)
  const renderer=fs.readFileSync(path.join(out,'runtime/webgl.js'),'utf8')
  for(const file of audit)assert.equal(digest(fs.readFileSync(path.join(out,'audit',file))),record.sources['tests/'+file])
  for(const unit of units){
    const bytes=fs.readFileSync(path.join(out,'runtime',unit+'.js'))
    assert.equal(digest(bytes),record.sources['dist/'+unit+'.js'])
  }
  for(const [i,event] of stage.events.entries()){
    // Recompression is not stable across zlib versions. Verify the archived PNG
    // and compare the uncompressed scanlines to the freshly evaluated oracle.
    const bytes=fs.readFileSync(path.join(out,'images',event.name+'.png'))
    assert.equal(digest(bytes),record.references[event.name])
    const scan=buf=>zlib.inflateSync(buf.subarray(41,41+buf.readUInt32BE(33)))
    const ref=png(stage.width,stage.height,expected[i])
    assert.ok(ref.subarray(0,33).equals(bytes.subarray(0,33))&&scan(ref).equals(scan(bytes)),'CPU reference changed')
  }
  assert.equal(bundles.webgl2.bundle,bundles.noCache.bundle,'eviction rerun must use the shipping renderer')
  assert.equal(bundles.webgl2.source,record.sources['dist/webgl.js'])
  assert.equal(bundles.webgl2.source,bundles.webgl2.controlSource)
  assert.equal(new Set(order.filter(k=>modes[k].gl).map(k=>bundles[k].controlSource)).size,4)
  for(const name of order){
    assert.equal(digest(variant(renderer,modes[name])),bundles[name].controlSource)
    const binary=fs.readFileSync(path.join(out,'bundles',name+'.js'))
    assert.equal(digest(binary),bundles[name].bundle)
    assert.equal(binary.length,bundles[name].bytes)
    assert.equal(bundles[name].source,bundles.webgl2.source)
    assert.deepEqual(proof[name].witness.map(s=>s.index),[...expected.keys(),-1])
    for(const {index,hash} of proof[name].witness){
      const label=index<0?'one-column-fault':stage.events[index].name
      const bytes=zlib.gunzipSync(fs.readFileSync(path.join(out,'images',name+'-'+label+'.rgba.gz')))
      assert.equal(digest(bytes),hash)
      verifyImage(bytes,index,name)
    }
  }
  for(const run of runs)assert.deepEqual(run.witness,[{index:last,hash:digest(expected[last])}])
  const stats=summarize(cfg,proof,runs)
  return {schema:1,passed:true,scope:cfg.scope,options:cfg,metadata:record.metadata,
          dimensions:[stage.width,stage.height],commands:total,visible,hidden:total-visible,
          pixelChecks:expected.length*order.length,faultChecks:order.length,lastFrameChecks:runs.length,
          units:'ms',...stats}
}

async function run(out,cfg){
  assert.equal(fs.existsSync(out),false,'Output must be a fresh directory')
  verifyCompiled()
  fs.mkdirSync(out,{recursive:true})
  for(const dir of ['bundles','images','runtime','audit'])fs.mkdirSync(path.join(out,dir))
  const source=sources()
  for(const file of audit)fs.copyFileSync(path.join(__dirname,file),path.join(out,'audit',file))
  for(const unit of units){
    fs.copyFileSync(path.join(home,'dist',unit+'.js'),path.join(out,'runtime',unit+'.js'))
  }
  fs.copyFileSync(path.join(home,'Godot-MIT.txt'),path.join(out,'runtime/Godot-MIT.txt'))
  const packages={},bundles={},proof={},runs=[]
  for(const name of order){
    const {info,binary}=await bundle(name,modes[name])
    packages[name]=binary
    bundles[name]=info
    fs.writeFileSync(path.join(out,'bundles',name+'.js'),binary)
  }
  assert.equal(new Set(expected.map(digest)).size,expected.length,'event oracle lacks visual differences')
  assert.ok(!wrong.equals(expected[0]),'fault control must differ')
  const references={}
  for(const [i,frame] of expected.entries()){
    const data=png(stage.width,stage.height,frame)
    references[stage.events[i].name]=digest(data)
    fs.writeFileSync(path.join(out,'images',stage.events[i].name+'.png'),data)
  }
  const assets=new Map(Array.from({length:pageCount},(_,i)=>['atlas-'+i+'.png',atlas(i)]))
  const browser=await require('../compat/p5_browser.cjs').launch()
  const metadata={timestamp:new Date().toISOString(),browser:browser.version(),node:process.version,
     platform:os.platform(),release:os.release(),arch:process.arch,cpu:os.cpus()[0]?.model,logicalCPUs:os.cpus().length}
  const record={schema:1,metadata,stage,modes,options:cfg,sources:source,bundles,references,proof,runs}
  try{
    for(const name of order){
      const result=await execute(browser,packages[name],assets,{name,path:'proof',layout:cfg.layout},out)
      checkProof(result,name,cfg.layout)
      proof[name]=result
      console.log('PROOF',name,result.rows.at(-1).stats?.drawCalls??result.rows.at(-1).counters.drawImage)
    }
    metadata.gpu=proof.webgl2.env.gpu
    metadata.crossOriginIsolated=proof.webgl2.env.isolated
    const jobs=plan(cfg.rounds,cfg.warmup,cfg.samples,cfg.layout)
    for(const job of jobs){
      const result={job,...await execute(browser,packages[job.name],assets,job,out)}
      checkRun(result,job,proof[job.name])
      runs.push(result)
      if(runs.length%order.length===0)console.log('TIMED',runs.length+'/'+jobs.length,job.path)
    }
    assert.deepEqual(sources(),source,'SDK changed during run')
  }finally{
    await browser.close()
    save(path.join(out,'raw.json'),record)
  }
  const summary=verify(out,record)
  save(path.join(out,'summary.json'),summary)
  for(const [file,contents] of Object.entries(report(summary)))fs.writeFileSync(path.join(out,file),contents)
  console.log('PASS',cfg.scope,summary.samples,'timed samples,',summary.pixelChecks,'pixel checks,',
    summary.faultChecks,'negative controls,',summary.lastFrameChecks,'timing witnesses')
}

async function main(){
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    quick:{type:'boolean'},rounds:{type:'string'},samples:{type:'string'},warmup:{type:'string'},
    interleaved:{type:'boolean'},recheck:{type:'boolean'}}})
  assert.equal(positionals.length,1,'Usage: node tests/p5_bench.cjs <out> [--interleaved] [--quick | --recheck]')
  if(values.recheck)assert.equal(Object.keys(values).length,1,'Recheck only accepts the report folder')
  if(values.quick)assert.ok(!['warmup','samples','rounds'].some(k=>k in values),'Quick mode uses a fixed plan')
  const out=path.resolve(positionals[0])
  if(values.recheck){
    const summary=verify(out,read(path.join(out,'raw.json')))
    assert.deepEqual(summary,read(path.join(out,'summary.json')),'summary changed')
    for(const [file,contents] of Object.entries(report(summary)))assert.ok(fs.readFileSync(path.join(out,file),'utf8')===contents,'report changed: '+file)
    console.log('PASS offline recheck',summary.scope,summary.samples)
  }else await run(out,options(values))
}
module.exports={verify,options,verifyImage}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1})
