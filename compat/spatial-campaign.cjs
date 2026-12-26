// Optional graphics coverage for the actual Knotlings browser archive.
// Each level gets fresh scripts, state and resource caches. Share the host's
// already decoded files and WebGL context, as a long-running session would.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')

async function shaders(page){
  const {shaderSource}=await import('../dist/spatial/shader.js')
  const source=await page.evaluate(()=>Object.entries(__gdmini.game.project.catalog)
    .filter(([,spec])=>spec.kind==='Shader').map(([name,spec])=>[name,spec.code]))
  const stages=source.map(([name,code])=>{
    const {vertex,fragment}=shaderSource(code)
    return {name,vertex,fragment}
  })
  await page.evaluate(stages=>{
    const gl=__gdmini.gl
    for(const {name,vertex,fragment} of stages){
      const program=gl.createProgram()
      for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type)
        gl.shaderSource(shader,code)
        gl.compileShader(shader)
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(name+' '+gl.getShaderInfoLog(shader))
        gl.attachShader(program,shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(name+' '+gl.getProgramInfoLog(program))
      gl.deleteProgram(program)
    }
  },stages)
  console.log('PASS',stages.length,'packaged shaders compiled and linked')
}

// Advance script time deterministically. A few samples per level check the
// entry transition, the board and tutorial overlays without replaying moves.
function render({id,capture}){
  const {game:base,host,renderer,gl,canvas,mapping}=__gdmini
  const game=new base.constructor(base.project,base.program,{...host,
    args:['--no-save','--level',String(id)],locale:'zh',storage:undefined,audio:undefined,vibrate:undefined})
  game.resize(mapping)
  game.startGame()
  for(let frame=1;frame<=230;frame++){
    const sample=frame<=3||frame===40||frame===100||frame===150||frame===230
    game.step(1/60,sample?g=>renderer.render(g):undefined)
  }
  const screen=game.tree.current_scene._screen
  if(screen?.level?.id!==id||!game.root.get_camera_3d())throw Error('Wrong or missing scene at level '+id)
  const {draws,triangles}=renderer.device
  if(draws<10||triangles<1000)throw Error('No 3D board at level '+id+' ('+triangles+' triangles)')
  const pixels=new Uint8Array(64*64*4)
  gl.readPixels(Math.floor(canvas.width/2)-32,Math.floor(canvas.height/2)-32,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
  const colors=new Set(new Uint32Array(pixels.buffer)).size
  if(colors<4)throw Error('Empty board at level '+id)
  const status=gl.getError()
  if(status!==0)throw Error('WebGL error '+status+' at level '+id)
  const png=capture?canvas.toDataURL('image/png'):null
  return {id,draws,triangles,colors,png}
}

module.exports=async function campaign(page){
  await shaders(page)
  const out=process.env.GDMINI_CAPTURE
  const stats=[]
  for(let id=1;id<=120;id++){
    const capture=!!out&&[4,16,59,72,120].includes(id)
    const {png,...summary}=await page.evaluate(render,{id,capture})
    assert.equal(summary.id,id)
    stats.push(summary)
    if(capture)fs.writeFileSync(path.join(out,'level-'+id+'.png'),Buffer.from(png.split(',')[1],'base64'))
    if(id%10===0)console.log('Rendered campaign',id+'/120')
  }
  if(out)fs.writeFileSync(path.join(out,'campaign.json'),JSON.stringify(stats,null,2)+'\n')
  console.log('PASS 120 campaign scenes, camera, 3D triangles and framebuffer samples')
}
