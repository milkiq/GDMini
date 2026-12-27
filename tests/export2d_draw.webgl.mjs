// Offline pixel checks for the exported browser/mini-game rendering path.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import defines from '../build/defines.cjs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const dist=resolve(process.env.GDMINI_DIST??'dist')
const features='canvas visibility custom_draw custom_paint custom_text canvas_groups viewports transform_2d lines tint sprite_sheet fonts shaders materials'
  .split(' ').map(id=>({id}))
const bundle=renderer=>buildSync({
  stdin:{resolveDir:home,contents:`
    import {Game,Node2D,CanvasGroup,Viewport2D,Polygon2D,Vector2,Rect2,Color,Shader,ShaderMaterial,Texture2D,AtlasTexture,FontFile} from '@gdmini/engine2d'
    import {canvasTarget} from './hosts/canvas.mjs'
    window.drawAPI={Game,Node2D,CanvasGroup,Viewport2D,Polygon2D,Vector2,Rect2,Color,Shader,ShaderMaterial,Texture2D,AtlasTexture,FontFile,canvasTarget}
  `},
  platform:'browser',format:'iife',bundle:true,minify:true,target:'es2020',write:false,
  alias:{'@gdmini/engine2d':resolve(dist,'index.js')},
  define:defines(dist,{features,actions:{}},'douyin',renderer)
}).outputFiles[0].text

