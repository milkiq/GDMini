import assert from 'node:assert/strict'
import test from 'node:test'
import {Color,Control,FontFile,Game,Node2D,Rect2,Texture2D,Transform2D,Vector2,ViewportMapping,setTextMeasurer}
  from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y),box=(x,y,w,h)=>new Rect2(v(x,y),v(w,h))
const white=new Color(1,1,1),red=new Color(1,0,0),green=new Color(0,1,0),blue=new Color(0,0,1)
const texture=new Texture2D('res://ink.png','ink',32,32)
function drawing(paint,node=new Node2D()){
  node._draw=()=>paint(node)
  return new Game(node)
}
const record=paint=>drawing(paint).frame(1/60)
function valid(cmd){
  const {points,mesh}=cmd
  assert.equal(cmd.kind,'polygon')
  assert.ok(mesh.indices.length>0&&mesh.indices.length%3===0)
  assert.ok(mesh.indices.every(i=>Number.isInteger(i)&&i>=0&&i<points.length))
  assert.ok(points.every(p=>Number.isFinite(p.x+p.y)))
  if(mesh.colors)assert.equal(mesh.colors.length,points.length)
  if(mesh.uv)assert.equal(mesh.uv.length,points.length)
}

test('drawing methods validate the notification first and reject invalid geometry and time inputs',()=>{
  const item=new Control()
  for(const method of ['draw_dashed_line','draw_multiline','draw_multiline_colors','draw_polyline_colors',
    'draw_ellipse','draw_ellipse_arc','draw_primitive','draw_animation_slice','draw_end_animation',
    'draw_char','draw_char_outline','draw_multiline_string','draw_multiline_string_outline'])
    assert.throws(()=>item[method](),/draw notification/,method)
  const p=v(1,1),q=v(2,2)
  record(n=>{
    for(const dash of [0,-1,Infinity,NaN,1e-16])
      assert.throws(()=>n.draw_dashed_line(p,q,white,2,dash),RangeError)
    for(const a of [[],[p],[p,q,p]])assert.throws(()=>n.draw_multiline(a,white),/point pairs/)
    for(const a of [[],[red,blue,green]])assert.throws(()=>n.draw_multiline_colors([p,q,q,p],a),/one color/)
    for(const a of [[],[p,q,q,p,p]])assert.throws(()=>n.draw_primitive(a,[],[]),/one to four/)
    for(const count of [-1,2.5,65537,Infinity])assert.throws(()=>n.draw_ellipse_arc(p,3,2,0,1,count,red),/point count/)
    for(const length of [0,-1,Infinity,NaN])assert.throws(()=>n.draw_animation_slice(length,0,1),/positive length/)
    assert.throws(()=>n.draw_animation_slice(1,0,1,NaN),/finite times/)
    assert.throws(()=>n.draw_ellipse(q,NaN,12,red),/ellipse/)
    assert.throws(()=>n.draw_multiline([v(Infinity,0),p],white),RangeError)
  })
})

test('dash alignment compensates only at the ends, unaligned drops the incomplete last dash',()=>{
  const items=record(n=>{
    n.draw_dashed_line(v(),v(26,0),red,2,5)
    n.draw_dashed_line(v(),v(26,0),red,2,5,false)
    n.draw_dashed_line(v(24,0),v(),red,2,5)
    n.draw_dashed_line(v(0,4),v(0,5),blue,4,6)
    n.draw_dashed_line(v(),v(),white,1,2)
  })
  assert.equal(items.length,4)
  items.forEach(valid)
  const spans=item=>item.points.filter((_,i)=>i%2===0).map(p=>p.x)
  assert.deepEqual(spans(items[0]),[0,5.5,10.5,15.5,20.5,26])
  assert.deepEqual(spans(items[1]),[0,5,10,15,20,25])
  assert.deepEqual(spans(items[2]),[24,19.5,14.5,9.5,4.5,0])
  assert.deepEqual(items[3].points.map(p=>p.y),[4,4,5,5])
})

