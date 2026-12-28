import test from 'node:test'
import assert from 'node:assert/strict'
import {ActionState,InputMap,Button,ButtonGroup,CheckBox,CheckButton,Color,Control,Game,HSlider,InputEventKey,InputEventMouseButton,InputEventMouseMotion,Label,
  InputEventScreenDrag,InputEventScreenTouch,ItemList,LineEdit,MenuButton,Node,OptionButton,Panel,PanelContainer,PopupMenu,ProgressBar,Rect2,
  LabelSettings,ScrollContainer,StyleBoxEmpty,StyleBoxFlat,TabBar,
  TabContainer,TextEdit,Theme,Tree,Vector2,Vector2i,VBoxContainer,VScrollBar,VSlider} from '@gdmini/engine2d'
import {miniTextInput} from '../hosts/text-input.mjs'

const key=(game,code,mods={},unicode=0,nativeEditing=false)=>
  game.tree.inputEvent(new InputEventKey(code,code,true,mods,false,unicode,nativeEditing))
const touch=(game,id,x,y,down,canceled=false)=>
  game.tree.inputEvent(new InputEventScreenTouch(new Vector2(x,y),id,down,canceled))

function mount(node,w=200,h=40,textInput){
  node.size=new Vector2(w,h)
  const game=new Game(node,60,{textInput})
  game.frame(0)
  return game
}

test('LineEdit edits Unicode code points, moves a selection, defers change and flushes before submit',()=>{
  const edit=new LineEdit(),game=mount(edit)
  const rows=[]
  edit.text_changed.connect(v=>rows.push(['change',v]))
  edit.text_change_rejected.connect(v=>rows.push(['reject',v]))
  edit.text_submitted.connect(v=>rows.push(['submit',v]))
  edit.editing_toggled.connect(v=>rows.push(['edit',v]))
  edit.max_length=4
  edit.grab_focus()
  key(game,65)
  key(game,0,{},0x1f609)
  key(game,66)
  key(game,67)
  key(game,68)
  assert.equal(edit.text,'a😉bc')
  assert.equal(edit.caret_column,4)
  assert.deepEqual(rows,[['edit',true],['reject','d']])
  game.frame(1/60)
  key(game,4194319,{shift:true})
  key(game,4194319,{shift:true})
  assert.equal(edit.get_selected_text(),'bc')
  key(game,70,{shift:true})
  key(game,4194309)
  game.frame(0)
  assert.equal(edit.is_editing(),false)
  assert.deepEqual(rows.slice(2),[['change','a😉bc'],['change','a😉F'],['submit','a😉F'],['edit',false]])
  edit.edit()
  key(game,4194308)
  key(game,4194308)
  assert.equal(edit.text,'a')
  edit.editable=false
  key(game,69)
  assert.equal(edit.text,'a')
  assert.equal(edit.is_editing(),false)
})

test('LineEdit preserves suffix on paste, ignores delayed callbacks, and clips the masked display',()=>{
  const sessions=[]
  const port={open(initial,listener){
    const record={initial,listener,updates:[],closed:0}
    sessions.push(record)
    return {update(v){record.updates.push(v)},close(){record.closed++}}
  }}
  const edit=new LineEdit(),game=mount(edit,84,38,port)
  edit.max_length=5
  edit.text='abcd'
  edit.grab_focus()
  const first=sessions[0]
  let rejected
  edit.text_change_rejected.connect(v=>rejected=v)
  first.listener.change('ab中😉Ycd',5,5)
  assert.equal(rejected,'😉Y')
  assert.equal(edit.text,'ab中cd')
  assert.equal(edit.caret_column,3)
  assert.equal(first.updates.at(-1).text,edit.text)
  edit.secret=true
  edit.secret_character='*'
  const glyphs=game.frame(0).filter(c=>c.texture)
  assert.equal(glyphs.length,5)
  assert.ok(glyphs.every(c=>c.texture.asset.endsWith(':*')&&c.clip))
  edit.release_focus()
  edit.grab_focus()
  assert.equal(first.closed,1)
  first.listener.change('late')
  first.listener.dismiss()
  assert.equal(edit.text,'ab中cd')
  assert.equal(edit.is_editing(),true)
  key(game,88,{},120,true)
  assert.equal(edit.text,'ab中cd')
  edit.hide()
  assert.equal(sessions[1].closed,1)
  sessions[1].listener.change('stale')
  assert.equal(edit.text,'ab中cd')
})

test('mini keyboard closes and unbinds, consumes final values and never exposes a password',()=>{
  const listeners=new Map(),opens=[],updates=[]
  let hides=0
  const sdk={showKeyboard(o){opens.push(o)},updateKeyboard(o){updates.push(o.value)},hideKeyboard(){hides++}}
  for(const event of ['Input','Confirm','Complete']){
    sdk['onKeyboard'+event]=fn=>listeners.set(event,fn)
    sdk['offKeyboard'+event]=fn=>{assert.equal(listeners.get(event),fn);listeners.delete(event)}
  }
  assert.equal(miniTextInput({}),undefined)
  const edit=new LineEdit(),game=mount(edit,220,40,miniTextInput(sdk))
  edit.text='A'
  edit.max_length=5
  const submitted=[]
  edit.text_submitted.connect(v=>submitted.push(v))
  touch(game,0,20,20,true)
  touch(game,0,20,20,false)
  assert.equal(opens.length,1)
  assert.equal(opens[0].maxLength,5)
  assert.equal(opens[0].defaultValue,'A')
  const old=listeners.get('Input')
  old({value:'玩家'})
  assert.equal(edit.text,'玩家')
  edit.text='ok'
  assert.deepEqual(updates,['ok'])
  listeners.get('Confirm')({value:'done'})
  assert.deepEqual(submitted,['done'])
  assert.equal(listeners.size,0)
  assert.equal(hides,1)
  edit.edit()
  old({value:'late'})
  assert.equal(edit.text,'done')
  listeners.get('Complete')({value:'bye'})
  assert.equal(edit.text,'bye')
  assert.equal(listeners.size,0)
  assert.equal(hides,2)
  edit.secret=true
  edit.edit()
  assert.equal(opens.length,2)
  assert.equal(listeners.size,0)
  edit.text='pin'
  assert.deepEqual(updates,['ok'])
})

