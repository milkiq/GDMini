import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {buildSync} from 'esbuild'
import {fileURLToPath} from 'node:url'
import {Button,Label,ViewportMapping,WebGL2Renderer,setTextMeasurer} from '@gdmini/engine2d'
import {paintRun,shape} from '../dist/font.js'
import {canvasTarget} from '../hosts/canvas.mjs'
import defines from '../build/defines.cjs'

const font={size:16,units:1,height:23,ascent:18,dynamic:true,runs:{},pages:[],glyphs:{}}
const config={width:64,height:64,background:{v:[0,0,0,1]}}
const matrix=[1,0,0,1,0,0]
const chars=Array.from({length:513},(_,i)=>String.fromCodePoint(0x4e00+i))
function glyph(ch,size=16,stroke=0){
  const commands=[]
  paintRun(commands,matrix,font,shape(font,ch,size),0,0,[1,1,1,1],!!stroke,Infinity,size,stroke)
  return commands[0]
}

function surfaces(width){
  const measured=[],painted=[],drawn=[]
  const screen=new Proxy({drawImage(image){drawn.push(image.ch)}},{get:(o,k)=>o[k]??(()=>{})})
  function create(){
    const image={getContext:()=>ctx}
    const ctx={
      measureText(ch){measured.push(ch);return {width:width??Number(this.font.match(/(\d+)px/)[1])}},
      fillText(ch){image.ch=ch;painted.push(ch)},
      strokeText(ch){image.ch=ch;painted.push([ch,this.lineWidth])}
    }
    return image
  }
  return {measured,painted,drawn,create,canvas:{width:64,height:64,getContext:()=>screen}}
}

test('font jobs keep literals without output slots and scope case conversions to their package',()=>{
  execFileSync('python',['-B','-X','utf8','tests/p6_packages.py'],{cwd:new URL('../',import.meta.url),stdio:'pipe'})
})

test('host disposal in either order preserves other live measurers and restores the default',t=>{
  setTextMeasurer(()=>5)
  t.after(()=>setTextMeasurer(undefined))
  const open=width=>{
    const s=surfaces(width),host=canvasTarget(s.canvas,null,config,s.create)
    t.after(()=>host.dispose())
    return host
  }
  const measure=()=>shape(font,'X')[0]
  const a=open(11),b=open(13)
  assert.equal(measure(),13)
  b.dispose()
  assert.equal(measure(),11)
  const c=open(17)
  a.dispose()
  b.dispose()
  assert.equal(measure(),17)
  assert.throws(()=>canvasTarget({getContext:()=>null},null,config,surfaces(99).create),/unavailable/)
  assert.equal(measure(),17)
  c.dispose()
  assert.equal(measure(),5)
})

test('Label and Button use the same runtime size for layout and drawing, with strict diagnostics intact',t=>{
  const s=surfaces(),host=canvasTarget(s.canvas,null,config,s.create)
  t.after(()=>host.dispose())
  for(const node of [new Label(),new Button()]){
    node.gdmini_ui={font}
    node.text='A🙂'
    const margin=node instanceof Button?8:0
    assert.equal(node.get_minimum_size().x,32+margin)
    node.add_theme_font_size_override('font_size',24)
    assert.equal(node.get_minimum_size().x,48+margin)
    assert.equal(node.get_minimum_size().y,35+margin)
    const out=[]
    node.drawCommands(matrix,out)
    const images=out.filter(c=>c.kind==='image')
    assert.equal(images.length,2)
    assert.ok(images.every(c=>c.texture.asset.startsWith('\0g:24:')))
    node.gdmini_ui={font:{...font,dynamic:false}}
    assert.throws(()=>node.get_minimum_size(),/Unbaked UI text A🙂 .*gdmini\/ui_text/)
  }
})

test('Canvas2D evicts cold widths and glyphs, including large and outlined surfaces',t=>{
  const s=surfaces(),host=canvasTarget(s.canvas,null,config,s.create)
  t.after(()=>host.dispose())
  const order=[...chars.slice(0,512),chars[0],chars[512],chars[0],chars[1]]
  host.present(order.map(ch=>glyph(ch)))
  assert.deepEqual(s.drawn,order)
  assert.deepEqual(s.measured,[...chars,chars[1]])
  assert.deepEqual(s.painted,[...chars,chars[1]])
  host.present([glyph('文',700),glyph('字',700),glyph('文',700),glyph('文',700,2)])
  assert.deepEqual(s.painted.slice(-4),['文','字','文',['文',2]])
  const huge=glyph('大',900)
  host.present([huge])
  host.present([huge])
  assert.deepEqual(s.painted.slice(-2),['大','大'])
})