test('independent pairs never bridge a gap, polyline colors continue the last value and AA feathers keep RGB',()=>{
  const points=[v(),v(9,0),v(10,11),v(18,6)],colors=[red,green]
  const game=drawing(n=>{
    n.draw_multiline_colors(points,colors,2)
    n.draw_polyline_colors(points,colors,4)
    n.draw_polyline_colors([...points,points[0]],colors,2,true)
    n.draw_multiline_colors(points,[blue],3,true)
    n.draw_polyline_colors([v(),v(),v(10,0),v(10,0),v(0,0)],[],2)
  })
  const frame=game.frame(.01)
  frame.forEach(valid)
  points.fill(v(100,100))
  colors.length=0
  const [pairs,strip,loop,single,repeat]=game.frame(.01)
  assert.equal(pairs.points,frame[0].points)
  assert.deepEqual(pairs.mesh.colors,[red,red,red,red,green,green,green,green])
  assert.ok(pairs.mesh.indices.slice(0,6).every(i=>i<4)&&pairs.mesh.indices.slice(6).every(i=>i>=4))
  assert.deepEqual(strip.mesh.colors,[red,red,green,green,green,green,green,green])
  assert.equal(loop.points.length,20)
  assert.deepEqual(loop.points.slice(0,4),loop.points.slice(-4))
  assert.deepEqual(loop.mesh.colors[2],new Color(1,0,0,0))
  assert.deepEqual(loop.mesh.colors.at(-1),new Color(0,1,0,0))
  assert.ok(single.mesh.colors.every(c=>c.b===1&&(c.a===1||c.a===0)))
  assert.deepEqual(repeat.color,white)
})

test('ellipses use 64 segments, clamp signed turns and fill an oversized outline',()=>{
  const items=record(n=>{
    n.draw_ellipse(v(3,5),20,10,green)
    n.draw_ellipse(v(),20,10,red,false,40)
    n.draw_ellipse(v(),20,10,red,true,-1,true)
    n.draw_ellipse_arc(v(),8,4,0,20,9,white,2)
    n.draw_ellipse_arc(v(),8,4,0,-20,9,white,2)
    n.draw_ellipse_arc(v(),8,4,0,1,0,white)
    n.draw_ellipse_arc(v(),8,4,1,1,4,white)
    n.draw_ellipse(v(),20,10,blue,false,0)
  })
  assert.equal(items.length,5)
  items.forEach(valid)
  const [fill,big,aa,positive,negative]=items
  assert.deepEqual(fill.points[0],v(3,5))
  assert.equal(fill.mesh.indices.length,64*3)
  assert.deepEqual(fill.points[1],v(23,5))
  assert.deepEqual(big.points[1],v(40,0))
  assert.equal(aa.points.length,129)
  assert.deepEqual(aa.points[1],v(19.6875,0))
  assert.equal(aa.mesh.colors[2].a,0)
  assert.equal(positive.mesh.indices.length,8*6)
  assert.ok(positive.points[4].y>0&&negative.points[4].y<0)
})

test('primitive topology, fallback color and missing UVs follow the four-vertex GLES draw',()=>{
  const path=[v(),v(20,0),v(20,12),v(0,12)],colors=[red,blue],uv=[v(0,1),v(1,1)]
  const items=record(n=>{
    for(let i=1;i<=4;i++)n.draw_primitive(path.slice(0,i),colors,uv,texture)
    n.draw_primitive(path,[],[])
    path.length=colors.length=uv.length=0
  })
  items.forEach(valid)
  const [point,line,triangle,quad,plain]=items
  assert.deepEqual(point.color,red)
  assert.deepEqual(line.mesh.colors,[red,red,blue,blue])
  assert.deepEqual(triangle.mesh.indices,[0,1,2])
  assert.deepEqual(quad.mesh.indices,[0,1,2,0,2,3])
  assert.deepEqual(quad.mesh.colors,[red,blue,red,red])
  assert.deepEqual(quad.mesh.uv,[v(0,1),v(1,1),v(),v()])
  assert.equal(quad.mesh.texture,texture)
  assert.deepEqual(plain.mesh.colors,[white,white,white,white])
})

test('one-pixel lines and points track scale and DPR without invalidating the draw cache',()=>{
  let visits=0
  const node=new Node2D()
  node.scale=v(2,4)
  const game=drawing(n=>{
    visits++
    n.draw_set_transform(v(3,4),0,v(3,7))
    n.draw_multiline([v(),v(20,0),v(),v(0,10)],red)
    n.draw_primitive([v(7,8)],[],[])
  },node)
  const [line,point]=game.frame(.01)
  assert.equal(line.points[1].y-line.points[0].y,1)
  assert.equal(line.points[5].x-line.points[4].x,1)
  assert.equal(point.points[2].x-point.points[0].x,1)
  assert.deepEqual(line.transform.slice(-2),[6,16])
  node.position=v(10,8)
  const [moved]=game.frame(.01)
  assert.equal(moved.points,line.points)
  assert.deepEqual(moved.transform.slice(-2),[16,24])
  game.viewport.setDisplay(new ViewportMapping(100,100,200,400,'ignore'))
  const [small,smallPoint]=game.frame(.01)
  assert.equal(small.points[1].y-small.points[0].y,.25)
  assert.equal(small.points[5].x-small.points[4].x,.5)
  assert.equal(smallPoint.points[2].x-smallPoint.points[0].x,.5)
  assert.equal(point.points[2].x-point.points[0].x,1)
  assert.equal(visits,1)
})