test('sliders keep one drag owner, support keys and wheel, and synchronize Range page and signals',()=>{
  const root=new Control(),slider=new HSlider(),bar=new ProgressBar()
  slider.name='Level'
  slider.size=new Vector2(216,32)
  slider.step=5
  bar.name='Meter'
  bar.position=new Vector2(0,55)
  bar.size=new Vector2(216,32)
  root.add_child(slider)
  root.add_child(bar)
  const game=mount(root,256,128),events=[]
  slider.drag_started.connect(()=>events.push('begin'))
  slider.drag_ended.connect(changed=>events.push(changed))
  bar.value_changed.connect(value=>events.push(value))
  slider.share(bar)
  touch(game,5,58,14,true)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(108,16),6,new Vector2(50,2)))
  assert.equal(bar.value,25)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(108,16),5,new Vector2(50,2)))
  touch(game,5,108,16,false)
  assert.deepEqual(events,[0,'begin',25,50,true])
  key(game,4194321)
  assert.equal(bar.value,55)
  const wheel=()=>game.tree.inputEvent(new InputEventMouseButton(new Vector2(60,10),4,true))
  wheel()
  assert.equal(bar.value,60)
  slider.scrollable=false
  wheel()
  assert.equal(bar.value,60)
  bar.page=60
  assert.equal(slider.value,40)
  bar.unshare()
  slider.value=20
  assert.equal(bar.value,40)
  const v=new VSlider(),vertical=mount(v,32,216)
  touch(vertical,3,14,58,true)
  touch(vertical,3,14,58,false)
  assert.equal(v.value,75)
  key(vertical,4194320)
  assert.equal(v.value,76)
})

test('progress commands cover all four directions and an indeterminate animation',()=>{
  const box={color:[.1,.1,.1,1],margins:[2,2,2,2]}
  const bar=new ProgressBar({background:box,fill:box})
  bar.show_percentage=false
  bar.value=25
  const game=mount(bar,104,44)
  const geometry=delta=>game.frame(delta).slice(1).map(c=>[c.transform[4],c.transform[5],c.size.x,c.size.y])
  for(const [mode,want] of [[0,[0,0,29,44]],[1,[75,0,29,44]],[2,[0,0,104,14]],[3,[0,30,104,14]]]){
    bar.fill_mode=mode
    assert.deepEqual(geometry(0),[want])
  }
  bar.fill_mode=0
  bar.indeterminate=true
  assert.notDeepEqual(geometry(.05),geometry(.05))
  bar.indeterminate=false
  bar.value=0
  assert.deepEqual(geometry(0),[])
})

test('checkbox and switch emit toggled once, including keyboard activation',()=>{
  for(const Ctor of [CheckBox,CheckButton]){
    const input=new ActionState(new InputMap({
      ui_accept:{deadzone:.5,events:[{kind:'key',physical:0,logical:32,modifiers:{}}]}
    }))
    const c=new Ctor(),states=[]
    c.size=new Vector2(200,40)
    const game=new Game(c,60,{input})
    c.toggled.connect(v=>states.push(v))
    touch(game,4,24,24,true)
    touch(game,4,24,24,false)
    assert.equal(c.button_pressed,true)
    assert.ok(game.frame(0).length>1)
    c.grab_focus()
    key(game,32)
    game.tree.inputEvent(new InputEventKey(32,32,false))
    assert.deepEqual(states,[true,false])
    c.disabled=true
    touch(game,7,24,20,true)
    touch(game,7,24,20,false)
    assert.deepEqual(states,[true,false])
  }
})

test('internal children keep lifecycle and drawing order without entering ordinary child indices',()=>{
  const root=new Node(),nodes=[]
  for(const [name,mode] of [['bottom',2],['A',0],['top',1],['B',0],['second',1],['last',2]]){
    const child=new Node()
    child.name=name
    root.add_child(child,false,mode)
    nodes.push(child)
  }
  const [,a,,b]=nodes
  const order=()=>root.get_children(true).map(c=>c.name)
  assert.deepEqual(order(),['top','second','A','B','bottom','last'])
  assert.equal(root.get_child_count(),2)
  assert.equal(root.get_child_count(true),6)
  assert.equal(root.get_child(0),a)
  assert.equal(root.get_child(-1),b)
  assert.equal(root.get_child(-3),null)
  assert.equal(root.get_child(-1,true),nodes[5])
  assert.equal(a.get_index(),0)
  assert.equal(a.get_index(true),2)
  root.move_child(b,0)
  root.move_child(nodes[0],-1)
  assert.deepEqual(order(),['top','second','B','A','last','bottom'])
  root.remove_child(nodes[2])
  root.remove_child(nodes[0])
  root.add_child(nodes[0])
  assert.deepEqual(root.get_children().map(c=>c.name),['B','A','bottom'])
  const game=new Game(root)
  assert.ok(root.get_children(true).every(n=>n.is_inside_tree()))
  assert.ok(game.tree.root)
})

