"""Run one authored menu and tree against stock 4.8 and the exported module."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from p5_shared import HOME, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=480
window/size/viewport_height=320
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 480.0
offset_bottom = 320.0
script = ExtResource("1")
[node name="Menu" type="MenuButton" parent="."]
offset_right = 122.0
offset_bottom = 36.0
text = "Files"
item_count = 4
popup/item_0/text = "Open"
popup/item_0/id = 11
popup/item_1/separator = true
popup/item_2/text = "Locked"
popup/item_2/disabled = true
popup/item_3/text = "Show"
popup/item_3/checkable = 1
popup/item_3/checked = true
popup/item_3/id = 40
[node name="Context" type="PopupMenu" parent="."]
item_count = 2
item_0/text = "Color"
item_0/id = 7
item_1/text = "Teal"
item_1/checkable = 2
item_1/indeterminate = true
[node name="Files" type="Tree" parent="."]
offset_left = 140.0
offset_top = 10.0
offset_right = 460.0
offset_bottom = 270.0
columns = 2
column_titles_visible = true
hide_root = true
"""
SCRIPT="""extends Control
func _ready():
    var t: Tree = $Files
    t.set_column_title(0,"Name")
    t.set_column_title(1,"Value")
    t.set_column_custom_minimum_width(0,152)
    t.set_column_expand(0,false)
    var head := t.create_item()
    head.set_text(0,"root")
    var a := head.create_child()
    a.set_text(0,"alpha")
    a.set_metadata(0,89)
    a.set_cell_mode(1,TreeItem.CELL_MODE_CHECK)
    a.set_editable(1,true)
    var b := t.create_item(a)
    b.set_text(0,"beta")
    b.set_cell_mode(1,TreeItem.CELL_MODE_CHECK)
    b.set_editable(1,true)
    var c := t.create_item()
    c.set_text(0,"gamma")
    c.set_cell_mode(1,TreeItem.CELL_MODE_RANGE)
    c.set_range_config(1,0,5,0.5)
    c.set_range(1,3.7)

func menu_data():
    var m: MenuButton = $Menu
    var p := m.get_popup()
    var other: PopupMenu = $Context
    p.add_radio_check_item("Radio",57)
    p.add_multistate_item("States",3,1,92)
    p.toggle_item_multistate(5)
    p.set_item_metadata(0,"source")
    p.set_item_tooltip(0,"file")
    p.set_item_accelerator(0,KEY_O)
    var copy := m.duplicate() as MenuButton
    var q := copy.get_popup()
    other.position = Vector2i(45,33)
    other.submenu_popup_delay = 0.5
    var context_copy := other.duplicate() as PopupMenu
    var result := [p == m.get_popup(), m.item_count, m.get_child_count(), p.get_item_text(0),
        p.get_item_id(0), p.is_item_separator(1), p.is_item_disabled(2), p.is_item_checked(3),
        p.get_item_index(40),p.get_item_metadata(0),p.get_item_tooltip(0),p.is_item_radio_checkable(4),
        p.get_item_multistate(5),p.get_item_multistate_max(5),q.get_item_id(0),q.is_item_checked(3),
        other.item_count,other.get_item_id(0),other.is_item_radio_checkable(1),other.is_item_indeterminate(1),
        context_copy.position.x,context_copy.position.y,context_copy.submenu_popup_delay,context_copy.get_item_id(0)]
    context_copy.free()
    copy.free()
    return result

func tree_data():
    var t: Tree = $Files
    var a := t.get_root().get_first_child()
    var b := a.get_child(0)
    var c := a.get_next()
    var extra := t.create_item(a,0)
    extra.set_text(0,"extra")
    extra.move_after(b)
    a.remove_child(extra)
    c.add_child(extra)
    extra.visible = false
    var result := [a.get_class(),a.get_tree() == t,b.get_parent() == a,b.get_next_in_tree() == c,
        a.get_child(-1)==b,c.get_child_count(),extra.get_parent()==c,extra.get_index(),
        a.get_metadata(0),b.get_cell_mode(1),c.get_range(1),c.get_next_visible()==null]
    a.set_checked(1,true)
    a.propagate_check(1)
    b.select(0)
    a.collapsed = true
    result.append([a.is_checked(1),b.is_checked(1),t.get_selected()==a,t.get_selected_column(),
        b.is_visible_in_tree(),a.get_next_visible()==c,a.get_next_in_tree()==b])
    a.collapsed = false
    t.deselect_all()
    t.select_mode = Tree.SELECT_ROW
    b.select(1)
    result.append([b.is_selected(0),b.is_selected(1),t.get_selected_column()])
    t.deselect_all()
    t.select_mode = Tree.SELECT_MULTI
    a.select(0)
    b.select(1,false)
    result.append([t.get_selected()==a,t.get_next_selected(null)==a,t.get_next_selected(a)==b])
    t.set_selected(c,0)
    t.deselect_all()
    t.select_mode = Tree.SELECT_SINGLE
    return result

func show_menu():
    var m: MenuButton = $Menu
    m.show_popup()
    var p := m.get_popup()
    var row := [p.visible,p.get_focused_item(),m.button_pressed]
    p.hide()
    row.append([p.visible,p.get_focused_item(),m.button_pressed])
    return row

func linked_popup():
    var choice := OptionButton.new()
    choice.add_item("First",7)
    choice.add_item("Second",8)
    var p := choice.get_popup()
    p.set_item_metadata(1,"metadata")
    choice.select(1)
    var values := [choice.item_count,p==choice.get_popup(),p.is_item_radio_checkable(1),p.is_item_checked(1),
        choice.get_selected_metadata(),p.get_item_index(7)]
    choice.free()
    var menu: PopupMenu = $Context
    var sub := PopupMenu.new()
    sub.name = "Details"
    menu.add_submenu_node_item("Sub",sub)
    sub.add_item("Game",17)
    var k := InputEventKey.new()
    k.keycode = KEY_T
    var s := Shortcut.new()
    s.resource_name = "Quick"
    s.events = [k]
    menu.add_check_shortcut(s,96)
    values.append([menu.get_item_submenu_node(2)==sub,menu.get_item_submenu(2),menu.get_item_text(3),
        menu.get_item_shortcut(3)==s,menu.activate_item_by_event(k,true),menu.activate_item_by_event(k)])
    menu.popup()
    values.append(menu.visible)
    menu.hide()
    return values
"""

