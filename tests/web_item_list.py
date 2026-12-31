"""Compare list geometry, scripted mutations, activation and selection with Godot 4.8."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=400
window/size/viewport_height=240
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="List" type="ItemList" parent="."]
offset_left = 12.0
offset_top = 12.0
offset_right = 212.0
offset_bottom = 92.0
item_count = 6
item_0/text = "Apple"
item_1/text = "Berry"
item_1/disabled = true
item_2/text = "Cherry"
item_3/text = "Date"
item_4/text = "Fig"
item_5/text = "Lemon"
[node name="Grid" type="ItemList" parent="."]
offset_left = 224.0
offset_top = 12.0
offset_right = 392.0
offset_bottom = 160.0
select_mode = 1
max_columns = 2
fixed_column_width = 74
theme_override_constants/v_separation = 8
item_count = 6
item_0/text = "Sun"
item_1/text = "Moon"
item_2/text = "Cloud"
item_3/text = "Stone"
item_3/selectable = false
item_4/text = "Water"
item_5/text = "Wind"
"""
SCRIPT="""extends Control
func _ready():
    var list: ItemList = $List
    var grid: ItemList = $Grid
    list.item_selected.connect(selected)
    list.item_activated.connect(activated)
    grid.multi_selected.connect(multi)
    list.get_v_scroll_bar().value_changed.connect(scroll)
    list.set_item_custom_bg_color(0,Color(0.8,0.1,0.2))
    grid.set_item_custom_fg_color(1,Color(0,1,0))

func selected(i: int):
    print("selected ",i)

func activated(i: int):
    print("activated ",i)

func multi(i: int, down: bool):
    print("toggle ",i," ",down)

func scroll(y: float):
    print("scroll ",y)

func make_list():
    var list := ItemList.new()
    list.select_mode = ItemList.SELECT_MULTI
    var i := list.add_item("Zulu")
    var j := list.add_item("Alpha")
    list.add_item("Echo",null,false)
    list.set_item_tooltip(j,"First")
    list.set_item_metadata(j,17)
    list.select(i)
    list.select(j,false)
    list.select(2,false)
    list.sort_items_by_text()
    list.move_item(0,1)
    list.remove_item(0)
    var items := list.get_selected_items()
    var result = [i,j,list.item_count,list.get_item_metadata(0),list.get_item_text(0),list.get_item_tooltip(0),
        list.is_item_selectable(0),list.is_anything_selected(),items.size(),items[0],items[1]]
    list.clear()
    list.free()
    return result

func copy_items():
    var grid: ItemList = $Grid
    var cloned := grid.duplicate() as ItemList
    var data = [cloned.item_count,cloned.get_item_text(4),cloned.is_item_selectable(3),cloned.select_mode,cloned.fixed_column_width]
    cloned.free()
    return data

func change(i: int):
    var list: ItemList = $List
    if i == 1:
        list.max_columns = 2
    elif i == 2:
        list.same_column_width = true
    elif i == 3:
        list.fixed_column_width = 80
        list.max_columns = 0
    elif i == 4:
        list.auto_height = true
    elif i == 5:
        list.auto_width = true
    elif i == 6:
        list.auto_height = false
        list.auto_width = false
        list.wraparound_items = false
    elif i == 7:
        list.select(2)
        list.center_on_current()
    elif i == 8:
        list.wraparound_items = true
        list.max_columns = 1
        list.fixed_column_width = 0
        list.same_column_width = false
        list.deselect_all()
    list.force_update_list_size()
"""