test('ScrollContainer transfers touch capture from a button, clips it and follows keyboard focus',()=>{
  const scroll=new ScrollContainer(),button=new Button()
  button.custom_minimum_size=new Vector2(80,340)
  button.size_flags_horizontal=3
  scroll.scroll_deadzone=6
  scroll.add_child(button)
  const game=mount(scroll,156,96)
  const bar=scroll.get_v_scroll_bar(),log=[]
  scroll.scroll_started.connect(()=>log.push('start'))
  scroll.scroll_ended.connect(()=>log.push('end'))
  button.pressed.connect(()=>log.push('press'))
  assert.deepEqual(button.size,new Vector2(148,340))
  assert.equal(bar.max_value,340)
  assert.equal(bar.page,96)
  assert.ok(bar.is_inside_tree())
  assert.equal(scroll.get_child_count(),1)
  assert.ok(game.frame(0).some(c=>c.clip&&c.clip[3]===96))
  touch(game,2,55,75,true)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(55,71),2,new Vector2(0,-4)))
  touch(game,2,55,71,false)
  assert.deepEqual(log,['press'])
  touch(game,3,55,75,true)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(55,33),3,new Vector2(0,-42)))
  touch(game,3,55,33,false)
  game.frame(0)
  assert.deepEqual(log,['press','start','end'])
  assert.equal(scroll.scroll_vertical,42)
  assert.equal(button.position.y,-42)
  assert.equal(button.button_pressed,false)
  button.mouse_force_pass_scroll_events=false
  const wheel=()=>game.tree.inputEvent(new InputEventMouseButton(new Vector2(55,40),5,true))
  wheel()
  assert.equal(scroll.scroll_vertical,42)
  button.mouse_force_pass_scroll_events=true
  wheel()
  assert.equal(scroll.scroll_vertical,54)
  const inner=new Button()
  inner.name='Nested'
  inner.position=new Vector2(0,270)
  inner.size=new Vector2(100,36)
  button.add_child(inner)
  scroll.follow_focus=true
  game.frame(0)
  inner.grab_focus()
  game.frame(0)
  assert.equal(scroll.scroll_vertical,210)
  assert.equal(button.position.y,-210)
  button.hide()
  game.frame(0)
  assert.equal(scroll.scroll_vertical,0)
  assert.equal(bar.visible,false)
})

test('scrollbar page presses and thumb motion update a Range and emit scrolling only for user input',()=>{
  const bar=new VScrollBar(),game=mount(bar,16,108),steps=[]
  bar.page=20
  bar.scrolling.connect(()=>steps.push(bar.value))
  bar.value=10
  touch(game,3,6,89,true)
  touch(game,3,6,89,false)
  assert.equal(bar.value,30)
  touch(game,4,6,42,true)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(6,58),4,new Vector2(0,16)))
  touch(game,4,6,58,false)
  assert.equal(steps.length,2)
  assert.equal(steps[0],30)
  assert.ok(Math.abs(steps[1]-46)<1e-6)
})

test('tabs skip disabled pages, preserve identity on reorder, and expose scroll and close actions',()=>{
  const pages=new TabContainer(),children=['First','Second','Third'].map(name=>{
    const c=new Control();c.name=name;pages.add_child(c);return c
  })
  const game=mount(pages,230,130)
  assert.equal(pages.get_current_tab_control(),children[0])
  pages.set_tab_disabled(1,true)
  pages.set_tab_metadata(2,'payload')
  const events=[]
  pages.tab_selected.connect(i=>events.push(['select',i]))
  pages.tab_changed.connect(i=>events.push(['change',i]))
  assert.ok(pages.select_next_available())
  assert.equal(pages.get_current_tab_control(),children[2])
  assert.equal(pages.select_next_available(),false)
  assert.deepEqual(events,[['select',2],['change',2]])
  const bar=pages.get_tab_bar()
  assert.equal(bar.is_inside_tree(),true)
  assert.equal(pages.get_child_count(),3)
  pages.move_child(children[2],0)
  game.frame(0)
  assert.equal(pages.current_tab,0)
  assert.equal(pages.get_tab_metadata(0),'payload')
  assert.deepEqual(children.map(c=>c.visible),[false,false,true])
  pages.tabs_position=1
  game.frame(0)
  assert.equal(bar.position.y,99)
  assert.equal(children[2].position.y,0)
  const strip=new TabBar()
  for(const name of ['Small','Blue','More','Last'])strip.add_tab(name)
  const other=mount(strip,116,35)
  assert.ok(strip.get_offset_buttons_visible())
  strip.current_tab=3
  assert.ok(strip.get_tab_offset()>0)
  const r=strip.get_tab_rect(3)
  assert.equal(strip.get_tab_idx_at_point(r.position.plus(new Vector2(5,10))),3)
  strip.close_with_middle_mouse=true
  const close=[]
  strip.tab_close_pressed.connect(index=>close.push(index))
  other.tree.inputEvent(new InputEventMouseButton(r.position.plus(new Vector2(6,16)),3,true))
  assert.deepEqual(close,[3])
  assert.equal(strip.tab_count,4)
})

test('OptionButton uses a viewport popup beyond the clipped parent and respects disabled and separator rows',()=>{
  const root=new Control(),choice=new OptionButton()
  root.clip_contents=true
  choice.size=new Vector2(140,36)
  root.add_child(choice)
  choice.add_item('Small',10)
  choice.add_separator('Other')
  choice.add_item('Locked',80)
  choice.set_item_disabled(2,true)
  choice.add_item('Large',30)
  choice.set_item_metadata(3,{zone:2})
  const game=mount(root,156,40),selected=[],focused=[]
  choice.item_selected.connect(i=>selected.push(i))
  choice.item_focused.connect(i=>focused.push(i))
  assert.equal(choice.get_selected_id(),10)
  const initial=game.frame(0).length
  choice.show_popup()
  assert.ok(game.frame(0).length>initial)
  touch(game,4,20,112,true)
  touch(game,4,20,112,false)
  assert.deepEqual(selected,[])
  key(game,4194322)
  assert.deepEqual(focused,[3])
  key(game,4194309)
  assert.deepEqual(selected,[3])
  assert.equal(choice.get_selected_id(),30)
  assert.deepEqual(choice.get_selected_metadata(),{zone:2})
  choice.show_popup()
  touch(game,5,18,51,true)
  touch(game,5,18,51,false)
  assert.deepEqual(selected,[3,0])
  assert.equal(game.viewport.guiPopup,undefined)
  choice.show_popup()
  touch(game,9,310,240,true)
  touch(game,9,310,240,false)
  assert.equal(game.viewport.guiPopup,undefined)
  choice.show_popup()
  root.remove_child(choice)
  assert.equal(game.viewport.guiPopup,undefined)
})

