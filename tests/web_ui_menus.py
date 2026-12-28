"""Compare menu and scroll layouts, input and signals on stock 4.8 and the generated game."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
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
[node name="List" type="ScrollContainer" parent="."]
offset_left = 8.0
offset_top = 8.0
offset_right = 172.0
offset_bottom = 99.0
[node name="Body" type="Control" parent="List"]
layout_mode = 2
custom_minimum_size = Vector2(322,209)
[node name="Choice" type="OptionButton" parent="."]
offset_left = 240.0
offset_top = 8.0
offset_right = 400.0
offset_bottom = 48.0
selected = 0
item_count = 3
popup/item_0/text = "Music"
popup/item_0/id = 5
popup/item_1/text = "FX"
popup/item_1/id = 17
popup/item_2/text = "Other"
popup/item_2/disabled = true
popup/item_2/id = 18
[node name="Pages" type="TabContainer" parent="."]
offset_left = 8.0
offset_top = 133.0
offset_right = 220.0
offset_bottom = 258.0
tab_0/title = "Music"
[node name="First" type="Control" parent="Pages"]
custom_minimum_size = Vector2(80,20)
layout_mode = 2
[node name="FX" type="Control" parent="Pages"]
custom_minimum_size = Vector2(100,30)
layout_mode = 2
[node name="Strip" type="TabBar" parent="."]
offset_left = 240.0
offset_top = 133.0
offset_right = 440.0
offset_bottom = 173.0
tab_count = 3
tab_0/title = "Music"
tab_1/title = "FX"
tab_1/disabled = true
tab_2/title = "Other"
"""
SCRIPT="""extends Control

func _ready():
    var list: ScrollContainer = $List
    var v := list.get_v_scroll_bar()
    v.value_changed.connect(on_scroll)
    var opt: OptionButton = $Choice
    opt.item_selected.connect(on_choice)
    var pages: TabContainer = $Pages
    pages.tab_changed.connect(on_page)

func on_scroll(value: float):
    print("scrolled ", value)

func on_choice(index: int):
    print("choice ", index)

func on_page(index: int):
    print("page ", index)

func copied():
    var choice: OptionButton = $Choice
    var strip: TabBar = $Strip
    var pages: TabContainer = $Pages
    return [choice.duplicate(),strip.duplicate(),pages.duplicate()]

func create_choice() -> OptionButton:
    var pick := OptionButton.new()
    pick.add_item("Small", 10)
    pick.add_separator("Units")
    pick.add_item("Large")
    pick.set_item_metadata(2, "L")
    pick.select(2)
    return pick

func change(i: int):
    var list: ScrollContainer = $List
    var pages: TabContainer = $Pages
    var choice: OptionButton = $Choice
    var strip: TabBar = $Strip
    if i == 1:
        list.scroll_horizontal = 200
        list.set_v_scroll(45)
        choice.select(1)
        pages.current_tab = 1
        strip.select_next_available()
    elif i == 2:
        list.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
        choice.set_item_text(1, "New")
        pages.tab_alignment = TabBar.ALIGNMENT_CENTER
        pages.tabs_position = TabContainer.POSITION_BOTTOM
        pages.set_tab_title(1, "New")
        strip.set_tab_hidden(1, true)
    elif i == 3:
        list.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
        list.scroll_horizontal = 0
        pages.tabs_visible = false
        pages.select_previous_available()
        strip.add_tab("More")
        choice.add_item("More", 99)
    elif i == 4:
        list.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
        list.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
        list.scroll_vertical = 0
        pages.tabs_visible = true
        pages.use_hidden_tabs_for_min_size = true
        pages.current_tab = 0
        strip.remove_tab(2)
        choice.remove_item(1)
"""
NATIVE="""extends SceneTree
func _initialize():
    run.call_deferred()
func dims(c):
    var m = c.get_minimum_size()
    return [m.x,m.y,c.position.x,c.position.y,c.size.x,c.size.y,c.visible]
func tab(c):
    var row = [dims(c),c.current_tab,c.get_previous_tab(),c.get_tab_count()]
    for i in c.get_tab_count():
        row.append([c.get_tab_title(i),c.is_tab_hidden(i),c.is_tab_disabled(i)])
    return row
func pick(c):
    var row = [c.item_count,c.selected,c.text,c.get_selectable_item(),c.get_selectable_item(true)]
    if c.selected >= 0:
        row.append([c.get_selected_id(),c.get_selected_metadata()])
    for i in c.item_count:
        row.append([c.get_item_text(i),c.get_item_id(i),c.is_item_disabled(i),c.is_item_separator(i)])
    return row
func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    var list = scene.get_node("List")
    var choice = scene.get_node("Choice")
    var pages = scene.get_node("Pages")
    var strip = scene.get_node("Strip")
    var e = scene.create_choice()
    var rows = [pick(e)]
    e.free()
    var events = []
    pages.tab_selected.connect(func(i): events.append(["page selected",i]))
    pages.tab_changed.connect(func(i): events.append(["page changed",i]))
    strip.tab_selected.connect(func(i): events.append(["tab selected",i]))
    strip.tab_changed.connect(func(i): events.append(["tab changed",i]))
    choice.item_selected.connect(func(i): events.append(["choice",i]))
    for i in range(5):
        events.clear()
        scene.change(i)
        await process_frame
        await process_frame
        var h = list.get_h_scroll_bar()
        var v = list.get_v_scroll_bar()
        var row = [dims(list),list.get_child_count(),dims(list.get_child(0)),list.scroll_horizontal,list.scroll_vertical,
            [h.page,h.value,h.max_value,h.visible], [v.page,v.value,v.max_value,v.visible],
            dims(choice),pick(choice),tab(pages),tab(strip),pages.get_current_tab_control().name,
            events.duplicate()]
        for child in pages.get_children():
            if child.visible:
                row.append(dims(child))
        if i == 1:
            var copies = scene.copied()
            row.append([pick(copies[0]),copies[1].current_tab,copies[1].get_tab_title(2),
                copies[2].current_tab,copies[2].get_tab_title(0)])
            for copy in copies:
                copy.free()
        rows.append(row)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const [list,choice,pages,strip]=scene.get_children()
function dims(c){
  const m=c.get_minimum_size()
  return [m.x,m.y,c.position.x,c.position.y,c.size.x,c.size.y,c.visible]
}
function tab(c){
  const row=[dims(c),c.current_tab,c.get_previous_tab(),c.get_tab_count()]
  for(let i=0;i<c.get_tab_count();i++)
    row.push([c.get_tab_title(i),c.is_tab_hidden(i),c.is_tab_disabled(i)])
  return row
}
function pick(c){
  const row=[c.item_count,c.selected,c.text,c.get_selectable_item(),c.get_selectable_item(true)]
  if(c.selected>=0)row.push([c.get_selected_id(),c.get_selected_metadata()])
  for(let i=0;i<c.item_count;i++)
    row.push([c.get_item_text(i),c.get_item_id(i),c.is_item_disabled(i),c.is_item_separator(i)])
  return row
}
const rows=[pick(scene.create_choice())],events=[]
pages.tab_selected.connect(i=>events.push(['page selected',i]))
pages.tab_changed.connect(i=>events.push(['page changed',i]))
strip.tab_selected.connect(i=>events.push(['tab selected',i]))
strip.tab_changed.connect(i=>events.push(['tab changed',i]))
choice.item_selected.connect(i=>events.push(['choice',i]))
for(let i=0;i<5;i++){
  events.length=0
  scene.change(i)
  game.frame(1/60);game.frame(1/60)
  const h=list.get_h_scroll_bar(),v=list.get_v_scroll_bar()
  const row=[dims(list),list.get_child_count(),dims(list.get_child(0)),list.scroll_horizontal,list.scroll_vertical,
    [h.page,h.value,h.max_value,h.visible],[v.page,v.value,v.max_value,v.visible],
    dims(choice),pick(choice),tab(pages),tab(strip),pages.get_current_tab_control().name,[...events]]
  for(const child of pages.get_children())if(child.visible)row.push(dims(child))
  if(i===1){
    const [opt,bar,group]=scene.copied()
    row.push([pick(opt),bar.current_tab,bar.get_tab_title(2),group.current_tab,group.get_tab_title(0)])
  }
  rows.push(row)
}
log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_tabs','ui_scroll','ui_option'} <= {f['id'] for f in ir['features']}
    modules=json.loads((work/'out/report/modules.json').read_text('utf8'))
    assert 'dist/ui-popup-list.js' in modules
    assert not {'dist/ui-popup-menu.js','dist/ui-menu.js','dist/ui-tree.js','dist/ui-tree-item.js'} & modules.keys()
    expected=oracle(project,NATIVE)
    actual=replay(module,JS)
    compare(actual,expected,tolerance=1e-5)
    for prop in (['popup/item_3/text','outside'],['popup/item_1/id',False],['popup/item_1/accelerator',42]):
        bad=deepcopy(raw)
        choice=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='Choice')
        choice['props'].append(prop)
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']=='UI_ITEMS',error.issue
        else:
            raise AssertionError('unsupported menu field accepted '+str(prop))
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        dest=work/'browser'
        dest.mkdir()
        build_payload(dest,'browser',ir,files,'webgl2')
        subprocess.run(['node',TESTS/'web-ui-menus-browser.cjs',dest],cwd=HOME,check=True,timeout=60)
    print('PASS native scroll geometry, tabs, option data, item mutations and signal order')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-menus-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