NATIVE="""extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    var m = scene.get_node("Menu")
    var p = m.get_popup()
    var t = scene.get_node("Files")
    var events = []
    m.about_to_popup.connect(func(): events.append("menu"))
    m.toggled.connect(func(on): events.append(["toggle",on]))
    p.about_to_popup.connect(func(): events.append("popup"))
    p.popup_hide.connect(func(): events.append("hide"))
    p.visibility_changed.connect(func(): events.append(["visible",p.visible]))
    p.id_pressed.connect(func(i): events.append(["id",i]))
    p.index_pressed.connect(func(i): events.append(["index",i]))
    t.cell_selected.connect(func(): events.append("cell"))
    t.item_selected.connect(func(): events.append("item"))
    t.multi_selected.connect(func(item,i,on): events.append(["multi",item.get_text(0),i,on]))
    t.item_collapsed.connect(func(item): events.append(["fold",item.get_text(0),item.collapsed]))
    t.check_propagated_to_item.connect(func(item,i): events.append(["check",item.get_text(0),i]))
    t.item_edited.connect(func(): events.append(["edit",t.get_edited_column()]))
    t.item_mouse_selected.connect(func(_pt,button): events.append(["mouse",button]))
    t.column_title_clicked.connect(func(i,b): events.append(["title",i,b]))
    var rows = [scene.menu_data(),scene.tree_data(),events.duplicate()]
    events.clear()
    await process_frame
    await process_frame
    var a = t.get_root().get_first_child()
    var r = t.get_item_area_rect(a.get_child(0),1)
    var v = t.get_minimum_size()
    rows.append([v.x,v.y,t.get_column_width(0),t.get_column_width(1),r.position.x,r.position.y,r.size.x,r.size.y])
    rows.append(scene.show_menu())
    var shortcut = InputEventKey.new()
    shortcut.keycode = KEY_O
    shortcut.pressed = true
    rows.append([p.activate_item_by_event(shortcut),events.duplicate()])
    rows.append(scene.linked_popup())
    for pt in [Vector2(195,22),Vector2(204,58),Vector2(330,85),Vector2(152,57),Vector2(152,57)]:
        events.clear()
        for down in [true,false]:
            var e = InputEventMouseButton.new()
            e.position = pt
            e.button_index = MOUSE_BUTTON_LEFT
            e.pressed = down
            root.push_input(e,true)
            await process_frame
        rows.append([events.duplicate(),a.collapsed,a.get_child(0).is_checked(1)])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""

JS="""
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const [m,context,t]=scene.get_children(),p=m.get_popup()
const events=[]
m.about_to_popup.connect(()=>events.push('menu'))
m.toggled.connect(on=>events.push(['toggle',on]))
p.about_to_popup.connect(()=>events.push('popup'))
p.popup_hide.connect(()=>events.push('hide'))
p.visibility_changed.connect(()=>events.push(['visible',p.visible]))
p.id_pressed.connect(i=>events.push(['id',i]))
p.index_pressed.connect(i=>events.push(['index',i]))
t.cell_selected.connect(()=>events.push('cell'))
t.item_selected.connect(()=>events.push('item'))
t.multi_selected.connect((item,i,on)=>events.push(['multi',item.get_text(0),i,on]))
t.item_collapsed.connect(item=>events.push(['fold',item.get_text(0),item.collapsed]))
t.check_propagated_to_item.connect((item,i)=>events.push(['check',item.get_text(0),i]))
t.item_edited.connect(()=>events.push(['edit',t.get_edited_column()]))
t.item_mouse_selected.connect((pt,b)=>events.push(['mouse',b]))
t.column_title_clicked.connect((i,b)=>events.push(['title',i,b]))
const rows=[scene.menu_data(),scene.tree_data(),events.slice()]
events.length=0
game.frame(1/60);game.frame(1/60)
const a=t.get_root().get_first_child(),r=t.get_item_area_rect(a.get_child(0),1),v=t.get_minimum_size()
rows.push([v.x,v.y,t.get_column_width(0),t.get_column_width(1),r.position.x,r.position.y,r.size.x,r.size.y])
rows.push(scene.show_menu())
rows.push([p.activate_item_by_event(new pkg.InputEventKey(79,79,true)),events.slice()])
rows.push(scene.linked_popup())
for(const [x,y] of [[195,22],[204,58],[330,85],[152,57],[152,57]]){
  events.length=0
  for(const down of [true,false]){
    game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(x,y),1,down))
    game.frame(1/60)
  }
  rows.push([events.slice(),a.collapsed,a.get_child(0).is_checked(1)])
}
const baseline=game.frame(0).length
m.show_popup()
if(game.frame(0).length<=baseline)throw Error('missing overlay')
events.length=0
for(const k of [4194322,4194309])game.tree.inputEvent(new pkg.InputEventKey(k,k,true))
if(p.visible||JSON.stringify(events.slice(-2))!==JSON.stringify([['id',40],['index',3]]))throw Error('popup keyboard')
log(JSON.stringify(rows))
"""


def run(work):
    project=work/'project'
    project.mkdir()
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_menu','ui_popup_menu','ui_option_popup','ui_tree','fonts','shortcut'}<={f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE))
    for key,value in [('popup/item_4/id',90),('popup/item_0/checkable',3),('popup/item_0/indeterminate',1)]:
        bad=deepcopy(raw)
        menu=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='Menu')
        menu['props'].append([key,value])
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']=='UI_ITEMS',error.issue
        else:
            raise AssertionError('invalid menu field accepted '+key)
    print('PASS MenuButton, PopupMenu, Tree and TreeItem fields, layout, selection, checks and signals')


if __name__=='__main__':
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-tree-menu-',dir=base) as tmp:
        run(Path(tmp))
