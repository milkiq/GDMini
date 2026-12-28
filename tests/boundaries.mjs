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
  'zip-format':'zipformat',
  'zip-reader':'zipreader','zip-packer':'zippacker',
  'compressed-file':'compressedfile',compression:'compression',fastlz:'fastlz',
  'input-text':'inputtext','number-text':'numbertext',platform:'hostinfo',
  'space-math':'spacemath','quaternion-math':'rotationmath','quaternion-cubic':'rotationcubic',
  'space-data':'spacedata',
  'projection-math':'projectionmath',
  'box-math':'boxmath','space-ops':'spaceops',
  'touch-button':'touchbutton','bit-map':'bitmap',
  'canvas-lighting':'canvaslighting','light-shadows':'lightshadows',lights:'lights',
  'canvas-texture':'canvastexture','canvas-normal':'canvasnormal',
  accessors:'accessors','particle-settings':'particlesettings','gpu-particles':'gpuparticles','curve-texture':'curvetexture',
  'package-boot':'packageboot','node-duplicate':'duplicate',
  'remote-affine':'remoteaffine','remote-transform':'remote','remote-transform-2d':'remote2d',
  collections:'collections','collection-tags':'value',
  bytes:'bytes','packed':'packed','variant-binary':'variantbinary',marshalls:'marshalls',
  'deep-copy':'deepcopy','variant-hash':'varianthash','hash-word':'hashword','member-info':'memberinfo','class-database':'classdatabase',performance:'performance','variant-utility':'variantutility','godot-json':'json','json-reader':'jsonreader','json-native':'jsonnative','text-values':'textvalues',
  files:'files','temp-files':'tempfiles','variant-text':'varianttext','resource-saver':'resourcesaver','config-file':'configfile',
  'resource-graph':'resourcegraph','resource-text':'resourcetext','resource-binary':'resourcebinary',
  network:'network','network-port':'networkport',
  'packet-peer':'packetpeer','multiplayer-peer':'multiplayerpeer','websocket-multiplayer':'websocketmultiplayer',
  'scene-multiplayer':'scenemultiplayer',
  'scene-rpc':'scenerpc','rpc-data':'rpcdata','rpc-methods':'rpcmethods',
  'multiplayer-synchronizer':'synchronizer','scene-sync':'scenesync',
  'multiplayer-spawner':'spawner','scene-spawn':'scenespawn',
  webrtc:'webrtc',
  'webrtc-multiplayer':'webrtcmultiplayer',
  'array-sort':'collections',
  'array-callbacks':'collectioncallbacks',
  script:'script',
  'project-values':'projectvalues','script-globals':'scriptglobals','game-math':'gamemath','vector-math':'vectormath','rect-math':'rectmath','time':'time',translation:'translation',
  'locale-scripts':'localescripts','locale-names':'localenames','locale-numerals':'localenumerals',
  'pseudolocalization':'pseudo','locale-core':'localecore','locale-rules':'localerules','translation-data':'translationdata',
  regex:'scriptglobals',
  'script-string':'scriptglobals','string-search':'search','string-parse':'textparse','node-path':'value',
  'variant-convert':'scriptconvert',
  'script-reflection':'scriptmetadata',
  expression:'script',
  packages:'packages',async:'async','collision-polygon':'polygonshape',
  navigation:'navigation','navigation-query':'navigationquery','navigation-path':'navigationpath',
  'navigation-agent':'navigationagent','navigation-map':'navigationmap',
  'navigation-geometry':'navigationgeometry',
  'navigation-link':'navigationlink','navigation-link-node':'navigationlinknode',
  'navigation-avoidance':'navigationavoidance','navigation-velocity':'navigationvelocity',
  line:'line','line-mesh':'linegeometry','line-raster':'lineraster','mask-target':'masktarget',
  'custom-draw':'customdraw','custom-geometry':'drawgeometry','custom-text':'drawtext',triangulate:'triangulation',
  'custom-replay':'drawreplay','custom-shapes':'customdraw',
  material:'material',shader:'shader',effects:'effects',noise:'noise','color-static':'colorstatic','color-math':'colormath',
  font:'font',label:'label','ui-rich':'rich',ui:'ui','ui-button':'button','ui-layout':'layout','ui-range':'range','ui-scroll':'scroll',
  'ui-tabs':'tabs','ui-option':'option','ui-item-list':'itemlist','ui-popup-list':'popupList',
  'ui-popup-menu':'popupMenu','ui-menu':'menuButton',
  'ui-dialog':'dialog',
  'ui-link-button':'linkButton','ui-spin-box':'spinBox','ui-spin-expression':'spinExpression',
  'ui-reference-rect':'referenceRect','ui-foldable':'foldable','ui-foldable-group':'foldableGroup',
  'ui-nine-patch':'ninePatch','ui-stylebox-texture':'styleTexture',
  'ui-stylebox-base':'styleBase','ui-stylebox-line':'styleLine',
  'ui-split':'split','ui-split-layout':'splitLayout',
  'ui-tree':'uiTree','ui-tree-item':'treeItem','ui-tree-layout':'treeLayout','ui-tree-draw':'treeDraw',
  'ui-color-field':'colorField','ui-color-picker':'picker','ui-color-picker-button':'pickerButton',
  'ui-line-edit':'textinput','ui-text-buffer':'textbuffer','ui-text-wrap':'textwrap','ui-text-edit':'textedit',
  audio:'audio','audio-server':'audio','audio-effects':'audioeffects','audio-mix':'audiomix','audio-generator':'audiostreams','audio-streams':'audiostreams',
  'audio-effect-core':'audioeffectcore','audio-bus-taps':'audiotaps','audio-reverb':'audioreverb',
  'audio-listener-2d':'audio','audio-playlist':'audiostreams',
  'interactive-music':'music',
  'astar-grid':'pathfinding','astar-graph':'pathfinding','astar-frontier':'frontier','astar-jump':'frontier',
  particles:'particles',picking:'picking',window:'window',curve:'curve',bezier:'bezier',path:'path',
  'gradient-texture':'gradienttexture',
  'animated-texture':'animatedtexture','noise-texture':'noisetexture',
  'portable-texture':'portabletexture',
  'image':'image','image-codec':'imagecodec','image-texture':'imagetexture',
  'indexed-property':'indexedproperty',object:'object','group-actions':'groupactions','engine-state':'engine','frame-clock':'clock',value:'value', ports:'ports','audio-port':'audioport', tree:'tree', scene:'scene', simulation:'simulation',
  variants:'value',random:'random',overlap:'geometry',area:'sensor',collision:'collision',
  canvas:'canvas', character:'body', polygon:'polygon', sprite:'sprite', timer:'node',
  'physics-space':'physics','physics-geometry':'narrow','physics-hit':'contact','physics-query':'query',
  'physics-sweep':'sweep',world:'world2d',
  'physics-material':'physicsmaterial','moving-platform':'platform',
  'rigid-body':'rigid','rigid-step':'dynamics','physics-server':'physicsserver',
  joint:'joint','joint-step':'jointstep','joint-server':'jointserver',
  skeleton:'skeleton','polygon-skin':'polygonskin','mesh-2d':'canvasmesh','multimesh-2d':'canvasmulti',
  'joint-pin':'jointnode','joint-groove':'jointnode','joint-spring':'jointnode',
  'polygon-partition':'partition','polygon-boolean':'polygonops',
  'geometry-queries':'geometryqueries',
  'one-way':'oneway','shape-pairs':'shapepairs','tile-surface':'surface',
  atlas:'atlas','sprite-region':'region','sprite-frames':'frames','animated-sprite':'sprite',
  'sprite-playback':'spriteplayback','sprite-sheet':'spritesheet',
  tiles:'tiles','tile-atlas':'tiledata','tile-pattern':'tilemeta','tile-animation':'tilemeta','tile-details':'tilemeta',
  tilemap:'tilemap',
  'tile-scenes':'tilescenes',
  animation:'clip','animation-track':'track','animation-player':'player','animation-tree':'blendtree',property:'channel',
  'animation-graph':'animationgraph','animation-state':'animationstate','animation-space':'animationspace',
  tween:'tween','tween-port':'tweenport','tween-values':'tweenvalues',easing:'easing',
  'scene-state':'scenestate','resource-preloader':'preloader','resource-index':'resourceindex','resource-uid':'resourceuid',resource:'resource',shortcut:'shortcut',rectangle:'shape',resources:'resources',project:'project','scene-change':'scenechange',actions:'actions',
  affine:'affine',viewport:'viewport',renderer:'renderer',raster:'raster',webgl:'raster',coverage:'coverage',targets:'targets',
  parallax:'viewnode','legacy-parallax':'legacyParallax','parallax-scroll':'parallaxScroll','parallax-repeat':'parallaxRepeat','camera-follow':'cameraFollow',
  'screen-notifier':'screenNotifier','screen-enabler':'screenEnabler',
  'input-sensors':'inputSensors',
  camera:'viewnode',layer:'viewnode',control:'control','color-rect':'controlnode','ui-theme':'theme','ui-stylebox':'stylebox','ui-label-flow':'labelFlow','ui-box':'boxPaint',
  'ui-live-theme':'liveTheme','ui-label-settings':'labelSettings',
  'empty-space':'provider', boot:'boot', game:'game', index:'public'
}
const allowed={
  zipformat:['bytes','compression','files'],
  zipreader:['object','value','files','compression','zipformat'],
  zippacker:['object','files','compression','zipformat'],
  compressedfile:['compression'],compression:['value','fastlz'],fastlz:[],
  inputtext:['numbertext'],numbertext:[],hostinfo:['value','inputtext'],
  spacemath:['value','vectormath'],rotationmath:['value','vectormath','spacemath'],
  spacedata:['spacemath','value','affine','projectionmath'],projectionmath:['value','spacemath'],
  rotationcubic:['value','gamemath','spacemath','rotationmath'],boxmath:['value','spacemath'],spaceops:['value','spacemath'],
  touchbutton:['canvas','tree','ports','object','value','affine','shape','bitmap'],bitmap:['resource','value','image'],
  canvaslighting:['lights','lightshadows','canvasnormal','canvas','ports','affine','value'],
  canvasnormal:['ports','value'],
  lightshadows:['lights','affine','ports','value'],
  lights:['accessors','resource','canvas','ports','value'],
  canvastexture:['accessors','resources','ports','value'],
  polygon:['value','canvas','ports','triangulation','polygonskin'],
  canvasmesh:['canvas','ports','object','value','spacemath','resource'],
  canvasmulti:['canvasmesh','ports','value','spacemath','resource','affine','bytes'],
  polygonskin:['skeleton','canvas','value','affine'],
  skeleton:['canvas','tree','object','resource','value','affine'],
  accessors:[],particlesettings:['accessors','value'],
  gpuparticles:['accessors','particlesettings','material','value','affine','ports','canvas','object','tree','random','colorstatic','colormath'],
  remoteaffine:['affine'],remote:['object','tree'],remote2d:['canvas','remote','remoteaffine'],
  curvetexture:['curve','resources','ports','value','accessors'],
  line:['canvas','curve','value','ports','linegeometry'],linegeometry:['ports','value','curve'],
  customdraw:['value','affine','ports','region','drawgeometry','drawreplay','triangulation','boxPaint'],
  drawgeometry:['value','drawreplay','linegeometry'],triangulation:[],
  drawreplay:['affine','ports'],
  drawtext:['value','resource','font','customdraw','drawreplay','labelFlow'],
  lineraster:['viewport','ports'],
  packageboot:['boot','ports','simulation','packages'],
  collections:['value','object','spacedata'],
  packed:['bytes','value'],bytes:['value'],variantbinary:['bytes','value','varianttext'],marshalls:['bytes','variantbinary'],
  files:['compression','compressedfile','bytes','ports','object','value','variantbinary','tempfiles'],
  tempfiles:['object'],
  deepcopy:['value'],
  hashword:[],memberinfo:['hashword','search','value'],classdatabase:['memberinfo','value'],performance:['object','value'],
  varianthash:['hashword','value','varianttext','search','textvalues'],
  variantutility:['object','value','affine','colorstatic','scriptglobals','textvalues','varianttext','spacedata'],
  json:['resource','value','jsonreader','jsonnative','textvalues'],jsonreader:['textvalues'],jsonnative:['value','varianttext','jsonreader','textvalues'],textvalues:['value','varianttext','object','numbertext'],
  varianttext:['bytes','value','affine','spacedata'],configfile:['object','files','varianttext','value'],
  resourcesaver:['files','value','bytes','resourcegraph','resourcetext','resourcebinary'],
  resourcegraph:['value','varianttext'],resourcetext:['value','varianttext','resourcegraph','bytes'],
  resourcebinary:['value','varianttext','resourcegraph','bytes'],
  network:['object','tree','value','bytes','networkport','variantbinary','packetpeer'],networkport:[],
  packetpeer:['object','bytes','variantbinary'],multiplayerpeer:['object','packetpeer'],
  websocketmultiplayer:['multiplayerpeer','packetpeer','network','networkport','variantbinary'],
  scenemultiplayer:['object','multiplayerpeer','value','bytes','packetpeer','scenerpc','tree'],
  scenerpc:['scenemultiplayer','tree','multiplayerpeer','bytes','value','rpcdata','rpcmethods','scenesync'],
  rpcdata:['bytes','object','value','varianttext','variantbinary'],
  rpcmethods:['object','async','tree','variantbinary'],
  synchronizer:['tree','resource','object','value','variantbinary','scenesync'],
  scenesync:['tree','synchronizer','scenerpc','rpcdata','varianttext','scenespawn'],
  preloader:['tree','resource','value'],
  spawner:['tree','object','variantbinary','rpcdata','scenespawn'],
  scenespawn:['tree','spawner','synchronizer','scenerpc','scenesync','object','multiplayerpeer','rpcdata','bytes'],
  webrtc:['bytes','networkport','object','packetpeer','variantbinary'],
  webrtcmultiplayer:['webrtc','multiplayerpeer','packetpeer','variantbinary'],
  collectioncallbacks:['collections','async'],
  script:['object','resource','rpcmethods'],
  scriptmetadata:['object','collections'],
  time:['value'],gamemath:['value'],colormath:['value','colorstatic','vectormath'],vectormath:['value','gamemath'],rectmath:['value','vectormath'],translation:['localecore','localerules','translationdata','value','object','pseudo','localenames','localenumerals'],pseudo:[],
  localecore:['localescripts'],localescripts:[],localenames:[],localenumerals:[],localerules:['localecore'],translationdata:['resource','value','localecore','localerules'],engine:['object'],projectvalues:['value'],scriptglobals:['projectvalues','textvalues','engine','gamemath','object','value','random','time','translation','hostinfo','spacedata'],
  search:['value','scriptglobals'],textparse:['value','scriptglobals','search'],
  scriptconvert:['collections','value','scriptglobals'],
  music:['audio','audioport','value'],
  packages:['resources','tree','object'],async:['object'],
  polygonshape:['canvas','sensor','geometry','affine','value','ports','shape','collision','partition','oneway'],
  oneway:['canvas','value'],shapepairs:['object','canvas'],surface:['value','ports'],
  partition:['value'],polygonops:['value','partition'],
  geometryqueries:['value','partition','polygonops'],
  navigation:['canvas','object','resource','tree','value','affine','ports','navigationmap','navigationpath','navigationavoidance','navigationlink','partition'],
  navigationmap:['tree','value','object','affine','ports','navigationquery'],
  navigationgeometry:['resource','value'],
  navigationavoidance:['tree','canvas','value','object','navigationmap','navigationvelocity','navigationlink'],
  navigationlink:['value','object','navigationmap','navigationquery'],
  navigationlinknode:['tree','canvas','value','object','affine','ports','navigationmap','navigationlink'],
  navigationvelocity:['value'],
  navigationquery:['value'],navigationpath:['value','object','navigationquery'],
  navigationagent:['tree','object','canvas','value','navigation','navigationpath','navigationmap','navigationavoidance','navigationlinknode'],
  material:['resource'],
  shader:['resource','material','value','ports'],effects:['ports','raster','value'],
  noise:['resource','value'],
  colorstatic:['value'],
  font:['value','ports','affine'],label:['control','value','font','ports','affine','resource','object','rich','boxPaint','labelFlow','labelSettings'],
  labelSettings:['resource','value','font','ports'],
  labelFlow:['font'],
  linkButton:['button','control','affine','font','labelFlow','ui','value','ports'],
  referenceRect:['control','value','affine','ports'],
  foldable:['control','ui','object','value','affine','font','labelFlow','foldableGroup','ports'],
  foldableGroup:['foldable','object','resource','value'],
  split:['control','ui','splitLayout','value','affine','ports'],splitLayout:[],
  spinBox:['ui','textinput','node','control','object','value','affine','font','gamemath','scriptglobals','textparse','spinExpression','ports'],
  spinExpression:[],
  rich:['value','font','colorstatic'],theme:['value'],
  audio:['tree','canvas','object','resource','audioport','value','audiomix','audioeffects'],
  audioeffects:['audioeffectcore','audioport','audiotaps','audioreverb'],
  audioeffectcore:['resource','object','audioport'],audiotaps:['audioeffectcore','audioport','value'],
  audioreverb:['audioeffectcore','audioport'],
  audiomix:['value'],audiostreams:['audio','audioport','value','random'],
  pathfinding:['value','object','frontier'],frontier:[],
  particles:['accessors','canvas','object','tree','value','random','affine','ports'],
  boxPaint:['value','affine','ports','styleBase','ninePatch'],
  ninePatch:['value','region','ports'],styleTexture:['styleBase','value','ports'],
  styleBase:['resource','value','ports','ninePatch'],styleLine:['styleBase','value'],
  ui:['control','value','affine','region','ports','boxPaint','ninePatch'],button:['shortcut','control','tree','value','object','font','ui','ports','region','affine','bitmap','resource'],
  layout:['control','value','affine','ui','ports'],
  scroll:['control','value','affine','ui','tree','ports'],
  tabs:['control','value','affine','ui','ports','font'],
  option:['control','tree','button','ui','value','affine','ports','font','popupList','popupMenu'],
  popupList:['control','tree','ui','value','affine','ports','font'],
  popupMenu:['control','tree','window','object','value','ports','font','popupList','shortcut'],
  dialog:['window','viewport','object','tree','canvas','control','ui','button','label','textinput','font','value','affine','ports'],
  menuButton:['button','popupMenu','popupList','object','tree','affine','ports','value'],
  uiTree:['control','object','scroll','treeItem','treeLayout','treeDraw','value','font','ports','affine'],
  treeItem:['object','value','ports','uiTree'],
  treeLayout:['control','ui','treeItem','uiTree','value','font','region'],
  treeDraw:['control','ui','uiTree','treeLayout','treeItem','value','font','ports','affine'],
  itemlist:['control','ui','scroll','value','affine','ports','font','region'],
  range:['control','tree','value','affine','ui','ports','font'],
  colorField:['control','value','colorstatic','colormath','affine','range','ports'],
  picker:['control','ui','textinput','colorField','value','colorstatic','colormath','font','ports'],
  pickerButton:['button','picker','colorField','window','popupList','renderer','control','tree','affine','value','ui','ports'],
  textinput:['control','tree','object','value','affine','ui','ports','font'],
  textbuffer:['value'],
  textwrap:['font'],
  textedit:['control','tree','object','value','affine','ui','scroll','textbuffer','textwrap','ports','font'],
  random:['value'],geometry:['value','ports','affine','sweep'],sensor:['tree','value','object','canvas','collision','geometry','shape','ports','oneway','shapepairs'],collision:['canvas','object','ports','tree','value','shape','affine','oneway'],
  picking:['tree','ports','viewport','value','canvas','affine','sensor','collision','geometry'],
  window:['accessors','tree','viewport','value','resources','object','affine','world2d','ports'],
  world2d:['tree','resource','value'],
  curve:['resource','value','bezier'],bezier:['resource','value','gamemath','affine'],
  gradienttexture:['resources','curve','ports','value'],
  image:['value','bytes','imagecodec','resource'],imagecodec:['value','bytes'],
  imagetexture:['image','resources','ports','value'],
  path:['curve','canvas','tree','value'],
  inputSensors:['value','object'],
  indexedproperty:['value','colormath'],object:['indexedproperty','memberinfo'],clock:[],value:[],audioport:[], ports:['value','affine','viewport','audioport','tweenport','object','networkport','inputtext','inputSensors'], groupactions:['object','indexedproperty'], tree:['value','ports','object','resource','indexedproperty','groupactions','scenemultiplayer','rpcmethods'], scene:['value','tree','object','duplicate'],
  duplicate:['tree','object','collections'],
  simulation:['tree','ports','clock'], canvas:['accessors','value','tree','ports','affine','material','shader','object','customdraw','drawgeometry','drawtext','drawreplay','world2d'], node:['value','ports','tree','canvas','object','collision'],
  scenestate:['object','value'],resourceindex:['value'],resourceuid:[],resource:['object','deepcopy'],shortcut:['ports','resource'],shape:['value','resource','geometry','ports','affine','sweep'],resources:['tree','object','ports','resource','resourceindex','resourceuid','scenestate','value','files','image'],scenechange:['tree','object'],project:['tree','resources','object','ports','scenechange'],actions:['ports','value','object'],
  region:['ports','value'],atlas:['resources','value','region','ports'],frames:['resource','object','ports'],
  animatedtexture:['resources','ports','value','image'],noisetexture:['resources'],
  portabletexture:['resources','value'],
  tiles:['surface','canvas','object','ports','value','tiledata','tree','tilemeta','tilescenes'],tiledata:['resource','object','ports','value','tilemeta'],
  tilescenes:['canvas','affine','object','tree','value','resources','tiledata'],
  tilemap:['tiles','canvas','object','tree','value','tiledata','tilemeta'],
  tilemeta:['resource','object','value','ports','tree'],
  track:['value','gamemath','channel'],clip:['resource','channel','track','value','object'],
  player:['clip','channel','tree','object','audioport','value','gamemath','easing'],channel:['object','value','resource'],
  blendtree:['clip','player','tree','object','channel','resource','value','animationgraph'],
  animationgraph:['resource','value','object','curve'],animationstate:['animationgraph','object','resource','value','curve'],
  animationspace:['animationgraph','value','geometryqueries','object'],
  easing:[],tweenport:['value','object','affine','spacemath'],
  tweenvalues:['value','object','affine','spacemath','spaceops','colormath','tweenport'],
  tween:['value','object','channel','tweenport','tweenvalues','easing'],
  contact:['surface','value','object','canvas','ports','collision'],body:['surface','value','tree','canvas','ports','object','collision','contact','affine','physicsmaterial'],
  physicsmaterial:['resource'],platform:['body','tree','affine','contact','value'],
  rigid:['affine','canvas','body','object','contact','physicsmaterial','tree','value'],
  dynamics:['surface','rigid','affine','sensor','canvas','body','contact','sweep','value','geometry','physicsmaterial','narrow','tree','oneway','jointstep'],
  jointstep:['affine','body','contact','rigid','tree','value'],
  joint:['canvas','body','jointstep','tree','value'],
  jointnode:['body','joint','jointstep','value'],
  jointserver:['joint','object','value'],
  physicsserver:['rigid','object','platform','body','affine','contact','value','world2d','physicsmaterial','jointserver'],
  narrow:['value','ports','geometry','contact','sweep'],physics:['surface','tree','canvas','ports','value','body','sensor','geometry','narrow','contact','shape','object','collision','query','affine','platform','rigid','dynamics','oneway','sweep'],
  query:['surface','tree','canvas','ports','value','sensor','geometry','narrow','shape','object','collision','resource','affine','sweep'],
  sweep:['value','geometry'],
  spritesheet:['tree','ports','value','object'],
  spriteplayback:['tree','object','frames','ports'],
  sprite:['canvas','value','object','ports','region','frames','tree','spriteplayback','spritesheet'],
  affine:['ports','value','vectormath'],viewport:['affine','value','ports','object'],
  parallaxScroll:['value','ports'],parallaxRepeat:['ports','affine','value'],cameraFollow:['canvas','value'],
  screenNotifier:['canvas','tree','value','object','ports','affine'],screenEnabler:['screenNotifier','tree','object'],
  renderer:['value','affine','tree','canvas','ports','viewport','canvaslighting','parallaxRepeat','screenNotifier'],raster:['viewport','ports','coverage','targets','lineraster','effects','masktarget','triangulation'],coverage:['ports'],targets:['ports'],masktarget:['targets'],
  legacyParallax:['tree','canvas','viewnode','ports','affine','value','parallaxScroll','parallaxRepeat'],
  viewnode:['tree','object','canvas','ports','viewport','affine','value','parallaxScroll','parallaxRepeat','cameraFollow'],control:['tree','object','canvas','ports','affine','value','theme','stylebox','liveTheme'],controlnode:['control','value','ports'],
  liveTheme:['value','resource','stylebox'],
  stylebox:['object','value','theme','styleBase','styleLine'],
  provider:['value','ports'],boot:['ports','simulation'],game:['simulation','renderer','tree','viewport','ports'],
  public:[...new Set(Object.values(layer).filter(k=>k!=='public'))]
}
const files=list('engine','.ts')
const spatialFiles=list('engine/spatial','.ts')
const shared=new Set(['shortcut','variant-utility','godot-json','text-values','engine-state','collection-tags','color-math','vector-math','rect-math','game-math','actions','affine','async','bytes','packed','color-static','files','config-file','variant-text','variant-binary','marshalls','network','network-port','object','packages','ports','random','scene-change','time','translation','tree','timer','tween','value','viewport','webgl'])
shared.add('translation-data')
shared.add('pseudolocalization')
shared.add('astar-graph')
shared.add('astar-frontier')
shared.add('navigation-velocity')
for(const name of ['audio','audio-port','audio-server','audio-streams','audio-generator','interactive-music'])shared.add(name)
shared.add('audio-playlist')
shared.add('audio-effects')
shared.add('multiplayer-peer')
shared.add('websocket-multiplayer')
shared.add('scene-multiplayer')
shared.add('multiplayer-synchronizer')
shared.add('multiplayer-spawner')
shared.add('resource-preloader')
shared.add('webrtc')
shared.add('webrtc-multiplayer')
shared.add('compression')
shared.add('zip-reader')
shared.add('zip-packer')
shared.add('platform')
shared.add('group-actions')
shared.add('variant-hash')
shared.add('member-info')
shared.add('deep-copy')
shared.add('resource')
shared.add('resource-index')
shared.add('resource-uid')
shared.add('scene-state')
shared.add('class-database')
shared.add('performance')
shared.add('resource-saver')
shared.add('project-values')
shared.add('geometry-queries')
shared.add('astar-grid')
shared.add('remote-affine')
shared.add('remote-transform')
shared.add('accessors')
shared.add('particle-settings')
shared.add('curve')
shared.add('sprite-playback')
shared.add('sprite-sheet')
shared.add('sprite-frames')
for(const name of ['space-math','quaternion-math','quaternion-cubic','box-math','space-ops','space-data','projection-math'])shared.add(name)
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
      if(ts.isStringLiteral(spec)&&spec.text==='pako'){
        assert.equal(file,'compression.ts','external dependency: '+file)
        return
      }
      if(ts.isStringLiteral(spec)&&(spec.text==='planck'||spec.text==='@dimforge/rapier2d')){
        assert.ok(['overlap.ts','physics-geometry.ts','physics-space.ts','area.ts'].includes(file),'external dependency: '+file)
        return
      }
      if(spatial){
        assert.ok(ts.isStringLiteral(spec)&&/^\.\.?\/[a-z-]+(?:-[23]d)?\.js$/.test(spec.text),'external dependency: '+file)
        const local=spec.text.startsWith('./'),target=spec.text.split('/')[1].slice(0,-3)
        assert.ok(local?spatialFiles.includes(target+'.ts'):shared.has(target),'layer violation '+id+' -> '+target)
        refs.push({from:id,to:local?'spatial/'+target:target})
        return
      }
      assert.ok(ts.isStringLiteral(spec)&&/^\.\/[a-z-]+(?:-[23]d)?\.js$/.test(spec.text),'external dependency: '+file)
      const target=spec.text.slice(2,-3)
      assert.ok(allowed[layer[id]].includes(layer[target]),'layer violation '+id+' -> '+target)
      refs.push({from:id,to:target})
    }
    if(ts.isCallExpression(n)||ts.isNewExpression(n))assert.ok(n.expression.kind!==ts.SyntaxKind.ImportKeyword&&
        !['require','eval','Function'].includes(n.expression.getText(sf)),'dynamic dependency '+file)
    if(ts.isIdentifier(n)&&n.parent.name!==n)assert.ok(!['tt','wx','tap','window','document','process','globalThis','requestAnimationFrame'].includes(n.text),'host global '+n.text)
    // ResourceScope parses the URI scheme. Never allow an asset path in engine code.
    if(ts.isStringLiteralLike(n))assert.ok((file==='resources.ts'&&['res://','uid://','user://'].includes(n.text))||
        (file==='resource-uid.ts'&&['res://','uid://'].includes(n.text))||
        (['spatial/services.ts','files.ts','config-file.ts','string-parse.ts'].includes(file)&&['res://','user://'].includes(n.text))||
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
const windowMembers=entries.find(f=>f.id==='viewports').members
const dialogs=[new api.AcceptDialog(),new api.ConfirmationDialog()]
const popups=[new api.PopupMenu(),new api.PopupPanel(),...dialogs]
for(const popup of popups)assert.ok(popup instanceof api.Window)
const symbols=[]
function surface(name,spec){
  // Abstract entries also expose non-instantiable script types and resource APIs.
  const ctor=api[spec.runtime??(name==='Object'?'Node':name)]
  assert.equal(typeof ctor,'function','No runtime constructor for '+name)
  const subject=name==='ResourceUID'?new api.ResourceLoader().uid:
    name==='TranslationDomain'?new ctor(new api.TranslationServer()):
    ['NavigationServer2D','PhysicsServer2D','Geometry2D'].includes(name)?ctor:new ctor()
  for(const k of words(spec.statics)){
    const path=name+'.'+k
    // ResourceUID helpers resolve against this project's aliases, even for
    // ClassDB static binds. No process-wide loader is installed.
    assert.equal(typeof (name==='ResourceUID'?subject:ctor)[k],'function',path)
    symbols.push({kind:'static',path})
  }
  for(const [kind,key] of [['method','methods'],['hook','virtuals'],['field','properties'],['field','readonly'],['signal','signals']]){
    for(const k of words(spec[key])){
      const path=name+'.'+k
      if(name==='Window'&&['viewports','ui_dialog'].includes(windowMembers[path])){
        // The main host Window has no embedded window surface.
        for(const popup of windowMembers[path]==='ui_dialog'?dialogs:popups){
          if(kind==='method')assert.equal(typeof popup[k],'function',path)
          if(kind==='field')assert.ok(k in popup,path)
          if(kind==='signal')assert.ok(popup[k] instanceof api.Signal,path)
        }
        symbols.push({kind,path})
        continue
      }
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
assert.throws(()=>checkFile('files.ts',"import {inflate} from 'pako'"),/external dependency/)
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
              declaredSymbols:symbols.length,symbols,services,negativeFixtures:14,
              scope:'Source dependencies, direct globals and surface presence only. Behavior requires differential tests.'}
const output=path.resolve(process.argv[2]??path.join(home,'records/p4/boundaries.json'))
fs.mkdirSync(path.dirname(output),{recursive:true})
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n')
console.log('PASS',files.length,'modules',edges.length,'import/export edges',symbols.length,'manifest names',exported.length,'scene constructors',report.negativeFixtures,'invalid changes')