test('MenuButton submenus retain keyboard and touch routing beyond the parent clip',()=>{
  const root=new Control(),menu=new MenuButton(),child=new PopupMenu(),popup=menu.get_popup()
  root.clip_contents=true
  root.add_child(menu)
  menu.size=new Vector2(140,36)
  child.add_item('Open',12)
  child.add_item('Close',15)
  popup.add_submenu_node_item('File',child)
  const game=mount(root,156,40),ids=[]
  child.id_pressed.connect(id=>ids.push(id))
  menu.show_popup()
  key(game,4194321)
  assert.equal(child.visible,true)
  assert.equal(child.get_visible_rect().size.x,child.size.x)
  key(game,4194322)
  key(game,4194309)
  assert.deepEqual(ids,[15])
  assert.equal(popup.visible,false)
  assert.equal(child.visible,false)
  assert.equal(menu.button_pressed,false)
  menu.show_popup()
  touch(game,2,20,51,true)
  touch(game,2,20,51,false)
  assert.equal(child.visible,true)
  const {x,y}=child.position
  touch(game,3,x+10,y+9,true)
  touch(game,3,x+10,y+9,false)
  assert.deepEqual(ids,[15,12])
  assert.equal(game.viewport.guiPopup,undefined)
})

test('Tree control keeps keyboard scrolling, hit testing and folded rows in sync',()=>{
  const tree=new Tree(),root=tree.create_item(),branch=root.create_child()
  tree.hide_root=true
  branch.set_text(0,'Files')
  const files=Array.from({length:60},(_,i)=>{
    const n=branch.create_child()
    n.set_text(0,'File '+i)
    return n
  })
  const game=mount(tree,180,100)
  tree.grab_focus()
  branch.select(0)
  key(game,4194318)
  assert.equal(tree.get_selected(),files.at(-1))
  assert.ok(tree.get_scroll().y>0)
  const area=tree.get_item_area_rect(files.at(-1),0)
  assert.equal(tree.get_item_at_position(area.position.plus(new Vector2(32,5))),files.at(-1))
  branch.collapsed=true
  game.frame(0)
  assert.equal(tree.get_scroll().y,0)
  assert.equal(tree.get_item_area_rect(files.at(-1),0).size.y,0)
  branch.collapsed=false
  const r=tree.get_item_area_rect(files[0],0)
  const p=r.position.plus(new Vector2(60,6))
  touch(game,4,p.x,p.y,true)
  touch(game,4,p.x,p.y,false)
  assert.equal(tree.get_selected(),files[0])
})

test('Control presets keep the documented axis, update child pivots and coalesce bounds changes',()=>{
  const root=new Control(),box=new Control()
  root.add_child(box)
  const game=mount(root,300,180)
  box.set_anchors_and_offsets_preset(15,0,10)
  assert.deepEqual(box.get_position(),new Vector2(10,10))
  assert.deepEqual(box.get_size(),new Vector2(280,160))
  box.pivot_offset=new Vector2(1,2)
  box.pivot_offset_ratio=new Vector2(.5,.25)
  assert.deepEqual(box.get_combined_pivot_offset(),new Vector2(141,42))
  root.set_size(new Vector2(120,140))
  assert.deepEqual(box.get_combined_pivot_offset(),new Vector2(51,32))
  const before=box.get_global_rect()
  box.set_anchor(0,.7)
  assert.deepEqual(box.get_global_rect(),before)
  box.set_anchor(2,.4,false,false)
  assert.equal(box.get_anchor(0),box.get_anchor(2))
  let updates=0
  box.minimum_size_changed.connect(()=>updates++)
  box.custom_minimum_size=new Vector2(80,90)
  box.custom_minimum_size=new Vector2(120,125)
  box.custom_maximum_size=new Vector2(60,-9)
  assert.equal(updates,0)
  game.frame(1/60)
  assert.equal(updates,1)
  assert.deepEqual(box.get_bound_minimum_size(),new Vector2(60,125))
  assert.deepEqual(box.get_custom_maximum_size(),new Vector2(60,-1))
  assert.throws(()=>box.set_anchor(4,.5),/side/)
  assert.throws(()=>box.set_anchors_preset(16),/preset/)
})

test('Focus resolves touching edges, skips hidden controls and terminates explicit cycles',()=>{
  const root=new Control()
  const make=(name,x,y)=>{
    const button=new Button()
    button.name=name;button.position=new Vector2(x,y);button.size=new Vector2(45,36)
    root.add_child(button)
    return button
  }
  const a=make('A',0,0),b=make('B',45,0),c=make('C',45,90),d=make('D',0,90)
  mount(root,180,150)
  assert.equal(a.find_valid_focus_neighbor(2),b)
  assert.equal(a.find_valid_focus_neighbor(3),d)
  assert.equal(a.find_valid_focus_neighbor(1),null)
  c.hide()
  assert.equal(b.find_next_valid_focus(),d)
  a.focus_neighbor_right='../C'
  c.focus_neighbor_right='../D'
  assert.equal(a.find_valid_focus_neighbor(2),d)
  d.hide()
  d.focus_neighbor_right='../C'
  assert.equal(a.find_valid_focus_neighbor(2),null)
  a.grab_focus()
  assert.ok(a.has_focus())
  root.focus_behavior_recursive=1
  assert.equal(a.has_focus(),false)
  b.focus_behavior_recursive=2
  b.grab_focus()
  assert.ok(b.has_focus())
})

