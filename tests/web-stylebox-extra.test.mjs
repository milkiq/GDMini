import test from 'node:test'
import assert from 'node:assert/strict'
import {AtlasTexture, Color, Control, Game, HSeparator, Panel, PanelContainer, Rect2, StyleBoxLine,
        StyleBoxTexture, Vector2, VSeparator} from '@gdmini/engine2d'

const identity=[1,0,0,1,0,0]
const sheet={asset:'sheet',width:32,height:24}
const region=(x,y,w,h)=>new Rect2(new Vector2(x,y),new Vector2(w,h))
function draw(node){
  const out=[]
  node.drawCommands(identity,out)
  return out
}
function patch(){
  const box=new StyleBoxTexture()
  box.texture=new AtlasTexture(sheet,[3,4,20,12],true)
  box.region_rect=region(2,1,12,10)
  box.texture_margin_left=2
  box.texture_margin_top=1
  box.texture_margin_right=3
  box.texture_margin_bottom=3
  return box
}
function panel(box,w,h){
  const node=new Panel()
  node.size=new Vector2(w,h)
  node.add_theme_stylebox_override('panel',box)
  return node
}

test('texture margins drive layout, expansion only changes paint, duplicates own their array data',()=>{
  const box=patch()
  const card=new PanelContainer()
  card.size=new Vector2(40,30)
  const child=new Control()
  child.custom_minimum_size=new Vector2(10,8)
  card.add_child(child)
  card.add_theme_stylebox_override('panel',box)
  const game=new Game(card)
  game.frame(1/60)
  assert.deepEqual(card.get_minimum_size(),new Vector2(15,12))
  assert.deepEqual(child.position,new Vector2(2,1))
  const original=draw(card)
  let events=0
  box.changed.connect(()=>events++)
  box.texture=box.get_texture()
  box.set_region_rect(region(2,1,12,10))
  box.set_modulate(new Color(1,1,1,1))
  assert.equal(events,0)
  box.set_expand_margin_all(4)
  box.set_texture_margin(1,5)
  box.content_margin_left=7
  assert.equal(events,3)
  game.frame(1/60)
  assert.deepEqual(card.get_minimum_size(),new Vector2(20,16))
  assert.deepEqual(child.position,new Vector2(7,5))
  assert.deepEqual(child.size,new Vector2(30,22))
  assert.deepEqual(draw(card)[0].offset,new Vector2(-4,-4))
  assert.deepEqual(original[0].offset,new Vector2())
  const copy=box.duplicate()
  assert.equal(copy.texture,box.texture)
  copy.set_texture_margin_all(1)
  copy.set_content_margin_all(-1)
  copy.expand_margin_left=0
  assert.deepEqual(copy.get_offset(),new Vector2(1,1))
  assert.equal(box.expand_margin_left,4)
  assert.deepEqual(box.get_offset(),new Vector2(7,5))
  box.texture=null
  assert.deepEqual(draw(card),[])
})

test('atlas nine-patch tiles independently and omitting center keeps both sets of edges',()=>{
  const box=patch()
  const node=panel(box,31,21)
  box.set_h_axis_stretch_mode(StyleBoxTexture.AXIS_STRETCH_MODE_TILE)
  box.set_v_axis_stretch_mode(StyleBoxTexture.AXIS_STRETCH_MODE_TILE_FIT)
  box.set_modulate(new Color(.25,.5,.75,1))
  const cmds=draw(node)
  assert.equal(cmds.length,30)
  assert.deepEqual(cmds[0].texture.source,[5,5,2,1])
  assert.deepEqual(cmds[5].texture.source,[14,5,3,1])
  assert.deepEqual(cmds[7].texture.source,[7,6,7,6])
  assert.deepEqual(cmds[10].texture.source,[7,6,5,6])
  assert.ok(Math.abs(cmds[10].size.y-17/3)<1e-5)
  assert.deepEqual(cmds.at(-1).texture.source,[14,12,3,3])
  assert.ok(cmds.every(c=>c.tint.equals(box.modulate_color)))
  box.draw_center=false
  assert.equal(draw(node).length,18)
})

test('small destinations honor the leading margin, overlap reverses a stretched source',()=>{
  const box=patch()
  const node=panel(box,3,3)
  const corners=draw(node)
  assert.deepEqual(corners.map(c=>c.texture.source),[
    [5,5,2,1],[16,5,1,1],[5,13,2,2],[16,13,1,2]])
  box.texture_margin_left=8
  box.texture_margin_right=6
  node.size=new Vector2(23,14)
  const mid=draw(node)[4]
  assert.equal(mid.flipH,true)
  assert.equal(mid.size.x,9)
  assert.deepEqual(mid.texture.source,[11,6,2,6])
})

test('atlas clipping precedes expansion, and a nonintersecting crop cannot sample neighbor cells',()=>{
  const box=patch()
  box.set_texture_margin_all(0)
  box.region_rect=region(-2,-1,10,5)
  box.set_expand_margin_all(1)
  const node=panel(box,30,25)
  const [img]=draw(node)
  assert.deepEqual(img.offset,new Vector2(5,4))
  assert.deepEqual(img.size,new Vector2(26,22))
  assert.deepEqual(img.texture.source,[3,4,8,4])
  box.region_rect=region(20,1,5,4)
  assert.deepEqual(draw(node),[])
})

test('separator defaults, growth and orientation follow 4.8 independently of widget minimum size',()=>{
  const line=new StyleBoxLine()
  const row=new HSeparator(),col=new VSeparator()
  row.size=new Vector2(40,11)
  col.size=new Vector2(11,40)
  assert.ok(row.get_theme_stylebox('separator') instanceof StyleBoxLine)
  assert.equal(col.get_theme_stylebox('separator').vertical,true)
  assert.deepEqual(draw(row)[0].size,new Vector2(42,1))
  assert.deepEqual(draw(col)[0].transform,[1,0,0,1,5,-1])
  line.thickness=3
  line.grow_begin=2
  line.grow_end=3
  line.color=new Color(1,0,0,1)
  row.add_theme_stylebox_override('separator',line)
  assert.deepEqual(line.get_offset(),new Vector2(0,1.5))
  assert.deepEqual(row.get_minimum_size(),new Vector2(3,4))
  const h=draw(row)[0]
  assert.deepEqual(h.size,new Vector2(45,3))
  assert.deepEqual(h.transform,[1,0,0,1,-2,4])
  const copy=line.duplicate()
  copy.set_vertical(true)
  copy.set_grow_end(-1)
  col.add_theme_stylebox_override('separator',copy)
  assert.deepEqual(copy.get_offset(),new Vector2(1.5,0))
  assert.deepEqual(draw(col)[0].size,new Vector2(3,41))
  assert.deepEqual(draw(col)[0].transform,[1,0,0,1,4,-2])
  assert.equal(line.vertical,false)
  copy.thickness=-3
  assert.deepEqual(copy.get_minimum_size(),new Vector2())
})
