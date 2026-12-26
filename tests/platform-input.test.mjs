import test from 'node:test'
import assert from 'node:assert/strict'
import {DisplayServer,OS,Viewport2D} from '@gdmini/engine2d'
import {host} from '../hosts/browser.mjs'
import {miniHost} from '../hosts/mini.mjs'

const config={width:160,height:120,background:{v:[0,0,0,1]},aspect:'keep'}
const canvas=()=>({width:0,height:0,getContext:()=>({}),
  getBoundingClientRect:()=>({width:320,height:240})})

function capabilities(target){
  // Use the same mapping that generated scripts receive during construction.
  const display=target.mapping(),os=new OS(display.platformFeatures)
  const server=new DisplayServer(new Viewport2D(160,120,'linear',false,display))
  return [os.has_feature('web'),os.get_name(),server.is_touchscreen_available()]
}

test('browser mapping exposes Web and actual touch capability, including after resize',t=>{
  t.after(()=>{delete globalThis.window;delete globalThis.document;delete globalThis.GDMINI_IMAGES})
  globalThis.GDMINI_IMAGES=null
  for(const maxTouchPoints of [1,20,0,undefined]){
    const surface=canvas()
    globalThis.document={querySelector:()=>surface}
    globalThis.window={navigator:{maxTouchPoints},addEventListener(){}}
    const target=host(config),expected=[true,'Web',maxTouchPoints>0]
    assert.deepEqual(capabilities(target),expected)
    surface.width*=2
    assert.deepEqual(capabilities(target),expected)
    target.dispose()
  }
})

test('mini-game platform tags and touch support remain independent of the browser',()=>{
  for(const [platform,name] of [['android','Android'],['ios','iOS'],['devtools','MiniGame']]){
    const target=miniHost(config,{createCanvas:canvas,
      getSystemInfoSync:()=>({platform,windowWidth:320,windowHeight:240})})
    assert.deepEqual(capabilities(target),[false,name,true])
    assert.ok(new OS(target.mapping().platformFeatures).has_feature('mobile'))
    target.dispose()
  }
})
