import test from 'node:test'
import assert from 'node:assert/strict'
import {Color,RichTextEffect,RichTextLabel,Vector2} from '@gdmini/engine2d'

const glyph=[9,10,[[1,0,0,1]]]
function font(size=10,asset='normal'){
  const width=size
  const letter=size===10?glyph:[size,size,[[1,0,0,1]]]
  return {size,units:1,height:size+2,ascent:size-1,pages:[asset],
    glyphs:{1:[[0,0,0,width-1,size,0,1-size]],2:[[]]},
    runs:Object.fromEntries([...Array.from('ABCe[]!').map(ch=>['|'+ch,letter]),['| ',[4,4,[[2,0,0,1]]]]])}
}
function make(){
  const rich=new RichTextLabel({font:font(),richFonts:{'bold@10':font(10,'bold'),'italics@10':font(10,'italic'),
    'bold_italics@10':font(10,'boldItalic'),'normal@20':font(20,'large')}})
  rich.size=new Vector2(100,150)
  rich.autowrap_mode=0
  rich.bbcode_enabled=true
  return rich
}
function draw(rich){
  const out=[]
  rich.drawCommands([1,0,0,1,0,0],out)
  return out
}

test('Runtime pushes use a separate formatting stack, including nested contexts and literal markup',()=>{
  const r=make()
  r.text='A'
  r.push_context()
  r.push_color(new Color(1,0,0))
  r.push_bold()
  r.add_text('B')
  r.push_italics()
  r.add_text('C')
  r.pop_context()
  r.append_text('[i]A[/i]')
  r.add_text('[B]')
  assert.equal(r.text,'A')
  assert.equal(r.get_parsed_text(),'ABCA[B]')
  const items=draw(r)
  assert.deepEqual(items.map(c=>c.texture.asset),['normal','bold','boldItalic','italic','normal','normal','normal'])
  assert.deepEqual(items[1].tint,new Color(1,0,0))
  assert.deepEqual(items[3].tint,new Color(1,1,1))
  r.clear()
  assert.equal(r.text,'A')
  assert.equal(r.get_parsed_text(),'')
  assert.equal(r.get_content_height(),0)
  r.bbcode_enabled=false
  r.parse_bbcode('[b]C[/b]')
  assert.equal(r.get_parsed_text(),'C')
  r.text=''
  assert.equal(r.get_parsed_text(),'')
})

test('Mixed fonts share a baseline and inline colors and decorations use independent extents',()=>{
  const r=make()
  r.text='[color=red]A[/color][font_size=20][u color=#0f0]B[/u][/font_size][s][bgcolor=#00f8]C[/bgcolor][/s]'
  const cmds=draw(r),images=cmds.filter(c=>c.kind==='image'),rects=cmds.filter(c=>c.kind==='rect')
  assert.deepEqual(images.map(c=>[c.texture.asset,c.offset.y]),[['normal',10],['large',0],['normal',10]])
  assert.deepEqual(images[0].tint,new Color(1,0,0))
  assert.equal(r.get_line_height(0),22)
  assert.deepEqual(rects[0].color,new Color(0,1,0))
  assert.equal(rects[0].size.x,20)
  assert.deepEqual(rects[1].color,new Color(0,0,1,8/15))
  assert.deepEqual(rects[2].color,new Color(1,1,1,.5))
})

test('Paragraph alignments, soft breaks, explicit breaks and source offsets are distinct',()=>{
  const r=make()
  r.text='[center]A[/center][right]B[br]CC[/right]\nA\n'
  assert.equal(r.get_parsed_text(),'AB\rCC\nA\n')
  assert.deepEqual(draw(r).filter(c=>c.kind==='image').map(c=>c.offset.x),[45,90,80,90,0])
  assert.deepEqual([r.get_line_count(),r.get_paragraph_count(),r.get_visible_line_count(),r.get_visible_paragraph_count()],[5,4,4,3])
  assert.deepEqual([r.get_character_line(3),r.get_character_paragraph(3)],[2,1])
  assert.equal(r.get_character_line(50),-1)
  assert.equal(r.get_paragraph_offset(2),36)
  r.text='A B C'
  r.size=new Vector2(12,23)
  r.autowrap_mode=3
  assert.equal(r.get_line_count(),3)
  assert.equal(r.get_visible_line_count(),2)
  assert.equal(r.get_character_line(1),0)
  assert.equal(r.get_character_line(2),1)
})

test('Truncation does not erase nested effects, decoration width or hidden source text',()=>{
  class TestEffect extends RichTextEffect {
    bbcode='custom'
    _process_custom_fx(fx){
      fx.offset=new Vector2(Number(fx.env.get('dx')),fx.relative_index)
      return true
    }
  }
  const r=make()
  r.install_effect(new TestEffect())
  r.text='[u][custom dx=2]ABC[/custom][/u]'
  r.visible_characters_behavior=1
  r.visible_characters=2
  const [a,b,rule]=draw(r)
  assert.deepEqual([a.offset.x,a.offset.y,b.offset.x,b.offset.y],[2,0,12,1])
  assert.equal(rule.size.x,20)
  assert.equal(r.get_total_character_count(),3)
  assert.equal(r.get_parsed_text(),'ABC')
  assert.throws(()=>r.push_font_size(0),/font size/)
  assert.throws(()=>r.push_paragraph(1,1),/alignment/)
  r.text='[table=3]A[/table]'
  assert.throws(()=>r.get_parsed_text(),/Unsupported BBCode/)
})
