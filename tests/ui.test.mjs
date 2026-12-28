import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {Button, Color, Control, Game, HBoxContainer, InputEventScreenTouch, Label, Panel,
        TextureRect, Vector2, VBoxContainer} from '@gdmini/engine2d'

function gameWith(control,width,height){
  control.size=new Vector2(width,height)
  return new Game(control)
}

test('esbuild omits text and control modules that an entry never imports',async()=>{
  const engine=fileURLToPath(new URL('../dist/index.js',import.meta.url))
  for(const [name,expected] of [['Game',[]],['Panel',['ui']],['HBoxContainer',['ui']],
      ['TextureRect',['ui']],['Label',['font','label']],['Button',['font','ui','ui-button']]]){
    const result=await build({
      stdin:{contents:"export {"+name+"} from '@gdmini/engine2d'"},
      alias:{'@gdmini/engine2d':engine},bundle:true,format:'esm',platform:'neutral',
      minify:true,metafile:true,write:false
    })
    const modules=Object.entries(Object.values(result.metafile.outputs)[0].inputs)
      .filter(([path,info])=>/(?:^|\/)(?:font|label|ui|ui-button)\.js$/.test(path)&&info.bytesInOutput)
      .map(([path])=>path.split('/').at(-1).slice(0,-3)).sort()
    assert.deepEqual(modules,expected,name)
  }
})

test('box distributes excess, freezes minimums, supports hide, reverse and shrink',()=>{
  const box=new HBoxContainer()
  const children=[52,10,5].map((width,index)=>{
    const c=new Control()
    c.name='child'+index
    c.custom_minimum_size=new Vector2(width,9)
    c.size_flags_horizontal=3
    c.size_flags_vertical=4
    c.size_flags_stretch_ratio=index===1?2:1
    c.layout_mode=2
    box.add_child(c)
    return c
  })
  const game=gameWith(box,100,22)
  game.frame(0)
  const [a,b,c]=children
  assert.equal(box.is_vertical(),false)
  assert.deepEqual(box.get_minimum_size(),new Vector2(75,9))
  assert.deepEqual(children.map(n=>n.size.x),[52,26,14])
  assert.deepEqual(children.map(n=>n.position.x),[0,56,86])
  assert.equal(a.position.y,6)
  box.set_reverse_sort(true)
  assert.equal(box.is_reverse_sort(),true)
  game.frame(0)
  assert.equal(c.position.x,0)
  assert.equal(a.position.x,47)
  b.hide()
  assert.equal(box.get_minimum_size().x,61)
  a.size_flags_horizontal=0
  c.size_flags_horizontal=0
  box.set_alignment(2)
  assert.equal(box.get_alignment(),2)
  game.frame(0)
  assert.equal(c.position.x,39)
  assert.equal(a.position.x,48)
  assert.throws(()=>box.set_alignment(3),RangeError)
})

test('vertical layout recomputes after touch-style visibility and text changes',()=>{
  const column=new VBoxContainer()
  const label=new Label()
  const child=new Control()
  child.name='filler'
  child.custom_minimum_size=new Vector2(8,13)
  child.size_flags_vertical=3
  column.add_child(label)
  column.add_child(child)
  const game=gameWith(column,120,90)
  game.frame(0)
  assert.equal(column.is_vertical(),true)
  assert.deepEqual(label.size,new Vector2(120,23))
  assert.equal(child.position.y,27)
  assert.equal(child.size.y,63)
  label.hide()
  game.frame(0)
  assert.equal(child.position.y,0)
  assert.equal(child.size.y,90)
  label.show()
  label.text='\n'
  assert.equal(label.get_line_count(),2)
  game.frame(0)
  assert.equal(child.position.y,53)
})

test('TextureRect preserves atlas coordinates, aspect, cover and flips',()=>{
  const icon=new TextureRect()
  const game=gameWith(icon,20,20)
  assert.equal(icon.mouse_filter,1)
  const tex={width:40,height:20,asset:'sample',source:[30,10,80,40]}
  icon.set_texture(tex)
  assert.equal(icon.get_texture(),tex)
  assert.deepEqual(icon.get_minimum_size(),new Vector2(40,20))
  icon.set_expand_mode(1)
  assert.equal(icon.get_expand_mode(),1)
  icon.set_flip_h(true);icon.set_flip_v(true)
  assert.equal(icon.is_flipped_h()&&icon.is_flipped_v(),true)
  for(const [mode,width,height,x,y] of [[0,20,20,0,0],[2,40,20,0,0],[3,40,20,-10,0],
                                      [4,20,10,0,0],[5,20,10,0,5],[6,20,20,0,0]]){
    icon.set_stretch_mode(mode)
    assert.equal(icon.get_stretch_mode(),mode)
    const [cmd]=game.frame(0)
    assert.equal(cmd.kind,'image')
    assert.deepEqual(cmd.size,new Vector2(width,height))
    assert.deepEqual(cmd.offset,new Vector2(x,y))
    assert.deepEqual(cmd.texture.source,mode===6?[50,10,40,40]:tex.source)
    assert.ok(cmd.flipH&&cmd.flipV)
  }
  icon.set_stretch_mode(1)
  const [tile]=game.frame(0)
  assert.deepEqual(tile.size,new Vector2(20,20))
  assert.deepEqual(tile.texture.source,[30,10,40,40])
  assert.ok(tile.flipH&&tile.flipV)
  assert.throws(()=>icon.set_stretch_mode(7),RangeError)
  assert.throws(()=>icon.set_expand_mode(3),RangeError)
  icon.set_texture(null)
  assert.deepEqual(game.frame(0),[])
})