# x,y,button (or key),command or control,shift,double click. All points are in viewport coordinates.
ACTIONS=[
    [32,28,1,0,0,0], [32,28,1,0,0,0], [32,50,1,0,0,0], [32,28,1,0,0,1],
    [0,0,4194322,0,0,0], [0,0,4194309,0,0,0], [32,28,5,0,0,0],
    [242,28,1,0,0,0], [325,28,1,1,0,0], [242,28,1,1,0,0], [242,92,1,0,1,0],
    [325,57,1,0,0,0], [242,92,1,0,0,0], [325,146,1,0,0,0], [325,92,2,0,0,0],
]
NATIVE="""extends SceneTree
func _initialize():
    run.call_deferred()

func dims(bar):
    return [bar.visible,bar.value,bar.max_value,bar.page]

func geometry(list):
    var min_size = list.get_minimum_size()
    var data = [[list.size.x,list.size.y,min_size.x,min_size.y],dims(list.get_h_scroll_bar()),dims(list.get_v_scroll_bar())]
    for i in range(list.item_count):
        var r = list.get_item_rect(i)
        data.append([r.position.x,r.position.y,r.size.x,r.size.y,list.get_item_rect(i,false).size.x])
    for p in [Vector2(1,1),Vector2(100,14),Vector2(28,26),Vector2(198,78),Vector2(18,96)]:
        data.append([list.get_item_at_position(p,true),list.get_item_at_position(p)])
    return data

func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    var list = scene.get_node("List")
    var grid = scene.get_node("Grid")
    var rows = [scene.make_list(),scene.copy_items()]
    var events = []
    for control in [list,grid]:
        control.item_selected.connect(func(i): events.append(["selected",i]))
        control.multi_selected.connect(func(i,v): events.append(["multi",i,v]))
        control.item_activated.connect(func(i): events.append(["activated",i]))
        control.item_clicked.connect(func(i,_p,b): events.append(["click",i,b]))
        control.empty_clicked.connect(func(_p,b): events.append(["empty",b]))
    for i in range(9):
        scene.change(i)
        await process_frame
        await process_frame
        rows.append(geometry(list))
    rows.append(geometry(grid))
    for op in ACTIONS:
        events.clear()
        for down in [true,false]:
            var ev
            if op[2] > 7:
                list.grab_focus()
                ev = InputEventKey.new()
                ev.keycode = op[2]
            else:
                ev = InputEventMouseButton.new()
                ev.button_index = op[2]
                ev.position = Vector2(op[0],op[1])
                ev.double_click = op[5] != 0 and down
            ev.command_or_control_autoremap = op[3] != 0
            ev.shift_pressed = op[4] != 0
            ev.pressed = down
            if op[2] > 7:
                Input.parse_input_event(ev)
                Input.flush_buffered_events()
            else:
                root.push_input(ev,true)
            await process_frame
        rows.append([Array(list.get_selected_items()),Array(grid.get_selected_items()),events.duplicate()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
""".replace('ACTIONS',str(ACTIONS))

JS="""
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const [list,grid]=scene.get_children()
const dims=bar=>[bar.visible,bar.value,bar.max_value,bar.page]
function geometry(list){
  const m=list.get_minimum_size()
  const data=[[list.size.x,list.size.y,m.x,m.y],dims(list.get_h_scroll_bar()),dims(list.get_v_scroll_bar())]
  for(let i=0;i<list.item_count;i++){
    const r=list.get_item_rect(i)
    data.push([r.position.x,r.position.y,r.size.x,r.size.y,list.get_item_rect(i,false).size.x])
  }
  for(const [x,y] of [[1,1],[100,14],[28,26],[198,78],[18,96]]){
    const p=new pkg.Vector2(x,y)
    data.push([list.get_item_at_position(p,true),list.get_item_at_position(p)])
  }
  return data
}
const rows=[scene.make_list(),scene.copy_items()],events=[]
for(const control of [list,grid]){
  control.item_selected.connect(i=>events.push(['selected',i]))
  control.multi_selected.connect((i,v)=>events.push(['multi',i,v]))
  control.item_activated.connect(i=>events.push(['activated',i]))
  control.item_clicked.connect((i,p,b)=>events.push(['click',i,b]))
  control.empty_clicked.connect((p,b)=>events.push(['empty',b]))
}
for(let i=0;i<9;i++){
  scene.change(i)
  game.frame(1/60);game.frame(1/60)
  rows.push(geometry(list))
}
rows.push(geometry(grid))
for(const [x,y,k,ctrl,shift,twice] of ACTIONS){
  events.length=0
  const mods={ctrl:!!ctrl,shift:!!shift}
  for(const down of [true,false]){
    const p=new pkg.Vector2(x,y)
    if(k>7)list.grab_focus()
    game.tree.inputEvent(k>7?new pkg.InputEventKey(k,k,down,mods):
      new pkg.InputEventMouseButton(p,k,down,false,false,p,undefined,mods,1,!!twice&&down))
    game.frame(1/60)
  }
  rows.push([list.get_selected_items(),grid.get_selected_items(),events.slice()])
}
log(JSON.stringify(rows))
""".replace('ACTIONS',str(ACTIONS))


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_item_list','ui_scroll','gui_focus','fonts','host_features'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE),tolerance=1e-5)
    for prop in (['item_8/text','outside'],['item_1/disabled',3],['item_0/tag','x']):
        bad=deepcopy(raw)
        node=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='List')
        node['props'].append(prop)
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']=='UI_ITEMS',error.issue
        else:
            raise AssertionError('unsupported item field accepted '+str(prop))
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-item-list-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS ItemList geometry, mutation, duplication and input against Godot 4.8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-item-list-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
