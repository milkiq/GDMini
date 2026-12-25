import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const work=resolve(process.argv[2])
const {Color,colorFromValue}=await import(pathToFileURL(resolve('dist/index.js')))
const sample=new Color(.2,.45,.9,.15)
assert.deepEqual(colorFromValue(sample),sample)
assert.notEqual(colorFromValue(sample),sample)
assert.deepEqual(colorFromValue(sample,.75),new Color(.2,.45,.9,.75))
assert.deepEqual(colorFromValue('red'),new Color(1,0,0,1))
assert.deepEqual(colorFromValue('#1ad1',1.5),new Color(1/15,10/15,13/15,1.5))
assert.deepEqual(colorFromValue('not a color'),new Color())
assert.deepEqual(colorFromValue('invalid',-.5),new Color(0,0,0,-.5))
for(const args of [[],[3],[{}],['red','a'],[sample,NaN],[sample,null],[sample,.2,0]])
  assert.throws(()=>colorFromValue(...args),TypeError)
const methods=['hsv','ok_hsl','rgbe9995','string'],api={}
const license=readFileSync('build/OkColor-MIT.txt','utf8').trim().replaceAll('\r\n','\n')
assert.ok(readFileSync('dist/color-static.js','utf8').replaceAll('\r\n','\n').includes(license))
for(const method of [...methods,null]){
  const folder=resolve(work,method??'none')
  mkdirSync(resolve(folder,'report'),{recursive:true})
  const spec={features:method?[{id:'color_'+method}]:[],actions:{}}
  writeFileSync(resolve(folder,'report/linked.json'),JSON.stringify(spec))
  writeFileSync(resolve(folder,'report/generated.mjs'),
    'export {Color'+(method?',color_from_'+method:'')+'} from "@gdmini/engine2d"')
  execFileSync(process.execPath,['build/pack.mjs',folder,'module'])
  const path=resolve(folder,'payload/game.mjs'),text=readFileSync(path,'utf8').replaceAll('\r\n','\n')
  const sizes=JSON.parse(readFileSync(resolve(folder,'report/modules.json'),'utf8'))
  assert.equal(!!sizes['dist/color-static.js'],!!method)
  assert.equal(text.includes('ALICEBLUE'),method==='string')
  assert.equal(text.includes(license),method==='ok_hsl')
  assert.equal(text.includes('4.0767416621'),method==='ok_hsl')
  for(const name of methods)assert.equal(text.includes('color_from_'+name),method===name)
  if(method)api[method]=await import(pathToFileURL(path))
}
const cases=JSON.parse(readFileSync(resolve(work,'oracle/cases.json'),'utf8'))
const binary=readFileSync(resolve(work,'oracle/colors.bin'))
assert.equal(binary.length,cases.length*16)
const reports=Object.fromEntries(methods.map(key=>[key,{count:0,max:0,bytes:0}]))
const fallback=new api.string.Color(-.125,1.25,.375,.45)
const channel=x=>Math.round(255*Math.max(0,Math.min(1,x)))
for(const [i,[method,...args]] of cases.entries()){
  if(method==='string')args.push(fallback)
  const color=api[method]['color_from_'+method](...args),report=reports[method]
  report.count++
  for(const [k,actual] of [color.r,color.g,color.b,color.a].entries()){
    const expected=binary.readFloatLE(16*i+4*k),delta=Math.abs(actual-expected)
    assert.ok(Number.isFinite(delta),JSON.stringify({method,args,actual,expected}))
    report.bytes=Math.max(report.bytes,Math.abs(channel(actual)-channel(expected)))
    if(delta>report.max)Object.assign(report,{max:delta,worst:{args,k,actual,expected}})
  }
}
console.log(JSON.stringify(reports))
for(const method of methods){
  const {max,bytes}=reports[method]
  assert.ok(max<=(method==='ok_hsl'?1e-5:0),method+' max float difference '+max)
  assert.ok(bytes<=(method==='ok_hsl'?1:0),method+' max byte difference '+bytes)
}
for(const method of ['hsv','ok_hsl']){
  const fn=api[method]['color_from_'+method]
  for(const args of [[0,0],[1,2,3,4,5],['1',.5,1],[.5,false,1],[null,.5,.5],[1,Infinity,.5],[1,.5,NaN]])
    assert.throws(()=>fn(...args),TypeError)
}
for(const value of ['17',NaN,3.4,2**53,null])assert.throws(()=>api.rgbe9995.color_from_rgbe9995(value),TypeError)
for(const args of [['x'],[true,fallback],['red',null],['red',{}]])assert.throws(()=>api.string.color_from_string(...args),TypeError)