// Track actual handles so a batch referencing an already evicted texture fails.
function graphics(){
  const live=new Set(),drawn=[]
  let bound
  const handle=()=>({})
  const gl=new Proxy({
    createProgram:handle,createBuffer:handle,createShader:handle,createVertexArray:handle,
    getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:handle,getParameter:()=>4096,
    createTexture(){const id={};live.add(id);return id},
    bindTexture(_,id){assert.ok(live.has(id));bound=id},
    texImage2D(...args){if(args.length===6)bound.ch=args[5].ch},
    deleteTexture(id){assert.ok(live.delete(id),'double delete')},
    drawArrays(){assert.ok(live.has(bound));drawn.push(bound.ch)}
  },{get:(o,k)=>o[k]??(/^[A-Z_0-9]+$/.test(k)?k:()=>{})})
  return {live,drawn,gl}
}

function bundleHost(renderer,fonts){
  const home=fileURLToPath(new URL('../',import.meta.url))
  const plan={features:fonts?[{id:'fonts'},{id:'tint'}]:[],actions:{}}
  return buildSync({stdin:{resolveDir:home,contents:"export {canvasTarget} from './hosts/canvas.mjs'"},
    bundle:true,format:'esm',platform:'neutral',write:false,minify:true,metafile:true,
    define:defines(home,plan,'browser',renderer)})
}

test('a host without fonts omits glyph surfaces and the unused renderer',()=>{
  for(const renderer of ['canvas2d','webgl2']){
    const bundle=bundleHost(renderer,false)
    const inputs=Object.values(bundle.metafile.outputs)[0].inputs
    assert.equal(!!inputs['dist/webgl.js']?.bytesInOutput,renderer==='webgl2')
    assert.equal(!!inputs['dist/raster.js']?.bytesInOutput,renderer==='canvas2d')
    assert.ok(!inputs['dist/font.js']?.bytesInOutput)
    assert.doesNotMatch(bundle.outputFiles[0].text,/Dynamic font requires|PingFang/)
  }
})

test('WebGL without packages reuploads evicted glyphs and flushes before deleting queued textures',async t=>{
  const bundle=bundleHost('webgl2',true)
  const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const s=surfaces(),{live,drawn,gl}=graphics()
  const host=api.canvasTarget({...s.canvas,getContext:()=>gl},null,config,s.create)
  t.after(()=>host.dispose())
  const order=[...chars.slice(0,512),chars[0],chars[512],chars[0],chars[1]]
  host.present(order.map(ch=>glyph(ch)))
  assert.deepEqual(drawn,order)
  assert.deepEqual(s.painted,[...chars,chars[1]])
  assert.equal(live.size,513) // 512 glyphs and the renderer's white texture
  host.present([glyph('文',700),glyph('字',700),glyph('文',700)])
  assert.equal(live.size,2)
  assert.deepEqual(drawn.slice(-3),['文','字','文'])
  host.present([glyph('大',900)])
  assert.equal(live.size,1)
  host.present([glyph(chars[0])])
  assert.equal(drawn.at(-1),chars[0])
  host.dispose()
  assert.equal(live.size,0)
})

test('glyph eviction keeps atlas residency and WebGL byte accounting across release and context loss',()=>{
  const {gl,live}=graphics()
  const view=new ViewportMapping(64,64,64,64)
  const renderer=new WebGL2Renderer(gl,key=>key==='atlas'?{width:2,height:3}:{width:800,height:800},config.background.v)
  const a=glyph('A'),b=glyph('B')
  renderer.preloadTexture('atlas')
  renderer.preloadTexture(a.texture.asset)
  renderer.present(view,[a,b,a])
  assert.equal(renderer.stats.uploads,2)
  assert.equal(renderer.stats.textures,2)
  assert.equal(renderer.stats.textureBytes,4*(6+800*800))
  renderer.releaseTexture(a.texture.asset)
  assert.equal(renderer.stats.textureBytes,24)
  renderer.present(view,[a])
  renderer.contextLost()
  assert.equal(renderer.stats.textureBytes,0)
  assert.equal(renderer.stats.textures,0)
  live.clear()
  renderer.contextRestored()
  renderer.present(view,[a])
  assert.equal(renderer.stats.uploads,1)
  renderer.dispose()
  assert.equal(live.size,0)
})