async function probe(kind){
  const {Game,Node2D,CanvasGroup,Viewport2D,Polygon2D,Vector2,Rect2,Color,Shader,ShaderMaterial,Texture2D,AtlasTexture,FontFile,canvasTarget}=window.drawAPI
  const assert=(ok,message)=>{if(!ok)throw Error(kind+' '+message)}
  const width=128,height=96,create=()=>document.createElement('canvas')
  const canvas=create(),source=create()
  canvas.width=width;canvas.height=height;source.width=4;source.height=1
  const native=canvas.getContext.bind(canvas)
  if(kind==='webgl')canvas.getContext=(name,opts)=>name==='webgl2'?null:native(name,opts)
  const target=canvasTarget(canvas,()=>new Image(),{width,height,background:{v:[0,0,0,1]}},create)
  const ctx=source.getContext('2d')
  for(const [i,c] of ['#f00','#0f0','#00f','#ff0'].entries()){ctx.fillStyle=c;ctx.fillRect(i,0,1,1)}
  await target.loadImage('paper',source.toDataURL())
  const gl=kind==='2d'?null:native(kind)
  assert(kind==='2d'||gl,'context missing')
  const v=(x,y)=>new Vector2(x,y),rect=(x,y,w,h)=>new Rect2(v(x,y),v(w,h))
  const white=new Color(1,1,1),red=new Color(1,0,0)
  const texture=new Texture2D('','paper',4,1),atlas=new AtlasTexture(texture,[1,0,2,1],true)
  const node=new Node2D(),font=new FontFile()
  node.texture_filter=2
  node._draw=()=>{
    const tri=(p,q,r,a,b,c)=>node.draw_colored_polygon([p,q,r],white,[a,b,c],atlas)
    tri(v(0,0),v(32,0),v(0,16),v(0,0),v(1,0),v(0,1))
    tri(v(32,0),v(32,16),v(0,16),v(1,0),v(1,1),v(0,1))
    node.draw_texture_rect_region(texture,rect(36,0,22,16),rect(3,0,1,1))
    node.draw_line(v(1,25),v(30,25),white,2.5,true)
    node.draw_circle(v(48,26),7,red,true,-1,true)
    node.draw_string_outline(font,v(64,36),'A字',1,62,22,5,red)
    node.draw_string(font,v(64,36),'A字',1,62,22,white)
  }
  if(gl){
    const light=new Polygon2D()
    light.polygon=[v(8,48),v(32,48),v(40,80),v(0,80)]
    light.uv=[v(0,0),v(1,0),v(1,1),v(0,1)]
    light.material=new ShaderMaterial('',new Shader('lamp',{common:'',vertex:'VERTEX.x+=2.;',
      fragment:'COLOR=vec4(UV,0.,1.);',additive:false,uniforms:[]}))
    node.add_child(light)
  }
  const tail=new Node2D()
  tail.texture_filter=1
  tail._draw=()=>{
    tail.draw_rect(rect(63,48,52,8),white,true,-1,true)
    tail.draw_rect(rect(70,79,24,10),red,false,2,true)
    tail.draw_rect(rect(66,64,14,12),red)
    tail.draw_set_transform(v(90,64),0,v(8,12))
    tail.draw_texture(texture,v(0,0))
  }
  node.add_child(tail)
  const game=new Game(node)
  const read=(x,y)=>{
    if(!gl)return native('2d').getImageData(x,y,1,1).data
    const bytes=new Uint8Array(4)
    gl.readPixels(x,height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    return bytes
  }
  let checks=0
  const pixel=(x,y,r,g,b)=>{
    const p=read(x,y)
    assert(Math.max(Math.abs(p[0]-r),Math.abs(p[1]-g),Math.abs(p[2]-b))<3,'pixel '+x+','+y+' = '+p)
    checks++
  }
  try{
    for(let i=0;i<2;i++){
      const frame=game.frame(1/60)
      assert(frame[0].mesh.indices.length===6,'paper triangles split')
      target.present(frame)
      for(const y of [0,4,8,15]){
        pixel(0,y,0,255,0);pixel(6,y,0,255,0);pixel(25,y,0,0,255);pixel(31,y,0,0,255)
      }
      pixel(36,7,255,255,0);pixel(57,7,255,255,0)
      pixel(12,25,255,255,255);pixel(48,26,255,0,0);pixel(48,36,0,0,0)
      const edge=read(12,23)
      assert(edge[0]>0&&edge[0]<255,'no edge coverage '+edge)
      pixel(70,51,255,255,255);pixel(70,84,255,0,0);pixel(77,84,0,0,0)
      pixel(68,69,255,0,0);pixel(93,68,255,0,0);pixel(117,68,255,255,0)
      if(gl){
        pixel(4,50,0,0,0)
        const middle=read(22,64)
        assert(middle[0]>64&&middle[0]<200&&middle[1]>100&&middle[1]<160,'shader UV '+middle)
        assert(gl.getError()===gl.NO_ERROR,'GL error')
      }
      let fill=0,outline=0
      const bytes=gl?new Uint8Array(62*40*4):native('2d').getImageData(64,4,62,40).data
      if(gl)gl.readPixels(64,height-44,62,40,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
      for(let p=0;p<bytes.length;p+=4){
        if(bytes[p]>200&&bytes[p+1]>200)fill++
        if(bytes[p]>200&&bytes[p+1]<30)outline++
      }
      assert(fill>4&&outline>4,'text fill/outline '+fill+'/'+outline)
    }
  }finally{target.dispose()}
  return {kind,checks}
}

// Rendering into the default framebuffer by mistake would let the second
// group's shadow sample the first card or the opaque backdrop. Check both.
async function probeGroups(){
  const {Game,Node2D,Vector2,Rect2,Color,Shader,ShaderMaterial,Texture2D,CanvasGroup,Viewport2D,canvasTarget}=window.drawAPI
  const canvas=document.createElement('canvas')
  canvas.width=128;canvas.height=96
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false})
  const assert=(ok,message)=>{if(!ok)throw Error(message)}
  const nativeUpload=gl.texImage2D.bind(gl)
  let images=0,checks=0
  gl.texImage2D=(...args)=>{
    if(args.at(-1) instanceof HTMLImageElement)images++
    return nativeUpload(...args)
  }
  const target=canvasTarget(canvas,()=>new Image(),{width:128,height:96,aspect:'expand',
    background:{v:[0,0,0,1]},defer_texture_uploads:true},()=>document.createElement('canvas'))
  const source=document.createElement('canvas')
  source.width=8;source.height=8
  const brush=source.getContext('2d')
  brush.fillStyle='#ff00ff';brush.fillRect(0,0,8,8)
  await target.loadImage('detail',source.toDataURL())
  assert(images===0,'deferred texture was uploaded before it was drawn')
  const v=(x,y)=>new Vector2(x,y),rect=(x,y,w,h)=>new Rect2(v(x,y),v(w,h))
  const root=new Node2D()
  root._draw=()=>root.draw_rect(rect(0,0,128,96),new Color(.8,.6,.4))
  const material=(fragment,extra={})=>new ShaderMaterial('',new Shader('card',{
    vertex:'',fragment,common:'',uniforms:[],additive:false,...extra}))
  const makeCard=(x,y,color,offset)=>{
    const group=new CanvasGroup(),paper=new Node2D()
    group.use_mipmaps=true
    group.material=material(
      'vec4 c=gmScreenLod(paper,SCREEN_UV,0.0);'+
      'float shade=gmScreenLod(paper,SCREEN_UV-vec2('+offset+')/vec2(128.,96.),2.0).a;'+
      'COLOR=c.a>0.0?vec4(c.rgb/c.a,c.a):vec4(0.,0.,0.,shade);',
      {common:'uniform sampler2D paper;',uniforms:[{type:'sampler2D',name:'paper',screen:true,filter:'linear_mipmap'}]})
    paper._draw=()=>paper.draw_rect(rect(x,y,16,16),color)
    group.add_child(paper);root.add_child(group)
    return group
  }
  const first=makeCard(8,8,new Color(1,0,0,.5),'16.,0.')
  makeCard(40,32,new Color(0,1,0),'0.,16.')
  const light=new Node2D()
  light.material=material('COLOR=vec4(0.5,0.0,1.0,0.5);',{multiply:true})
  light._draw=()=>light.draw_rect(rect(64,4,40,32),new Color(1,1,1))
  root.add_child(light)
  const last=new Node2D(),detail=new Texture2D('','detail',8,8)
  last._draw=()=>last.draw_texture(detail,v(88,8))
  root.add_child(last)
  const vp=new Viewport2D(128,96,'linear',false,target.mapping())
  const game=new Game(root,60,{viewport:vp})
  function frame(scale,expectedUploads){
    vp.setDisplay(target.mapping())
    target.present(game.frame(1/60))
    const pixel=(x,y,r,g,b)=>{
      const p=new Uint8Array(4)
      gl.readPixels(x*scale,canvas.height-1-y*scale,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)
      assert(Math.max(Math.abs(p[0]-r),Math.abs(p[1]-g),Math.abs(p[2]-b))<=3,
        'pixel '+[x,y,scale]+' got '+p+' expected '+[r,g,b])
      checks++
    }
    pixel(4,4,204,153,102)
    if(first.visible){
      pixel(16,16,230,76,51)
      pixel(32,16,102,76,51)
    }else{
      pixel(16,16,204,153,102)
      pixel(32,16,204,153,102)
    }
    pixel(16,32,204,153,102)
    pixel(48,40,0,255,0)
    pixel(48,56,0,0,0)
    pixel(48,24,204,153,102)
    pixel(72,12,153,76,102)
    pixel(92,12,255,0,255)
    pixel(112,84,204,153,102)
    assert(gl.getError()===gl.NO_ERROR,'WebGL error')
    assert(images===expectedUploads,'unexpected image uploads '+images+' expected '+expectedUploads)
  }
  try{
    frame(1,1)
    first.visible=false;frame(1,1)
    first.visible=true;canvas.width=256;canvas.height=192;frame(2,1)
    const extension=gl.getExtension('WEBGL_lose_context')
    assert(extension,'test browser needs WEBGL_lose_context')
    const event=name=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('no '+name)),5000)
      canvas.addEventListener(name,()=>{clearTimeout(timer);resolve()},{once:true})
    })
    const lost=event('webglcontextlost')
    extension.loseContext();await lost
    await new Promise(resolve=>setTimeout(resolve,50))
    const restored=event('webglcontextrestored')
    extension.restoreContext();await restored
    frame(2,2)
    return {checks,images}
  }finally{target.dispose()}
}

const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||
  'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--disable-background-networking']})
try{
  for(const kind of ['webgl2','webgl','2d']){
    const page=await browser.newPage()
    try{
      await page.route('**/*',route=>route.abort())
      await page.addScriptTag({content:bundle(kind==='2d'?'canvas2d':'webgl2')})
      console.log('PASS custom drawing',await page.evaluate(probe,kind))
      if(kind==='webgl2')console.log('PASS group pixels, mipmaps, brightness, resize and restoration',await page.evaluate(probeGroups))
    }finally{await page.close()}
  }
}finally{await browser.close()}
