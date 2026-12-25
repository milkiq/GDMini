// Companion to tests/tiles.py. The browser runs the actual minified module
// and decodes its packaged atlas. No network or editor is involved here.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [payload,dest]=process.argv.slice(2).map(p=>resolve(p))
const bundle=buildSync({
  stdin:{resolveDir:home,contents:`
    import * as game from 'exported-game'
    import {Vector2,Vector2i,ViewportMapping,Canvas2DRenderer,WebGL2Renderer} from './dist/index.js'
    import {tintCache} from './hosts/tint.mjs'
    window.testAPI={game,Vector2,Vector2i,ViewportMapping,Canvas2DRenderer,WebGL2Renderer,tintCache}
  `},
  alias:{'exported-game':resolve(payload,'game.mjs')},
  bundle:true,platform:'browser',target:'es2020',format:'iife',write:false
}).outputFiles[0].text

async function exercise(points){
  const {game,Vector2,Vector2i,ViewportMapping,Canvas2DRenderer,WebGL2Renderer,tintCache}=window.testAPI
  const {config,assets,instantiateScene,entryNode,createGame}=game
  const assert=(ok,why)=>{if(!ok)throw Error(why)}
  const images=new Map()
  for(const key of assets){
    const image=new Image()
    image.src=key
    await image.decode()
    images.set(key,image)
  }
  assert(images.size===1,'expected shared atlas')
  const root=instantiateScene(),simulation=createGame(root),board=entryNode(root)
  const {width,height,background}=config,view=new ViewportMapping(width,height,width,height)
  const surface=()=>{const c=document.createElement('canvas');c.width=width;c.height=height;return c}
  const canvas=surface(),gpu=surface(),tint=tintCache(surface)
  const raster=new Canvas2DRenderer(canvas.getContext('2d'),
    (k,c)=>c?tint(k,images.get(k),c):images.get(k),background.v)
  const gl=gpu.getContext('webgl2',{antialias:false,alpha:false,depth:false,stencil:false})
  assert(gl,'WebGL2 required')
  const renderer=new WebGL2Renderer(gl,k=>images.get(k),background.v)
  const pair=p=>[p.x,p.y]
  const cells=items=>items.map(p=>[...pair(p),board.get_cell_source_id(p),
    ...pair(board.get_cell_atlas_coords(p)),board.get_cell_alternative_tile(p)])
  const tiles=board.tile_set,atlas=[]
  for(let i=0;i<tiles.get_source_count();i++){
    const id=tiles.get_source_id(i),source=tiles.get_source(id),entries=[]
    for(let j=0;j<source.get_tiles_count();j++){
      const uv=source.get_tile_id(j),region=source.get_tile_texture_region(uv),variants=[]
      for(let k=0;k<source.get_alternative_tiles_count(uv);k++){
        const alt=source.get_alternative_tile_id(uv,k),data=source.get_tile_data(uv,alt)
        variants.push([alt,data.flip_h,data.flip_v,data.transpose,pair(data.texture_origin),data.z_index])
      }
      entries.push([pair(uv),pair(source.get_tile_size_in_atlas(uv)),pair(region.position),pair(region.size),variants])
    }
    atlas.push([id,pair(source.get_atlas_grid_size()),pair(source.get_tile_at_coords(new Vector2i(2,0))),entries])
  }
  const coordinates=points.map(p=>{
    const c=board.cell_at(new Vector2(...p))
    return [p,pair(c),pair(board.centre(c))]
  })
  const observations={coordinates,atlas},captures={},statistics={}
  let changes=0
  board.changed.connect(()=>changes++)
  function capture(label){
    const commands=simulation.frame(1/60)
    raster.present(view,commands)
    renderer.present(view,commands)
    assert(gl.getError()===gl.NO_ERROR,label+': GL error')
    captures[label]={canvas2d:canvas.toDataURL(),webgl2:gpu.toDataURL()}
    statistics[label]={commands:commands.length,...renderer.stats}
    const rect=board.get_used_rect(),colliders=board.staticRectangles()
    assert(colliders.every(box=>box.layer===8&&box.mask===3),'physics layer or mask changed')
    const physics=colliders.map(({x,y,width,height})=>[x,y,width,height]).sort((a,b)=>a[0]-b[0])
    observations[label]={used:cells(board.get_used_cells()),
      filter:cells(board.get_used_cells_by_id(7,new Vector2i(1,0))),
      data:btoa(String.fromCharCode(...board.get_tile_map_data_as_array())),
      bounds:[...pair(rect.position),...pair(rect.size)],read:board.read_id(),
      changes,physics,enabled:board.enabled}
  }
  capture('original')
  const bytes=board.tile_map_data
  assert(statistics.original.commands===50,'offscreen quadrants leaked')
  const p=new Vector2i(5,1)
  assert(board.get_cell_tile_data(p)===tiles.get_source(7).get_tile_data(new Vector2i(0,0),1),
    'cell transform contaminated shared TileData identity')
  board.paint()
  capture('painted')
  board.enabled=false
  capture('hidden')
  board.enabled=true
  board.position=board.position.plus(new Vector2(-6,4))
  board.rendering_quadrant_size=3
  capture('shifted')
  board.reset_board()
  capture('reset')
  renderer.dispose()
  board.tile_map_data=bytes
  assert(JSON.stringify(cells(board.get_used_cells()))===JSON.stringify(observations.original.used),'v0 round trip')
  board.collision_enabled=false
  assert(board.staticRectangles().length===0,'disabled collision retained')
  let blocked=0
  for(const bad of [()=>board.set_cell(p,777,new Vector2i()),()=>board.set_cell(p,7,new Vector2i(99,0)),
    ()=>board.set_cell(p,7,new Vector2i(),99),()=>board.set_tile_map_data_from_array(new Uint8Array([1,0]))]){
    try{bad()}catch(error){if(error instanceof RangeError)blocked++;else throw error}
  }
  assert(blocked===4,'invalid runtime tile IDs or data were accepted')
  return {observations,statistics,captures,blocked}
}

const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--disable-background-networking']})
try{
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('INVALID_'))errors.push(m.text())})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='https://tiles.test')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>TileMapLayer</title>'})
    if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return route.abort()
    return route.fulfill({contentType:'image/png',path:resolve(payload,url.pathname.slice(1))})
  })
  await page.goto('https://tiles.test/')
  await page.addScriptTag({content:bundle})
  const stock=JSON.parse(readFileSync(resolve(dest,'stock/observations.json'),'utf8'))
  const result=await page.evaluate(exercise,stock.coordinates.map(v=>v[0]))
  if(errors.length)throw Error(errors.join('\n'))
  for(const [event,backends] of Object.entries(result.captures)){
    for(const [backend,png] of Object.entries(backends)){
      mkdirSync(resolve(dest,backend),{recursive:true})
      writeFileSync(resolve(dest,backend,event+'.png'),Buffer.from(png.split(',')[1],'base64'))
    }
  }
  delete result.captures
  writeFileSync(resolve(dest,'exported.json'),JSON.stringify({...result,chrome:browser.version()},null,2)+'\n')
}finally{await browser.close()}