test('slice offsets wrap in both directions, transform changes in skipped slices do not leak',()=>{
  let calls=0
  const n=new Node2D()
  const game=drawing(node=>{
    calls++
    node.draw_set_transform(v(5,2))
    node.draw_rect(box(1,1,3,3),white)
    node.draw_animation_slice(1,0,.5,.25)
    node.draw_set_transform_matrix(new Transform2D(v(1,0),v(0,1),v(14,0)))
    node.draw_rect(box(1,1,3,3),red)
    node.draw_animation_slice(1,.5,1,.25)
    node.draw_rect(box(1,1,3,3),blue)
    node.draw_animation_slice(1,0,.5,-.25)
    node.draw_rect(box(1,1,3,3),green)
    node.draw_animation_slice(1,0,0)
    node.draw_set_transform(v(90,80))
    node.draw_end_animation()
    node.draw_rect(box(2,1,3,3),white)
  },n)
  const first=game.frame(.125),atBegin=game.frame(.125),atEnd=game.frame(.5),wrapped=game.frame(.5)
  assert.deepEqual(first.map(c=>c.color),[white,blue,green,white])
  assert.deepEqual(atBegin.map(c=>c.color),[white,red,white])
  assert.deepEqual(first.map(c=>c.transform[4]),[6,6,6,7])
  assert.deepEqual(atBegin.map(c=>c.transform[4]),[6,15,16])
  assert.deepEqual(atEnd,first)
  assert.deepEqual(wrapped,atBegin)
  assert.equal(calls,1)
  n.queue_redraw();n.queue_redraw()
  game.frame(.125)
  assert.equal(calls,2)
})

test('slice boundaries prevent textured triangles from batching across hidden ranges',()=>{
  const points=[v(),v(4,0),v(0,4)],uv=[v(),v(1,0),v(0,1)]
  const game=drawing(n=>{
    const tri=()=>n.draw_colored_polygon(points,white,uv,texture)
    tri();tri()
    n.draw_animation_slice(1,0,.5)
    tri()
    n.draw_end_animation()
    tri()
  })
  assert.deepEqual(game.frame(.25).map(c=>c.points.length),[6,3,3])
  assert.deepEqual(game.frame(.25).map(c=>c.points.length),[6,3])
})

test('single code points, paragraph baselines, wrapping, trim flags and invalid layouts',()=>{
  const undo=setTextMeasurer(()=>10,true),font=new FontFile()
  try{
    const rows=record(n=>{
      n.draw_char(font,v(3,40),'😀')
      n.draw_char_outline(font,v(3,40),'Q')
      n.draw_char_outline(font,v(3,40),'P',16,2,green)
      n.draw_multiline_string(font,v(10,60),'AB\nC',1,40)
      n.draw_multiline_string_outline(font,v(10,120),'ABCDE',2,20,16,2,1,red,5)
      n.draw_multiline_string(font,v(10,200),'A B C',0,25,16,2,white,19)
      n.draw_multiline_string(font,v(10,200),'hidden',0,-1,16,0)
      n.draw_multiline_string(font,v(10,200),'',0,-1,16)
    })
    const glyphs=rows.map(c=>c.texture.asset.split(':').at(-1))
    assert.deepEqual(glyphs,['😀','Q','P','A','B','C','A','B','C','D','A','B'])
    assert.ok(rows[1].texture.asset.startsWith('\0g:16:0:'))
    assert.ok(rows[2].texture.asset.startsWith('\0g:16:2:'))
    assert.deepEqual(rows[3].offset,v(18,41))
    assert.deepEqual(rows[5].offset,v(23,64))
    assert.equal(rows[8].offset.y-rows[6].offset.y,23)
    record(n=>{
      for(const ch of ['','XY','e\u0301'])assert.throws(()=>n.draw_char(font,v(),ch),/one Unicode/)
      assert.throws(()=>n.draw_char_outline(font,v(),'Z',16,-2),/outline/)
      assert.throws(()=>n.draw_char(font,v(),'Z',16,red,1.5),/oversampling/)
      assert.throws(()=>n.draw_multiline_string(font,v(),'A',3),/alignment/)
      assert.throws(()=>n.draw_multiline_string(font,v(),'A',0,-1,16,1,red,32),/layout/)
      assert.throws(()=>n.draw_multiline_string(font,v(),'A',0,-1,16,1,red,3,3,2),/left-to-right/)
      assert.throws(()=>n.draw_char(new FontFile('',[],true),v(),'A'),/Unbaked/)
    })
  }finally{undo()}
})
