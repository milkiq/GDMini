import assert from 'node:assert/strict'
import test from 'node:test'
import {Control,Game,LinkButton,SpinBox,InputEventKey,InputEventMouseButton,InputEventMouseMotion,
  InputEventScreenTouch,Vector2} from '@gdmini/engine2d'

function view(services={}){
  const root=new Control()
  root.size=new Vector2(320,180)
  const link=new LinkButton(),spin=new SpinBox()
  link.text='Help'
  link.size=new Vector2(140,38)
  spin.position=new Vector2(10,50)
  spin.size=new Vector2(180,40)
  spin.value=12
  root.add_child(link)
  root.add_child(spin)
  const game=new Game(root,60,services)
  const frame=()=>game.frame(1/60)
  const send=e=>game.tree.inputEvent(e)
  const btn=(x,y,down,button=1)=>send(new InputEventMouseButton(new Vector2(x,y),button,down))
  const click=(x,y,button=1)=>{btn(x,y,true,button);btn(x,y,false,button);frame()}
  const move=(x,y,dy=0,mask=0)=>send(new InputEventMouseMotion(new Vector2(x,y),new Vector2(0,dy),mask))
  frame()
  return {game,root,link,spin,edit:spin.get_line_edit(),send,frame,btn,move,click}
}

test('LinkButton inherits button activation, retains the host cursor and constrains URI dispatch',()=>{
  const opened=[],cursorWindow={cursor:3,setCursor(shape){this.cursor=shape}}
  const {link,click,move,send,frame}=view({cursorWindow,openURI:uri=>opened.push(uri)})
  let presses=0
  link.pressed.connect(()=>presses++)
  assert.equal(link.get_focus_mode(),3)
  assert.equal(link.get_default_cursor_shape(),2)
  link.set_uri('https://example.invalid/guide')
  link.set_underline_mode(LinkButton.UNDERLINE_MODE_ON_HOVER)
  const idle=frame().length
  move(10,12)
  assert.equal(cursorWindow.cursor,2)
  assert.equal(frame().length,idle+1)
  click(10,12)
  assert.deepEqual(opened,[link.uri])
  link.disabled=true
  assert.equal(link.get_cursor_shape(),0)
  assert.equal(cursorWindow.cursor,3)
  click(10,12)
  assert.equal(presses,1)
  link.disabled=false
  move(230,100)
  assert.equal(cursorWindow.cursor,3)
  for(const uri of ['','javascript:alert(1)','file:///host','res://project.godot','https://example.invalid\nbad']){
    link.uri=uri
    link.press()
  }
  assert.equal(opened.length,1)
  link.uri='mailto:help@example.invalid'
  for(const down of [true,false])send(new InputEventScreenTouch(new Vector2(15,10),0,down))
  assert.equal(opened.at(-1),link.uri)
  assert.equal(presses,7)
  link.ellipsis_char='!?'
  link.text_overrun_behavior=3
  assert.equal(link.get_ellipsis_char(),'!')
  assert.equal(link.get_minimum_size().x,0)
  link.size=new Vector2(22,32)
  link.underline=LinkButton.UNDERLINE_MODE_ALWAYS
  const commands=[]
  link.drawCommands([1,0,0,1,0,0],commands)
  assert.ok(commands.length>=2)
  assert.ok(commands.at(-1).size.x<=22)
})

test('SpinBox shares its live LineEdit and handles numeric formatting, apply and failed expressions',()=>{
  const {spin,edit,frame}=view()
  assert.equal(spin.get_child_count(),0)
  assert.equal(spin.get_child_count(true),2)
  assert.equal(edit,spin.get_child(0,true))
  assert.equal(edit.size.x,162)
  assert.equal(edit.text,'12')
  const seen=[]
  spin.value_changed.connect(v=>seen.push([v,edit.text]))
  spin.step=.25
  spin.prefix='Cost'
  spin.suffix='kg'
  spin.value=3.27
  assert.deepEqual(seen,[[3.25,'Cost 12.0 kg']])
  frame()
  assert.equal(edit.text,'Cost 3.3 kg')
  spin.set_value_no_signal(3.5)
  frame()
  assert.equal(edit.text,'Cost 3.5 kg')
  assert.equal(seen.length,1)
  for(const [format,shown] of [['%s kg','3.5 kg'],['%d ms','3 ms'],['%.2f%%','3.50%'],['bad','<Invalid>']]){
    spin.set_format(format)
    assert.equal(edit.text,shown)
  }
  spin.format=''
  for(const [input,value] of [['7/2',3],['7.0/2',3.5],['pow(2,4)',16],['2+3*4',14],['sqrt(4)+cos(0)',3],
      ['2**3',8],['not_a_function()',8],['1/0',8],['9'.repeat(2048),8],['1.125',1.25],['-8',0],['1234',100]]){
    edit.text=input
    spin.apply()
    assert.equal(spin.value,value,input)
  }
  spin.format='%s apple'
  spin.plural_format='%s apples'
  spin.format_auto_translate_mode=1
  assert.equal(edit.text,'100.0 apples')
  spin.value=1
  frame()
  assert.equal(edit.text,'1.0 apple')
})

test('SpinBox arrow round, focused wheel, right-click extremes, drag, repeat and read-only behavior',()=>{
  const {spin,edit,click,btn,move,frame}=view()
  spin.custom_arrow_step=5
  spin.custom_arrow_round=true
  click(180,60,4)
  assert.equal(spin.value,12)
  for(const [y,button,value] of [[60,1,15],[80,1,10],[60,2,100],[80,2,0],[60,4,1],[60,5,0]]){
    click(180,y,button)
    assert.equal(spin.value,value)
    assert.equal(edit.text,String(value))
  }
  spin.min_value=3
  spin.value=14
  click(185,61)
  assert.equal(spin.value,18)
  click(185,83)
  assert.equal(spin.value,13)
  btn(185,61,true)
  for(let i=0;i<44;i++)frame()
  assert.ok(spin.value>=28)
  const start=spin.value
  move(185,55,-6,1)
  move(185,25,-30,1)
  btn(185,25,false)
  assert.ok(spin.value>start)
  spin.editable=false
  const stop=spin.value
  click(185,83)
  assert.equal(edit.is_editable(),false)
  assert.equal(spin.value,stop)
})

test('SpinBox strips decorations during editing, handles submit, cancel, blur and live updates',()=>{
  const {spin,edit,frame,send}=view()
  spin.step=.1
  spin.suffix='kg'
  spin.select_all_on_focus=true
  edit.grab_focus()
  frame()
  assert.equal(edit.get_selected_text(),'12.0')
  edit.text='2.7'
  send(new InputEventKey(4194309,4194309,true))
  frame()
  assert.equal(spin.value,2.7)
  assert.equal(edit.text,'2.7 kg')
  edit.release_focus()
  edit.grab_focus()
  frame()
  edit.text='16'
  send(new InputEventKey(4194305,4194305,true))
  frame()
  assert.equal(spin.value,2.7)
  assert.equal(edit.text,'2.7 kg')
  edit.release_focus()
  edit.grab_focus()
  frame()
  edit.text='42'
  edit.release_focus()
  frame()
  assert.equal(spin.value,42)
  spin.update_on_text_changed=true
  edit.grab_focus()
  frame()
  edit.text='5,6'
  edit.text_changed.emit('5,6')
  frame()
  assert.equal(spin.value,5.6)
})
