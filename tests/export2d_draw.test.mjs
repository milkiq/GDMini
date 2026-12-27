import assert from 'node:assert/strict'
import test from 'node:test'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const api=await import(pathToFileURL(resolve(process.env.GDMINI_DIST??'dist','index.js')))
const {Node2D,Game,Transform2D,Vector2,Rect2,Color,Texture2D,AtlasTexture,
  FontFile,textureSize,fontStringSize,setTextMeasurer,Polygon2D}=api
const v=(x,y)=>new Vector2(x,y),rect=(x,y,w,h)=>new Rect2(v(x,y),v(w,h))
const white=new Color(1,1,1),ink=new Color(.25,.5,.75,.5)
const texture=new Texture2D('res://paper.png','paper',64,32)
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-5,actual+' != '+expected)
const pose=(item,expected)=>item.transform.forEach((x,i)=>close(x,expected[i]))
function draw(fn){
  const node=new Node2D()
  node._draw=()=>fn(node)
  return new Game(node).frame(1/60)
}

test('custom commands cache the local pose, reset between notifications and keep inherited color out of the cache',()=>{
  const parent=new Node2D(),node=new Node2D()
  parent.position=v(30,20)
  parent.add_child(node)
  let visits=0
  node.draw.connect(()=>node.draw_rect(rect(0,0,5,5),white))
  node._draw=()=>{
    visits++
    node.draw_set_transform(v(3,-4),0,v(-2,3))
    node.draw_texture(texture,v(-8,-4),ink)
    node.draw_set_transform_matrix(new Transform2D(v(2,1),v(.5,3),v(20,22)))
    node.draw_rect(rect(2,3,4,5),white)
  }
  const game=new Game(parent)
  const a=game.frame(1/60)
  assert.deepEqual(a.map(c=>c.kind),['rect','image','rect'])
  pose(a[0],[1,0,0,1,30,20]);pose(a[1],[-2,0,0,3,33,16]);pose(a[2],[2,1,.5,3,55.5,53])
  assert.deepEqual(a[1].offset,v(-8,-4))
  parent.position=v(10,15)
  node.modulate=new Color(1,.5,1,.5)
  for(let i=0;i<3;i++){
    const b=game.frame(.016)
    pose(b[1],[-2,0,0,3,13,11])
    assert.deepEqual(b[1].tint,new Color(.25,.25,.75,.25))
    assert.equal(visits,1)
  }
  node.queue_redraw();node.queue_redraw()
  pose(game.frame(1/60)[0],[1,0,0,1,10,15])
  assert.equal(visits,2)
  node.visible=false
  assert.equal(game.frame(1/60).length,0)
  node.visible=true
  assert.equal(game.frame(1/60).length,3)
  assert.equal(visits,3)
  for(const key of ['draw_line','draw_rect','draw_circle','draw_arc','draw_polyline','draw_polygon','draw_colored_polygon',
    'draw_texture','draw_texture_rect','draw_texture_rect_region','draw_set_transform','draw_set_transform_matrix',
    'draw_string','draw_string_outline'])assert.throws(()=>node[key](),/draw notification/,key)
})

test('atlas rectangles preserve logical size, nested source cuts, mirrored extents, transpose and partial tiles',()=>{
  const atlas=new AtlasTexture(texture,[4,6,16,12],true)
  assert.deepEqual(textureSize({width:2,height:3}),v(2,3))
  assert.deepEqual(atlas.get_size(),v(16,12))
  const [cut,transpose,...tiles]=draw(node=>{
    node.draw_texture_rect_region(atlas,rect(7,8,-40,20),rect(1,2,4,5),ink)
    node.draw_texture_rect(texture,rect(10,4,20,10),false,white,true)
    node.draw_texture_rect(atlas,rect(2,3,19,14),true)
  })
  assert.deepEqual(cut.texture.source,[5,8,4,5])
  assert.deepEqual(cut.size,v(40,20))
  assert.equal(cut.flipH,true)
  assert.equal(cut.tint,ink)
  pose(transpose,[0,1,1,0,10,4])
  assert.deepEqual(tiles.map(t=>t.texture.source),[[4,6,16,12],[4,6,3,12],[4,6,16,2],[4,6,3,2]])
  assert.deepEqual(tiles[3].offset,v(18,15))
  assert.throws(()=>draw(node=>node.draw_texture_rect_region(texture,rect(0,0,4,4),rect(63,31,2,2))),/outside/)
})

test('adjacent paper triangles batch, snapshot UVs and respect transform and painter order',()=>{
  const points=[v(5,5),v(20,6),v(3,12),v(18,14)],uv=[v(0,0),v(1,0),v(0,1),v(1,1)]
  const a=draw(node=>{
    const tri=indices=>node.draw_colored_polygon(indices.map(i=>points[i]),white,indices.map(i=>uv[i]),texture)
    tri([0,1,2]);tri([1,3,2])
    node.draw_texture(texture,v(0,0))
    tri([0,1,2])
    node.draw_set_transform(v(4,2))
    tri([1,3,2])
    node.draw_polygon([points[0],points[1],points[3],points[2]],[ink,white,white,ink],uv,texture)
  })
  points[0]=uv[0]=v(8,9)
  assert.deepEqual(a.map(c=>c.kind),['polygon','image','polygon','polygon','polygon'])
  assert.deepEqual(a[0].mesh.indices,[0,1,2,3,4,5])
  assert.equal(a[0].mesh.texture,texture)
  assert.deepEqual(a[0].mesh.uv,[v(0,0),v(1,0),v(0,1),v(1,0),v(1,1),v(0,1)])
  assert.deepEqual(a[0].points[0],v(5,5))
  pose(a[3],[1,0,0,1,4,2])
  assert.equal(a[4].mesh.indices.length,6)
  assert.deepEqual(a[4].mesh.uv[0],v(0,0))
  assert.deepEqual(a[4].mesh.colors,[ink,white,white,ink])
  assert.throws(()=>draw(n=>n.draw_polygon(points,[white,ink])),/vertex count/)
})

