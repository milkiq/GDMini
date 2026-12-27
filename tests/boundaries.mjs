// Contract checks inspect source and linked public declarations. They do not infer semantic parity.
import * as api from '@gdmini/engine2d'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'

const home=fileURLToPath(new URL('../',import.meta.url))
const read=(file)=>fs.readFileSync(path.join(home,file),'utf8')
const json=(file)=>JSON.parse(read(file))
const list=(dir,ext)=>fs.readdirSync(path.join(home,dir)).filter(f=>f.endsWith(ext)).sort()
const layer={
  'package-boot':'packageboot','node-duplicate':'duplicate',
  collections:'collections',
  'array-sort':'collections',
  'array-callbacks':'collectioncallbacks',
  script:'script',
  'script-globals':'scriptglobals',
  regex:'scriptglobals',
  'script-string':'scriptglobals',
  'variant-convert':'scriptconvert',
  'script-reflection':'scriptmetadata',
  expression:'script',
  packages:'packages',async:'async','collision-polygon':'polygonshape',
  navigation:'navigation','navigation-query':'navigationquery',
  line:'line','line-mesh':'linegeometry','line-raster':'lineraster','mask-target':'masktarget',
  'custom-draw':'customdraw','custom-geometry':'drawgeometry','custom-text':'drawtext',triangulate:'triangulation',
  material:'material',shader:'shader',effects:'effects',noise:'noise','color-static':'colorstatic',
  font:'font',label:'label',ui:'ui','ui-button':'button',
  audio:'audio',
  'interactive-music':'music',
  'astar-grid':'pathfinding',
  particles:'particles',picking:'picking',window:'window',curve:'curve',path:'path',
  'gradient-texture':'gradienttexture',
  object:'object','frame-clock':'clock',value:'value', ports:'ports','audio-port':'audioport', tree:'tree', scene:'scene', simulation:'simulation',
  variants:'value',random:'random',overlap:'geometry',area:'sensor',collision:'collision',
  canvas:'canvas', character:'body', polygon:'node', sprite:'sprite', timer:'node',
  'physics-space':'physics','physics-geometry':'narrow','physics-hit':'contact',
  atlas:'atlas','sprite-region':'region','sprite-frames':'frames','animated-sprite':'sprite',
  tiles:'tiles','tile-atlas':'tiledata',
  animation:'clip','animation-player':'player','animation-tree':'blendtree',property:'channel',
  tween:'tween','tween-port':'tweenport',
  resource:'resource',rectangle:'shape',resources:'resources',project:'project','scene-change':'scenechange',actions:'actions',
  affine:'affine',viewport:'viewport',renderer:'renderer',raster:'raster',webgl:'raster',coverage:'coverage',targets:'targets',
  camera:'viewnode',layer:'viewnode',control:'control','color-rect':'controlnode',
  'empty-space':'provider', boot:'boot', game:'game', index:'public'
}
const allowed={
  line:['canvas','curve','value','ports','linegeometry'],linegeometry:['ports','value','curve'],
  customdraw:['value','affine','ports','region','drawgeometry','triangulation'],
  drawgeometry:['value','ports','linegeometry'],triangulation:[],
  drawtext:['value','resource','font','customdraw','drawgeometry'],
  lineraster:['viewport','ports'],
  packageboot:['boot','ports','simulation','packages'],
  collections:['value','object'],
  collectioncallbacks:['collections','async'],
  script:['object','resource'],
  scriptmetadata:['object','collections'],
  scriptglobals:['object','value','random'],
  scriptconvert:['collections','value','scriptglobals'],
  music:['audio','audioport'],
  packages:['resources','tree','object'],async:['object'],
  polygonshape:['canvas','sensor','geometry','affine','value','ports'],
  navigation:['canvas','object','resource','tree','value','affine','ports','navigationquery'],navigationquery:['value'],
  material:['resource'],
  shader:['resource','material','value','ports'],effects:['ports','raster','value'],
  noise:['resource','value'],
  colorstatic:['value'],
  font:['value','ports','affine'],label:['control','value','font','ports','affine','resource','object'],
  audio:['tree','canvas','object','resource','audioport'],
  pathfinding:['value','object'],
  particles:['canvas','object','tree','value','random','affine','ports'],
  ui:['control','value','affine','region','ports'],button:['control','tree','value','object','font','ui','ports','region'],
  random:[],geometry:['value','ports','affine'],sensor:['tree','value','object','canvas','collision','geometry','shape','ports'],collision:['canvas','object','ports','tree'],
  picking:['tree','ports','viewport','value','canvas','affine','sensor','collision','geometry'],
  window:['tree','viewport','value','resources','object','affine'],
  curve:['resource','value'],
  gradienttexture:['resources','curve','ports'],
  path:['curve','canvas'],
  object:[],clock:[],value:[],audioport:[], ports:['value','affine','viewport','audioport','tweenport','object'], tree:['value','ports','object'], scene:['value','tree','object','duplicate'],
  duplicate:['tree','object','collections'],
  simulation:['tree','ports','clock'], canvas:['value','tree','ports','affine','material','shader','object','customdraw','drawgeometry','drawtext'], node:['value','ports','tree','canvas','object','collision'],
  resource:['object'],shape:['value','resource'],resources:['tree','object','ports','resource','value'],scenechange:['tree','object'],project:['tree','resources','object','ports','scenechange'],actions:['ports'],
  region:['ports','value'],atlas:['resources','value','region','ports'],frames:['resource','object','ports'],
  tiles:['canvas','object','ports','value','tiledata'],tiledata:['resource','object','ports','value'],
  clip:['resource','channel'],player:['clip','channel','tree','object','audioport'],channel:['object','value','resource'],
  blendtree:['clip','player','tree','object','channel','resource','value'],
  tweenport:['value','object'],tween:['value','object','channel','tweenport'],
  contact:['value','object','canvas','ports'],body:['value','tree','canvas','ports','object','collision','contact'],
  narrow:['value','ports','geometry','contact'],physics:['tree','canvas','ports','value','body','sensor','geometry','narrow','contact','shape','object','collision'],
  sprite:['canvas','value','object','ports','region','frames','tree'],
  affine:['ports','value'],viewport:['affine','value','ports'],
  renderer:['value','affine','tree','canvas','ports','viewport'],raster:['viewport','ports','coverage','targets','lineraster','effects','masktarget','triangulation'],coverage:['ports'],targets:['ports'],masktarget:['targets'],
  viewnode:['tree','object','canvas','ports','viewport','affine','value'],control:['tree','object','canvas','ports','affine','value'],controlnode:['control','value','ports'],
  provider:['value','ports'],boot:['ports','simulation'],game:['simulation','renderer','tree','viewport','ports'],
  public:[...new Set(Object.values(layer).filter(k=>k!=='public'))]
}
const files=list('engine','.ts')
const spatialFiles=list('engine/spatial','.ts')
const shared=new Set(['affine','async','color-static','object','packages','ports','random','scene-change','tree','tween','value','viewport','webgl'])
assert.deepEqual(files.map(f=>f.slice(0,-3)).sort(),Object.keys(layer).sort())
const edges=[]
function walk(node,visit){visit(node);ts.forEachChild(node,c=>walk(c,visit))}
function checkFile(file,text){
  const id=file.slice(0,-3)
  const spatial=id.startsWith('spatial/')
  const sf=ts.createSourceFile(file,text,ts.ScriptTarget.ES2020,true)
  const refs=[]
  walk(sf,n=>{
    if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)){
      const spec=n.moduleSpecifier
      if(!spec)return
      if(ts.isStringLiteral(spec)&&(spec.text==='planck'||spec.text==='@dimforge/rapier2d')){
        assert.ok(['overlap.ts','physics-geometry.ts','physics-space.ts','area.ts'].includes(file),'external dependency: '+file)
        return
      }
      if(spatial){
        assert.ok(ts.isStringLiteral(spec)&&/^\.\.?\/[a-z-]+\.js$/.test(spec.text),'external dependency: '+file)
        const local=spec.text.startsWith('./'),target=spec.text.split('/')[1].slice(0,-3)
        assert.ok(local?spatialFiles.includes(target+'.ts'):shared.has(target),'layer violation '+id+' -> '+target)
        refs.push({from:id,to:local?'spatial/'+target:target})
        return
      }
      assert.ok(ts.isStringLiteral(spec)&&/^\.\/[a-z-]+\.js$/.test(spec.text),'external dependency: '+file)
      const target=spec.text.slice(2,-3)
      assert.ok(allowed[layer[id]].includes(layer[target]),'layer violation '+id+' -> '+target)
      refs.push({from:id,to:target})
    }
    if(ts.isCallExpression(n)||ts.isNewExpression(n))assert.ok(n.expression.kind!==ts.SyntaxKind.ImportKeyword&&
        !['require','eval','Function'].includes(n.expression.getText(sf)),'dynamic dependency '+file)
    if(ts.isIdentifier(n)&&n.parent.name!==n)assert.ok(!['tt','wx','tap','window','document','process','globalThis','requestAnimationFrame'].includes(n.text),'host global '+n.text)
    // ResourceScope parses the URI scheme. Never allow an asset path in engine code.
    if(ts.isStringLiteralLike(n))assert.ok((file==='resources.ts'&&['res://','uid://','user://'].includes(n.text))||
        (file==='spatial/services.ts'&&['res://','user://'].includes(n.text))||
        !/^(?:res|user|uid):\/\//.test(n.text),'resource path in engine')
  })
  return refs
}
for(const f of files)edges.push(...checkFile(f,read('engine/'+f)))
const spatialEdges=spatialFiles.flatMap(f=>checkFile('spatial/'+f,read('engine/spatial/'+f)))
// The standalone library must type-check without DOM, Node, JSB, tt or wx global declarations.
const config=ts.readConfigFile(path.join(home,'tsconfig.json'),ts.sys.readFile)
const spec=ts.parseJsonConfigFileContent(config.config,ts.sys,home)
const program=ts.createProgram(spec.fileNames,{...spec.options,noEmit:true,lib:['lib.es2020.d.ts'],types:[]})
const diag=ts.getPreEmitDiagnostics(program)
assert.equal(diag.length,0,diag.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')).join('\n'))
const words=s=>(s||'').split(/\s+/).filter(Boolean)
const entries=['features','features/p5','features/p6'].flatMap(dir=>list(dir,'.json').map(x=>json(dir+'/'+x)))
const types=Object.create(null)
for(const entry of entries)for(const [name,parts] of Object.entries(entry.types??{})){
  const spec=types[name]??={}
  for(const [key,part] of Object.entries(parts)){
    if(!(key in spec)){spec[key]=part;continue}
    assert.ok(['methods','statics','virtuals','properties','readonly','signals'].includes(key),'conflicting manifest '+name+'.'+key)
    const merged=[...words(spec[key]),...words(part)]
    assert.equal(new Set(merged).size,merged.length,'duplicate binding '+name+'.'+key)
    spec[key]=merged.join(' ')
  }
}
const exported=Object.keys(types).filter(name=>!types[name].abstract&&
    (api[name]===api.Node||api[name]?.prototype instanceof api.Node))
const services=Object.assign({},...entries.map(f=>f.services))
const symbols=[]
function surface(name,spec){
  // Abstract entries also expose non-instantiable script types and resource APIs.
  const ctor=api[spec.runtime??(name==='Object'?'Node':name)]
  assert.equal(typeof ctor,'function','No runtime constructor for '+name)
  const subject=name==='NavigationServer2D'?ctor:new ctor()
  for(const k of words(spec.statics)){
    const path=name+'.'+k
    assert.equal(typeof ctor[k],'function',path)
    symbols.push({kind:'static',path})
  }
  for(const [kind,key] of [['method','methods'],['hook','virtuals'],['field','properties'],['field','readonly'],['signal','signals']]){
    for(const k of words(spec[key])){
      const path=name+'.'+k
      if(kind==='hook'||kind==='method'){
        // Optional capabilities extend the typed loader without pulling a
        // mount/decoder into every small game using load().
        const receiver=name==='ResourceLoader'&&k.startsWith('load_threaded_')?api.PackagedResourceLoader.prototype:subject
        // is_class uses the selected native constructor and a statically linked
        // set of script overrides, never a lookup by a minifier-dependent name.
        const implementation=path==='Object.is_class'?api.scriptIsClass:receiver[k]
        assert.equal(typeof implementation,'function',path)
      }
      if(kind==='field')assert.ok(k in subject,path)
      if(kind==='signal')assert.ok(subject[k] instanceof api.Signal,path)
      symbols.push({kind,path})
    }
  }
}
for(const [name,spec] of Object.entries(types))surface(name,spec)
for(const f of entries)for(const path of Object.keys(f.builtins??{})){
  const [name,method]=path.split('.')
  const implementation=f.helpers?.[path]?api[f.helpers[path]]:api[name]?.prototype[method]
  assert.equal(typeof implementation,'function',path)
  symbols.push({kind:'builtin',path})
}
for(const f of entries)for(const name of Object.keys(f.utilities??{})){
  assert.equal(typeof (f.utilityOwner?api[f.utilityOwner]?.prototype[name]:api[name]),'function',name)
  symbols.push({kind:'utility',path:'@GlobalScope.'+name})
}
for(const [slot,ctor] of Object.entries(services))assert.equal(typeof api[ctor],'function',slot)
assert.throws(()=>checkFile('tree.ts',"import {host} from '../hosts/browser.mjs'"),/external dependency/)
assert.throws(()=>checkFile('character.ts',"import {EmptySpace2D} from './empty-space.js'"),/layer violation/)
assert.throws(()=>checkFile('boot.ts','const canvas=tt.createCanvas()'),/host global/)
assert.throws(()=>checkFile('ports.ts',"const p='res://anything.png'"),/resource path in engine/)
assert.throws(()=>checkFile('resources.ts',"const p='res://anything.png'"),/resource path in engine/)
assert.throws(()=>checkFile('resources.ts',"const p='uid://example'"),/resource path in engine/)
assert.throws(()=>checkFile('renderer.ts',"import {Camera2D} from './camera.js'"),/layer violation/)
assert.throws(()=>checkFile('viewport.ts',"import {Node} from './tree.js'"),/layer violation/)
assert.throws(()=>checkFile('spatial/math.ts',"import '../physics-space.js'"),/layer violation/)
assert.throws(()=>checkFile('spatial/runtime.ts',"new Function('return 42')"),/dynamic dependency/)
assert.throws(()=>checkFile('spatial/renderer.ts',"const ctx=tap.createCanvas()"),/host global/)
assert.throws(()=>checkFile('raster.ts',"import {Control} from './control.js'"),/layer violation/)
assert.throws(()=>surface('Node2D',{methods:'missing_implementation'}),/Node2D.missing_implementation/)
const report={status:'passed',typescript:ts.version,standardLibrary:'ES2020, no DOM or platform declarations',
              sourceDependencies:edges,files:files.length,layers:layer,declaredConcreteNodes:exported.sort(),
              spatial:{files:spatialFiles.length,sourceDependencies:spatialEdges},
              declaredSymbols:symbols.length,symbols,services,negativeFixtures:13,
              scope:'Source dependencies, direct globals and surface presence only. Behavior requires differential tests.'}
const output=path.resolve(process.argv[2]??path.join(home,'records/p4/boundaries.json'))
fs.mkdirSync(path.dirname(output),{recursive:true})
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n')
console.log('PASS',files.length,'modules',edges.length,'import/export edges',symbols.length,'manifest names',exported.length,'scene constructors',report.negativeFixtures,'invalid changes')