test('Bulk theme writes preserve sibling styles and removal restores inherited values',()=>{
  const shared={themeType:'Label',themeKeys:['color:font_color'],themeBase:{font_color:[0,1,0,1]},font_color:[1,0,0,1]}
  const first=new Label(shared),second=new Label(shared)
  mount(first)
  let changes=0
  first.theme_changed.connect(()=>changes++)
  first.begin_bulk_theme_override()
  first.add_theme_color_override('font_color',new Color(0,0,1))
  first.add_theme_constant_override('line_spacing',9)
  first.add_theme_font_size_override('font_size',22)
  assert.equal(changes,0)
  first.end_bulk_theme_override()
  assert.equal(changes,1)
  assert.deepEqual(first.get_theme_color('font_color'),new Color(0,0,1))
  assert.deepEqual(second.get_theme_color('font_color'),new Color(1,0,0))
  first.remove_theme_color_override('font_color')
  first.remove_theme_constant_override('line_spacing')
  first.remove_theme_font_size_override('font_size')
  assert.equal(changes,4)
  assert.deepEqual(first.get_theme_color('font_color'),new Color(0,1,0))
  assert.equal(first.get_theme_constant('line_spacing'),3)
  assert.equal(first.get_theme_font_size('font_size'),16)
  assert.equal(first.has_theme_color_override('font_color'),false)
  first.add_theme_constant_override('__proto__',7)
  assert.equal(first.get_theme_constant('__proto__'),7)
  assert.equal(Object.getPrototypeOf(first.gdmini_ui),Object.prototype)
})

test('ItemList drag scrolling cancels taps and maps the next tap through the viewport',()=>{
  const list=new ItemList()
  for(let i=0;i<800;i++)list.add_item('Row '+i)
  list.select_mode=2
  const game=mount(list,184,80),bar=list.get_v_scroll_bar(),events=[]
  list.multi_selected.connect((index,down)=>events.push([index,down]))
  assert.equal(list.get_child_count(),0)
  assert.equal(bar.max_value,21600)
  assert.equal(bar.page,72)
  touch(game,1,50,70,true)
  game.tree.inputEvent(new InputEventScreenDrag(new Vector2(50,16),1,new Vector2(0,-54)))
  touch(game,1,50,16,false)
  assert.equal(bar.value,54)
  assert.deepEqual(events,[])
  for(const id of [2,3]){
    touch(game,id,50,16,true)
    touch(game,id,50,16,false)
  }
  assert.deepEqual(events,[[2,true],[2,false]])
  assert.equal(list.get_item_rect(2).position.y,58)
  list.select(799)
  list.ensure_current_is_visible()
  assert.equal(bar.value,21528)
  assert.equal(list.get_item_at_position(new Vector2(45,58),true),799)
  const glyphs=game.frame(0).filter(c=>c.kind==='image')
  assert.ok(glyphs.length>0&&glyphs.length<28)
  assert.ok(glyphs.every(c=>c.clip?.[3]===72))
  list.clear()
  game.frame(0)
  assert.equal(bar.visible,false)
  assert.equal(bar.value,0)
})

test('ItemList uses typed search, skips unavailable items, and routes right clicks independently of activation',()=>{
  const list=new ItemList()
  for(const text of ['Red','Blue','Berry','Brown','Yellow'])list.add_item(text)
  list.set_item_disabled(1,true)
  list.set_item_selectable(2,false)
  const game=mount(list,160,160),events=[]
  list.grab_focus()
  list.item_selected.connect(index=>events.push(['select',index]))
  list.item_clicked.connect((index,_p,button)=>events.push(['click',index,button]))
  list.item_activated.connect(index=>events.push(['activate',index]))
  key(game,66,{},98)
  key(game,4194309)
  assert.deepEqual(list.get_selected_items(),[3])
  const right=()=>game.tree.inputEvent(new InputEventMouseButton(new Vector2(30,12),2,true))
  right()
  assert.deepEqual(list.get_selected_items(),[3])
  list.allow_rmb_select=true
  right()
  assert.deepEqual(list.get_selected_items(),[0])
  assert.deepEqual(events,[['select',3],['activate',3],['click',0,2],['select',0],['click',0,2]])
})

test('ItemList fits and transposes an atlas crop, preserves tint, and tracks item metadata on reorder',()=>{
  const list=new ItemList(),tex={asset:'atlas',width:40,height:32,source:[8,12,80,64]}
  list.icon_mode=0
  list.fixed_icon_size=new Vector2i(20,20)
  list.icon_scale=1.5
  const index=list.add_icon_item(tex)
  list.set_item_icon_region(index,new Rect2(new Vector2(2,3),new Vector2(12,6)))
  list.set_item_icon_transposed(index,true)
  list.set_item_icon_modulate(index,new Color(.5,.25,1,1))
  list.set_item_metadata(index,{slot:8})
  list.set_item_disabled(index,true)
  list.add_item('Below')
  const game=mount(list,108,110)
  const img=game.frame(0).find(c=>c.kind==='image'&&c.texture.asset==='atlas')
  assert.deepEqual(img.texture.source,[12,18,24,12])
  assert.deepEqual(img.size,new Vector2(30,15))
  assert.deepEqual(img.tint,new Color(.5,.25,1,.5))
  assert.deepEqual(img.transform.slice(0,4),[0,1,1,0])
  assert.equal(list.get_item_rect(0,false).size.y,34)
  list.move_item(0,1)
  assert.deepEqual(list.get_item_metadata(1),{slot:8})
  assert.equal(list.get_item_icon(1),tex)
})

