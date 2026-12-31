// Exercise both generated programs on WebGL 2 without needing a Recorder.
const assert=require('node:assert/strict')
const {buildSync}=require('esbuild')
const {chromium}=require(process.env.PW_CORE||'playwright-core')

async function run(){
  const {outputFiles}=buildSync({bundle:true,write:false,globalName:'runtime',stdin:{
    resolveDir:process.cwd(),
    contents:"export {Device} from './dist/spatial/gpu.js'; export {shaderSource} from './dist/spatial/shader.js'"
  }})
  const browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader'],
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
  try{
    const page=await browser.newPage()
    await page.addScriptTag({content:outputFiles[0].text})
    const colors=await page.evaluate(()=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=8
      const gl=canvas.getContext('webgl2'),device=new runtime.Device(gl)
      const model=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
      const frame={width:8,height:8,viewport:[0,0,8,8],projection:model,time:0}
      const surface={0:[-1,-1,0,3,-1,0,-1,3,0]}
      device.begin()
      const pixels=[]
      for(const code of [
        'shader_type spatial; render_mode unshaded, fog_disabled; void fragment(){ALBEDO=OUTPUT_IS_SRGB?vec3(0.5):vec3(0.21404114);}',
        'shader_type canvas_item; void fragment(){COLOR=vec4(OUTPUT_IS_SRGB?vec3(0.5):vec3(0.21404114),1.0);}'
      ]){
        gl.clear(gl.COLOR_BUFFER_BIT)
        device.draw(frame,{surface,model,shader:runtime.shaderSource(code)})
        const rgba=new Uint8Array(4)
        gl.readPixels(4,4,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        pixels.push([...rgba,gl.getError()])
      }
      device.finish(true)
      return pixels
    })
    for(const rgba of colors){
      assert.ok(rgba.slice(0,3).every(n=>Math.abs(n-128)<=1),JSON.stringify(colors))
      assert.deepEqual(rgba.slice(3),[255,0])
    }
    console.log('PASS spatial and canvas mid-gray',colors)
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