test('ink strokes, circular caps, closed seams and full arcs generate indexed antialias coverage',()=>{
  const points=[v(0,0),v(0,0),v(14,0),v(14,12),v(0,12),v(0,0),v(14,0)]
  const a=draw(node=>{
    node.draw_line(v(0,0),v(20,0),ink,2.5,true)
    node.draw_polyline(points,ink,4,true)
    node.draw_circle(v(8,9),5,ink,true,-1,true)
    node.draw_arc(v(12,12),10,0,2*Math.PI,40,ink,4,true)
    node.draw_circle(v(12,12),10,ink,false,3)
    node.draw_line(v(4,4),v(4,4),ink,3,true)
    node.draw_arc(v(0,0),10,0,1,1,ink)
    node.draw_polyline([],white)
  })
  assert.equal(a.length,5)
  assert.equal(a[1].points.length,4*4)
  assert.equal(a[3].points.length,39*4)
  for(const c of a){
    assert.ok(c.mesh.indices.length>0&&c.mesh.indices.length%3===0)
    assert.ok(c.mesh.indices.every(i=>Number.isInteger(i)&&i>=0&&i<c.points.length))
    assert.ok(c.points.every(p=>Number.isFinite(p.x+p.y)))
  }
  for(const c of a.slice(0,4)){
    assert.equal(c.mesh.colors.length,c.points.length)
    assert.ok(c.mesh.colors.some(k=>k.a===0)&&c.mesh.colors.some(k=>k.a===1))
  }
})

test('custom text agrees with font measurement, centering, baseline, outline and baked glyph offsets',()=>{
  const undo=setTextMeasurer((ch,size)=>ch==='A'?size*.5:size,true)
  try{
    const font=new FontFile('res://local.woff2')
    assert.deepEqual(font.get_string_size('A字',0,-1,20),v(30,29))
    assert.deepEqual(fontStringSize(font,'A字',0,-1,20),v(30,29))
    const a=draw(node=>{
      node.draw_string_outline(font,v(-50,40),'A字',1,100,20,4,ink)
      node.draw_string(font,v(-50,40),'A字',1,100,20,white)
      node.draw_string(font,v(0,40),'A字',2,100,20)
    })
    assert.equal(a.length,6)
    assert.ok(a[0].texture.asset.startsWith('\0g:20:4:'))
    assert.ok(a[1].texture.asset.endsWith(':字'))
    assert.deepEqual(a[0].offset,v(-21,13))
    assert.deepEqual(a[2].offset,v(-17,17))
    assert.deepEqual(a[4].offset,v(68,17))
    assert.deepEqual(a[0].tint,ink)
    const baked=new FontFile('res://font.ttf',[{size:20,units:1,height:24,ascent:18,pages:['page'],
      runs:{'|A':[11,11,[[1,0,0]]]},glyphs:{1:[[0,10,12,8,9,-1,-10]]}}])
    const [glyph]=draw(node=>node.draw_string(baked,v(4,20),'A',0,-1,20))
    assert.deepEqual(glyph.texture.source,[10,12,8,9])
    assert.deepEqual(glyph.offset,v(3,10))
    assert.deepEqual(baked.get_string_size('A',0,-1,20),v(11,24))
  }finally{undo()}
})

test('antialiased rectangles keep a solid interior or an empty center, including thick outlines',()=>{
  const a=draw(node=>{
    node.draw_rect(rect(9,7,-8,-6),ink,true,-1,true)
    node.draw_rect(rect(1,1,8,6),ink,false,2,true)
    node.draw_rect(rect(1,1,8,6),ink,false,8,true)
  })
  assert.deepEqual(a.map(c=>c.points.length),[8,16,8])
  assert.deepEqual(a[0].points[0],v(1.5,1.5))
  assert.deepEqual(a[2].points[1],v(-3.5,-3.5))
  for(const c of a)assert.equal(c.points.length,c.mesh.colors.length)
})

test('Polygon2D submits a stable UV snapshot for the spotlight shader',()=>{
  const polygon=new Polygon2D(),uv=[v(0,0),v(1,0),v(1,1),v(0,1)]
  polygon.polygon=[v(-190,-60),v(-110,-60),v(150,474),v(-130,474)]
  polygon.set_uv(uv)
  uv.length=0;polygon.get_uv()[0]=v(9,9)
  const frame=new Game(polygon).frame(0)
  assert.deepEqual(frame[0].uv,[v(0,0),v(1,0),v(1,1),v(0,1)])
})