test('TextEdit groups a replacement as one undo action and preserves Unicode columns in forward and reverse selections',()=>{
  const t=new TextEdit(),game=mount(t,240,112)
  t.grab_focus()
  const events=[]
  t.text_set.connect(()=>events.push('set'))
  t.text_changed.connect(()=>events.push('change'))
  t.caret_changed.connect(()=>events.push('caret'))
  t.lines_edited_from.connect((a,b)=>events.push([a,b]))
  t.text='A😉B\nNorth\nSouth'
  assert.deepEqual(events,[[0,0],[0,2],'set'])
  game.frame(1/60)
  assert.equal(events.at(-1),'caret')
  t.clear_undo_history()
  t.tag_saved_version()
  t.select(1,2,0,1)
  assert.equal(t.get_selected_text(),'😉B\nNo')
  assert.equal(t.is_caret_after_selection_origin(),false)
  assert.deepEqual(t.search('south',2,0,0),new Vector2i(0,2))
  assert.deepEqual(t.search('orth',2,0,0),new Vector2i(-1,-1))
  assert.deepEqual(t.search('North',4,0,0),new Vector2i(0,1))
  t.insert_text_at_caret('🍎\nE')
  assert.equal(t.text,'A🍎\nErth\nSouth')
  assert.equal(t.get_caret_column(),1)
  t.undo()
  assert.equal(t.get_selected_text(),'😉B\nNo')
  assert.equal(t.get_version(),t.get_saved_version())
  t.redo()
  assert.equal(t.get_caret_line(),1)
  key(game,4194317)
  key(game,4194308)
  assert.equal(t.text,'A🍎Erth\nSouth')
  key(game,4194309)
  key(game,4194306)
  key(game,0,{},0x1f609)
  assert.equal(t.text,'A🍎\n\t😉Erth\nSouth')
  assert.equal(t.get_indent_level(1),4)
  assert.equal(t.get_first_non_whitespace_column(1),1)
  assert.equal(t.get_caret_column(),2)
  game.frame(1/60)
  assert.equal(events.filter(v=>v==='change').length,1)
  assert.equal(events.filter(v=>v==='caret').length,2)
})

test('TextEdit recalculates wrapped rows after resizing and maps drag selection through scroll offsets',()=>{
  const t=new TextEdit()
  t.wrap_mode=1
  t.text='one two three four five six\nseven\neight\nnine'
  const game=mount(t,96,70)
  const rows=t.get_line_wrapped_text(0)
  assert.ok(rows.length>=2)
  assert.equal(rows.join(''),t.get_line(0))
  assert.equal(t.get_line_wrap_count(0)+1,rows.length)
  assert.equal(t.get_total_visible_line_count(),rows.length+3)
  t.size=new Vector2(320,70)
  assert.equal(t.get_line_wrap_count(0),0)
  t.set_line_as_first_visible(1)
  assert.equal(t.get_first_visible_line(),1)
  const p=new Vector2(4,12),q=new Vector2(260,38)
  game.tree.inputEvent(new InputEventMouseButton(p,1,true))
  game.tree.inputEvent(new InputEventScreenDrag(q,-1,q.minus(p)))
  game.tree.inputEvent(new InputEventMouseButton(q,1,false))
  assert.equal(t.get_selected_text(),'seven\neight')
  t.set_caret_line(3)
  t.adjust_viewport_to_caret()
  assert.ok(t.is_caret_visible())
  assert.equal(t.get_last_full_visible_line(),3)
  t.editable=false
  const old=t.text
  key(game,65)
  assert.equal(t.text,old)
})

test('TextEdit requests a multiline mini keyboard and ignores late SDK callbacks after switching fields',()=>{
  let options,handlers={},closed=0
  const sdk={showKeyboard:v=>{options=v},hideKeyboard:()=>closed++}
  for(const key of ['Input','Confirm','Complete']){
    sdk['onKeyboard'+key]=fn=>{handlers[key]=fn}
    sdk['offKeyboard'+key]=fn=>{if(handlers[key]===fn)delete handlers[key]}
  }
  const text=new TextEdit(),game=mount(text,180,100,miniTextInput(sdk))
  text.grab_focus()
  assert.ok(options.multiple)
  const late=handlers.Input
  handlers.Input({value:'丰收\n🍐'})
  assert.equal(text.get_caret_line(),1)
  assert.equal(text.get_caret_column(),1)
  handlers.Confirm({value:'丰收\n🍐🍐'})
  assert.equal(text.has_focus(),false)
  assert.equal(text.text,'丰收\n🍐🍐')
  assert.equal(closed,1)
  assert.deepEqual(handlers,{})
  late({value:'stale'})
  assert.equal(text.text,'丰收\n🍐🍐')
  game.frame(0)
})

test('ButtonGroup keeps detached members, releases disposed nodes and tolerates reassignment during toggles',()=>{
  const owner=new Control(),group=new ButtonGroup(),other=new ButtonGroup()
  const a=new CheckBox(),b=new CheckBox(),c=new CheckBox()
  for(const btn of [a,b,c]){btn.button_group=group;owner.add_child(btn)}
  mount(owner)
  owner.remove_child(a)
  a.set_pressed_no_signal(true)
  c.set_pressed_no_signal(true)
  assert.equal(group.get_buttons().length,3)
  const events=[]
  a.toggled.connect(v=>{events.push(['a',v]);c.button_group=other})
  b.toggled.connect(v=>events.push(['b',v]))
  b.pressed.connect(()=>events.push('pressed'))
  group.pressed.connect(btn=>events.push(btn===b?'group':'unexpected'))
  b.press()
  assert.deepEqual(events,[['a',false],'group',['b',true],'pressed'])
  assert.equal(group.get_pressed_button(),b)
  assert.equal(other.get_pressed_button(),c)
  assert.equal(group.get_buttons().length,2)
  b.press()
  assert.equal(b.is_pressed(),true)
  group.set_allow_unpress(true)
  b.press()
  assert.equal(group.get_pressed_button(),null)
  a.free()
  assert.deepEqual([...group.get_buttons()],[b])
  b.free()
  assert.equal(group.get_buttons().length,0)
  assert.equal(other.get_buttons().length,1)
})

test('Button mask captures secondary mouse drags, keeps visual state outside and tints the icon',()=>{
  const button=new Button(),game=mount(button)
  const at=new Vector2(10,10),away=new Vector2(250,80)
  const click=(index,pressed,pos=at)=>game.tree.inputEvent(new InputEventMouseButton(pos,index,pressed))
  const events=[]
  button.button_mask=2
  button.keep_pressed_outside=true
  button.button_down.connect(()=>events.push('down'))
  button.pressed.connect(()=>events.push('press'))
  button.button_up.connect(()=>events.push('up'))
  click(1,true);click(1,false)
  assert.deepEqual(events,[])
  click(2,true)
  game.tree.inputEvent(new InputEventMouseMotion(away,away.minus(at),2))
  assert.equal(button.get_draw_mode(),1)
  click(2,false,away)
  assert.deepEqual(events,['down','up'])
  click(2,true);click(2,false)
  assert.deepEqual(events,['down','up','down','press','up'])
  assert.ok(button.is_hovered())
  button.icon={width:8,height:8}
  button.add_theme_color_override('icon_hover_color',new Color(.5,.25,.1,.9))
  const list=[]
  button.drawCommands([1,0,0,1,0,0],list)
  const image=list.find(x=>x.kind==='image')
  assert.deepEqual(image.tint,new Color(.5,.25,.1,.9))
})