test('Button keeps touch ownership, handles cancellation, and respects script acceptance',()=>{
  const history=[]
  class Handler extends Button {
    _gui_input(e){if(e.index===99)this.accept_event()}
    _pressed(){history.push('hook')}
    _toggled(on){history.push('toggle:'+on)}
  }
  const button=new Handler()
  const game=gameWith(button,96,40)
  for(const k of ['button_down','button_up','pressed','toggled'])button[k].connect(()=>history.push(k))
  const touch=(id,pressed,cancel=false)=>game.tree.inputEvent(
    new InputEventScreenTouch(new Vector2(12,12),id,pressed,cancel))
  touch(99,true);touch(99,false)
  assert.deepEqual(history,[])
  touch(1,true);touch(2,true);touch(2,false)
  assert.equal(button.is_pressed(),true)
  touch(1,false,true)
  assert.deepEqual(history,['button_down','button_up'])
  history.length=0
  button.set_toggle_mode(true)
  assert.equal(button.is_toggle_mode(),true)
  touch(3,true);touch(3,false)
  assert.deepEqual(history,['button_down','toggle:true','toggled','hook','pressed','button_up'])
  button.set_pressed_no_signal(false)
  assert.equal(button.button_pressed,false)
  history.length=0
  button.set_pressed(true)
  assert.deepEqual(history,['toggle:true','toggled'])
  history.length=0
  touch(4,true)
  button.set_disabled(true)
  touch(4,false)
  button.press()
  assert.deepEqual(history,['button_down','button_up'])
  assert.equal(button.is_disabled(),true)
  assert.equal(button.get_draw_mode(),3)
  button.disabled=false
  button.toggle_mode=false
  button.set_action_mode(0)
  assert.equal(button.get_action_mode(),0)
  history.length=0
  touch(5,true)
  assert.deepEqual(history,['button_down','hook','pressed'])
  touch(5,false)
  assert.equal(history.at(-1),'button_up')
  button.set_flat(true)
  assert.equal(button.is_flat(),true)
  assert.deepEqual(game.frame(0),[])
  button.set_text_alignment(2)
  assert.equal(button.get_text_alignment(),2)
  assert.throws(()=>button.set_action_mode(2),RangeError)
  assert.throws(()=>button.set_text('line\nbreak'),RangeError)
})

test('label uses real atlas subpixels, explicit colors and independent UI transforms',()=>{
  const label=new Label()
  const font={height:10,ascent:8,size:8,units:4,pages:['atlas'],
    glyphs:{1:Array.from({length:4},(_,i)=>[0,i*6,0,6,8,0,-7])},
    runs:{'|hi':[11,10.75,[[1,0,0],[1,5.75,0]]]}}
  label.gdmini_ui={font,font_color:[.75,.5,1,1]}
  label.modulate=new Color(.5,1,1,.5)
  label.set_text('hi')
  label.set_horizontal_alignment(1)
  label.set_vertical_alignment(2)
  const game=gameWith(label,32,20)
  assert.equal(label.mouse_filter,2)
  assert.equal(label.get_text(),'hi')
  assert.equal(label.get_line_height(),10)
  assert.equal(label.get_rendered_font_size(),8)
  assert.equal(label.get_horizontal_alignment(),1)
  assert.equal(label.get_vertical_alignment(),2)
  const [a,b]=game.frame(0)
  assert.deepEqual(a.offset,new Vector2(10,11))
  assert.deepEqual(b.offset,new Vector2(15,11))
  assert.deepEqual(b.texture.source,[18,0,6,8])
  assert.deepEqual(b.tint,new Color(.375,.5,1,.5))
  assert.throws(()=>label.set_vertical_alignment(3),RangeError)
  label.text='no glyph'
  assert.throws(()=>game.frame(0),/Unbaked UI text/)
})

test('a longer baked prefix never hides a valid dynamic text composition',()=>{
  const label=new Label()
  label.gdmini_ui={font:{height:10,ascent:8,size:8,units:1,pages:[],glyphs:{},
    runs:{'|AB':[10,9.5,[]],'|A':[6,5.25,[]],'|BC':[12,11.125,[]]}}}
  label.text='ABC'
  assert.deepEqual(label.get_minimum_size(),new Vector2(17,10))
  label.text='ABZ'
  assert.throws(()=>label.get_minimum_size(),/Unbaked UI text/)
})

test('solid, rounded and empty panel commands respect opacity and content margins',()=>{
  const panel=new Panel()
  const game=gameWith(panel,48,24)
  const rounded=game.frame(0)
  assert.ok(rounded.length>1&&rounded.every(cmd=>cmd.kind==='rect'&&cmd.color.a<=Math.fround(.6)))
  panel.gdmini_ui={panel:{margins:[4,4,4,4],color:[.25,.125,.5,1]}}
  const [solid]=game.frame(0)
  assert.deepEqual(solid.size,new Vector2(48,24))
  assert.deepEqual(solid.color,new Color(.25,.125,.5,1))
  panel.gdmini_ui={panel:{margins:[0,0,0,0]}}
  assert.deepEqual(game.frame(0),[])
})