test('live flat and empty styles respect content overrides, signal batching and detached subscriptions',()=>{
  const panel=new PanelContainer(),root=new Control(),box=new StyleBoxFlat(),other=new StyleBoxEmpty()
  root.add_child(panel)
  const game=mount(root)
  const events=[]
  panel.theme_changed.connect(()=>events.push('theme'))
  box.changed.connect(()=>events.push('style'))
  panel.begin_bulk_theme_override()
  panel.add_theme_stylebox_override('panel',box)
  box.set_border_width_all(2)
  box.set_border_width(0,5)
  box.content_margin_top=3
  assert.deepEqual(events,['style','style','style'])
  panel.end_bulk_theme_override()
  game.frame(1/60)
  assert.deepEqual(events,['style','style','style','theme'])
  assert.deepEqual(panel.get_combined_minimum_size(),new Vector2(7,5))
  assert.deepEqual(box.get_offset(),new Vector2(5,3))
  const copy=box.duplicate(true)
  copy.content_margin_top=-3
  assert.equal(copy.get_margin(1),2)
  assert.equal(box.get_margin(1),3)
  panel.add_theme_stylebox_override('panel',other)
  events.length=0
  box.bg_color=new Color(1,0,0)
  assert.deepEqual(events,['style'])
  other.set_content_margin_all(7)
  assert.deepEqual(panel.get_minimum_size(),new Vector2(14,14))
  assert.deepEqual(events,['style','theme'])
  root.remove_child(panel)
  panel.free()
  other.content_margin_bottom=8
  assert.deepEqual(events,['style','theme'])
})

test('asymmetric translucent styles never blend two overlapping strips at a pixel',()=>{
  const panel=new Panel(),box=new StyleBoxFlat()
  panel.size=new Vector2(76,45)
  panel.add_theme_stylebox_override('panel',box)
  box.bg_color=new Color(1,0,0,.6)
  box.border_color=new Color(0,0,1,.8)
  box.border_width_left=6
  box.border_width_bottom=4
  box.border_width_right=1
  box.corner_radius_top_left=15
  box.corner_radius_top_right=3
  box.corner_radius_bottom_right=11
  box.expand_margin_top=2
  const out=[]
  panel.drawCommands([1,0,0,1,0,0],out)
  const samples=new Map()
  for(const cmd of out){
    assert.equal(cmd.kind,'rect')
    const [,,,,x,y]=cmd.transform
    for(let j=y;j<y+cmd.size.y;j++)for(let i=x;i<x+cmd.size.x;i++){
      const index=j*76+i
      assert.equal(samples.has(index),false,'overlap at '+[i,j])
      samples.set(index,cmd.color)
    }
  }
  assert.equal(samples.get(-2*76),undefined)
  assert.deepEqual(samples.get(-2*76+30),box.bg_color)
  assert.deepEqual(samples.get(40*76+3),box.border_color)
  assert.deepEqual(samples.get(22*76+12),box.bg_color)
  assert.deepEqual(samples.get(44*76+43),box.border_color)
})

function labelWithCells(){
  const cells=Array.from('ab c😀d…').map((ch,id)=>['|'+ch,[10,10,[[id,0,0,1]]]])
  const glyphs=Object.fromEntries(cells.map((_,id)=>[id,id===2?[[]]:[[0,10*id,0,10,10,0,-8]]]))
  const font={height:10,ascent:8,size:10,units:1,pages:['text'],glyphs,runs:Object.fromEntries(cells)}
  return new Label({font,line_spacing:2})
}

test('Label wraps after container and anchor resizing without recursively measuring its own size',()=>{
  const root=new Control(),column=new VBoxContainer(),label=labelWithCells()
  const caption=labelWithCells()
  root.add_child(column)
  root.add_child(caption)
  column.add_child(label)
  column.size=new Vector2(50,100)
  caption.anchor_right=1
  caption.anchor_top=1
  for(const node of [label,caption]){
    node.text='ab cd ab cd'
    node.autowrap_mode=3
  }
  const game=mount(root,50,120)
  game.frame(1/60)
  assert.equal(label.get_line_count(),2)
  assert.equal(caption.get_line_count(),2)
  assert.equal(label.size.y,22)
  column.size=new Vector2(120,100)
  root.size=new Vector2(120,120)
  game.frame(1/60)
  game.frame(1/60)
  assert.equal(label.get_line_count(),1)
  assert.equal(label.size.y,10)
  assert.equal(caption.get_line_count(),1)
  assert.equal(caption.size.y,10)
})

test('Label counts Unicode code points, preserves positions after shaping and trims at a cluster boundary',()=>{
  const label=labelWithCells()
  label.text='a😀bc'
  label.horizontal_alignment=2
  const game=mount(label,50,20)
  label.visible_characters=2
  assert.equal(label.get_total_character_count(),4)
  assert.equal(label.visible_ratio,.5)
  assert.deepEqual(game.frame(0).map(c=>c.offset.x),[30,40])
  label.visible_characters_behavior=1
  assert.deepEqual(game.frame(0).map(c=>c.offset.x),[10,20])
  label.visible_characters_behavior=4
  assert.deepEqual(game.frame(0).map(c=>c.offset.x),[30,40])
  label.visible_characters=-1
  label.text_overrun_behavior=5
  label.size=new Vector2(31,20)
  const commands=game.frame(0)
  assert.deepEqual(commands.map(c=>c.offset.x),[1,11,21])
  assert.equal(commands.at(-1).texture.source[0],60)
  label.text_overrun_behavior=0
  label.clip_text=true
  assert.ok(game.frame(0).every(c=>c.clip))
})

test('Theme cascades variation and Control slots and defers repeated resource changes in order',()=>{
  const root=new Control(),group=new Control(),label=labelWithCells(),other=new Button()
  root.add_child(group);group.add_child(label);root.add_child(other)
  const game=mount(root,200,160),a=new Theme(),b=new Theme()
  const red=new Color(1,0,0),green=new Color(0,1,0),blue=new Color(0,0,1)
  a.set_color('font_color','Label',red)
  a.set_color('odd','Control',blue)
  a.set_constant('line_spacing','Label',14)
  a.set_default_base_scale(1.5)
  const events=[]
  root.theme_changed.connect(()=>events.push('root'))
  group.theme_changed.connect(()=>events.push('group'))
  label.theme_changed.connect(()=>events.push('label'))
  root.set_theme(a)
  assert.deepEqual(events,['root','group','label'])
  assert.deepEqual(label.get_theme_color('font_color'),red)
  assert.deepEqual(other.get_theme_color('odd'),blue)
  assert.equal(label.has_theme_color_override('font_color'),false)
  events.length=0
  a.set_color('font_color','Label',green)
  a.set_color('odd','Control',red)
  assert.deepEqual(label.get_theme_color('font_color'),red)
  game.frame(1/60)
  assert.deepEqual(events,['root','group','label','root','group','label'])
  assert.deepEqual(label.get_theme_color('font_color'),green)
  b.set_color('font_color','Control',blue)
  b.set_type_variation('Title','Label')
  b.set_type_variation('Headline','Title')
  b.set_color('font_color','Title',red)
  group.theme=b
  assert.deepEqual(label.get_theme_color('font_color'),blue)
  label.theme_type_variation='Headline'
  assert.deepEqual(label.get_theme_color('font_color'),red)
  assert.equal(label.get_theme_default_base_scale(),1.5)
  assert.equal(label.get_theme_constant('line_spacing'),2) // explicitly assigned in labelWithCells
  label.add_theme_color_override('font_color',blue)
  group.theme=null
  assert.deepEqual(label.get_theme_color('font_color'),blue)
  label.remove_theme_color_override('font_color')
  assert.deepEqual(label.get_theme_color('font_color'),green)
  root.theme=null
  assert.deepEqual(label.get_theme_color('font_color'),new Color(1,1,1))
  assert.equal(label.has_theme_color('odd'),false)
})

test('Theme releases replaced style subscriptions and deep copies keep internal aliases',()=>{
  const t=new Theme(),box=new StyleBoxFlat(),empty=new StyleBoxEmpty()
  t.set_stylebox('panel','Panel',box)
  t.set_stylebox('panel','PanelContainer',box)
  const shallow=t.duplicate(),deep=t.duplicate(true)
  assert.equal(shallow.get_stylebox('panel','Panel'),box)
  assert.notEqual(deep.get_stylebox('panel','Panel'),box)
  assert.equal(deep.get_stylebox('panel','Panel'),deep.get_stylebox('panel','PanelContainer'))
  let n=0
  t.changed.connect(()=>n++)
  box.corner_radius_top_right=3
  assert.equal(n,1)
  t.set_stylebox('panel','Panel',empty)
  box.corner_radius_top_right=4
  assert.equal(n,3)
  t.clear_stylebox('panel','PanelContainer')
  box.corner_radius_top_right=5
  assert.equal(n,4)
  t.clear()
  empty.content_margin_top=5
  assert.equal(n,5)
})

test('Theme font size scales strict baked glyphs without requesting a platform font',()=>{
  const label=labelWithCells(),theme=new Theme()
  label.text='ab'
  theme.set_font_size('font_size','Label',20)
  label.theme=theme
  const game=mount(label,100,24)
  const out=game.frame(0)
  assert.deepEqual(label.get_minimum_size(),new Vector2(40,20))
  assert.deepEqual(out.map(c=>[c.texture.asset,c.offset.x,c.size.x,c.size.y]),[['text',0,20,20],['text',20,20,20]])
  assert.equal(out[0].texture.width,10)
})

test('LabelSettings updates linked labels, restores theme and paints only the active text layers',()=>{
  const label=labelWithCells(),settings=new LabelSettings()
  label.text='a'
  label.gdmini_ui={...label.gdmini_ui,font_color:[0,1,0,1]}
  const game=mount(label,64,48),red=new Color(1,0,0),blue=new Color(0,0,1)
  let changes=0
  settings.changed.connect(()=>changes++)
  settings.font_color=red
  settings.font_color=new Color(1,0,0)
  settings.font_size=20
  settings.add_stacked_outline()
  settings.set_stacked_outline_color(0,blue)
  settings.set_stacked_outline_size(0,1)
  settings.add_stacked_shadow()
  settings.set_stacked_shadow_offset(0,new Vector2(8,9))
  assert.equal(changes,7)
  label.label_settings=settings
  assert.equal(label.get_rendered_font_size(),10)
  assert.equal(label.get_minimum_size().y,20)
  assert.equal(label.get_rendered_font_size(),20)
  const cmds=game.frame(0)
  assert.deepEqual(cmds[0].offset,new Vector2(8,9))
  assert.deepEqual(cmds.at(-1).tint,red)
  assert.ok(cmds.slice(1,-1).every(c=>c.tint.equals(blue)))
  assert.equal(cmds.length,10)
  const copy=settings.duplicate(true)
  copy.set_stacked_outline_size(0,3)
  copy.remove_stacked_shadow(0)
  assert.equal(settings.get_stacked_outline_size(0),1)
  assert.equal(settings.stacked_shadow_count,1)
  label.set_label_settings(null)
  settings.font_size=12
  assert.equal(label.get_minimum_size().y,10)
  assert.deepEqual(game.frame(0).map(c=>c.tint),[new Color(0,1,0)])
})
