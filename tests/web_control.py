"""Compare Control layout, navigation, inherited interaction masks and theme changes."""
import argparse
import subprocess
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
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
[sub_resource type="Theme" id="Colors"]
Label/colors/font_color = Color(0,1,0,1)
Label/font_sizes/font_size = 18
Label/constants/line_spacing = 2
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
theme = SubResource("Colors")
[node name="Holder" type="Control" parent="."]
offset_left = 10.0
offset_top = 20.0
offset_right = 330.0
offset_bottom = 180.0
[node name="Box" type="Control" parent="Holder"]
custom_minimum_size = Vector2(20,12)
layout_mode = 1
offset_left = 8.0
offset_top = 10.0
offset_right = 80.0
offset_bottom = 48.0
[node name="Grid" type="Control" parent="."]
offset_left = 10.0
offset_top = 10.0
offset_right = 230.0
offset_bottom = 160.0
""" + ''.join(f"""[node name="{name}" type="Button" parent="Grid"]
offset_left = {x}.0
offset_top = {y}.0
offset_right = {x+80}.0
offset_bottom = {y+48}.0
text = "{name}"
""" for name,x,y in [('A',0,0),('B',100,0),('C',0,72),('D',100,72)]) + """[node name="Caption" type="Label" parent="."]
offset_left = 12.0
offset_top = 173.0
offset_right = 390.0
offset_bottom = 226.0
theme_override_font_sizes/font_size = 20
theme_override_constants/line_spacing = 4
theme_override_colors/font_color = Color(1,0,0,1)
text = "Hello"
[node name="Limits" type="Control" parent="."]
offset_left = 280.0
offset_top = 160.0
offset_right = 320.0
offset_bottom = 180.0
"""
SCRIPT="""extends Control

var themes = 0
var resizes = 0
var mins = 0
var maxs = 0
var flags = 0

func on_theme():
    themes += 1

func on_resize():
    resizes += 1

func on_min():
    mins += 1

func on_max():
    maxs += 1

func on_flags():
    flags += 1

func _ready():
    var a: Button = $Grid/A
    var b: Button = $Grid/B
    var c: Button = $Grid/C
    var d: Button = $Grid/D
    a.pressed.connect(on_a)
    b.pressed.connect(on_b)
    c.pressed.connect(on_c)
    d.pressed.connect(on_d)

func on_a():
    print("A")

func on_b():
    print("B")

func on_c():
    print("C")

func on_d():
    print("D")
    var grid: Control = $Grid
    var a: Button = $Grid/A
    grid.mouse_behavior_recursive = Control.MOUSE_BEHAVIOR_DISABLED
    a.mouse_behavior_recursive = Control.MOUSE_BEHAVIOR_ENABLED

func preset(index: Control.LayoutPreset, mode: Control.LayoutPresetMode):
    var r: Control = $Holder/Box
    r.set_position(Vector2(15,11))
    r.set_size(Vector2(70,38))
    r.set_anchors_and_offsets_preset(index,mode,4)

func change(i: int):
    var r: Control = $Holder/Box
    var panel := r.get_parent_control()
    if i == 0:
        panel.set_size(Vector2(302,130))
        r.set_anchor_and_offset(SIDE_LEFT,0.75,11)
        r.set_anchor(SIDE_RIGHT,0.25,false,false)
    elif i == 1:
        r.set_anchor(SIDE_LEFT,0.8,false,true)
        r.set_anchor(SIDE_TOP,0.25,true)
    elif i == 2:
        r.set_anchors_preset(Control.PRESET_FULL_RECT)
        r.set_offsets_preset(Control.PRESET_CENTER,Control.PRESET_MODE_KEEP_HEIGHT)
        r.set_begin(Vector2(4,7))
        r.set_end(Vector2(-12,-22))
    elif i == 3:
        r.set_position(Vector2(30,20),true)
        r.set_size(Vector2(100,80),true)
    elif i == 4:
        r.set_custom_maximum_size(Vector2(55,32))
    elif i == 5:
        r.set_custom_minimum_size(Vector2(90,60))
    elif i == 6:
        r.set_h_grow_direction(Control.GROW_DIRECTION_BOTH)
        r.set_v_grow_direction(Control.GROW_DIRECTION_BEGIN)
        r.set_custom_maximum_size(Vector2(-3,-1))
        r.set_size(Vector2(135,69))
    elif i == 7:
        r.set_anchor_and_offset(SIDE_BOTTOM,0.75,-16,true)
        r.set_offset(SIDE_LEFT,4)
        r.set_h_size_flags(Control.SIZE_SHRINK_END)
        r.set_v_size_flags(Control.SIZE_EXPAND_FILL)
        r.set_stretch_ratio(1.5)
    elif i == 8:
        r.set_pivot_offset_ratio(Vector2(0.5,0.25))
        r.set_pivot_offset(Vector2(3,2))
        r.set_rotation_degrees(90)
        r.set_scale(Vector2(1.5,1))
    elif i == 9:
        r.set_global_position(Vector2(40,60),true)
    elif i == 10:
        r.set_rotation(0)
        r.set_global_position(Vector2(32,45))

func state():
    var r: Control = $Holder/Box
    var p := r.get_position()
    var s := r.get_size()
    var a := r.get_begin()
    var b := r.get_end()
    var q := r.get_global_position()
    var v := r.get_parent_area_size()
    var pivot := r.get_combined_pivot_offset()
    var lim := r.get_bound_minimum_size()
    return [p.x,p.y,s.x,s.y,a.x,a.y,b.x,b.y,q.x,q.y,r.get_anchor(SIDE_LEFT),r.get_anchor(SIDE_TOP),
        r.get_anchor(SIDE_RIGHT),r.get_anchor(SIDE_BOTTOM),r.get_offset(SIDE_BOTTOM),v.x,v.y,pivot.x,pivot.y,
        lim.x,lim.y,r.get_rotation_degrees(),r.get_h_grow_direction(),r.get_v_grow_direction(),
        r.get_h_size_flags(),r.get_v_size_flags(),r.get_stretch_ratio()]

func navigate(i: int):
    var grid: Control = $Grid
    var a: Button = $Grid/A
    var b: Button = $Grid/B
    var c: Button = $Grid/C
    var d: Button = $Grid/D
    if i == 0:
        a.grab_focus()
    elif i == 1:
        a.set_focus_neighbor(SIDE_RIGHT, ^"../D")
        a.set_focus_next(^"../C")
        a.set_focus_previous(^"../B")
    elif i == 2:
        d.hide()
        a.focus_neighbor_right = ^"../B"
    elif i == 3:
        grid.focus_behavior_recursive = Control.FOCUS_BEHAVIOR_DISABLED
        b.set_focus_behavior_recursive(Control.FOCUS_BEHAVIOR_ENABLED)
        grid.set_mouse_behavior_recursive(Control.MOUSE_BEHAVIOR_DISABLED)
        c.mouse_behavior_recursive = Control.MOUSE_BEHAVIOR_ENABLED
    elif i == 4:
        d.show()
        grid.focus_behavior_recursive = Control.FOCUS_BEHAVIOR_INHERITED
        a.set_focus_neighbor(SIDE_RIGHT, ^"")
        b.grab_focus()
    return [a.find_valid_focus_neighbor(SIDE_RIGHT) == b,a.find_valid_focus_neighbor(SIDE_BOTTOM) == c,
        a.find_next_valid_focus() == c,a.find_prev_valid_focus() == d,a.find_valid_focus_neighbor(SIDE_RIGHT) == d,
        a.get_focus_mode_with_override(),b.get_focus_mode_with_override(),a.has_focus(),b.has_focus(),
        a.get_mouse_filter_with_override(),c.get_mouse_filter_with_override()]

func style(i: int):
    var r: Label = $Caption
    var pending := -1
    if i == 0:
        r.theme_changed.connect(on_theme)
    elif i == 1:
        r.begin_bulk_theme_override()
        r.add_theme_color_override("font_color", Color(0,0,1))
        r.add_theme_font_size_override("font_size",24)
        r.add_theme_constant_override("line_spacing",7)
        pending = themes
        r.end_bulk_theme_override()
    elif i == 2:
        r.remove_theme_color_override("font_color")
        r.remove_theme_constant_override("line_spacing")
        r.remove_theme_font_size_override("font_size")
    elif i == 3:
        r.add_theme_constant_override("score",99)
    elif i == 4:
        r.remove_theme_constant_override("score")
    var c := r.get_theme_color("font_color")
    var other := r.get_theme_color("font_color","Button")
    return [c.r,c.g,c.b,other.r,r.get_theme_font_size("font_size"),r.get_theme_constant("line_spacing"),
        r.has_theme_color_override("font_color"),r.has_theme_font_size_override("font_size"),
        r.has_theme_constant_override("line_spacing"),r.has_theme_color("font_color"),
        r.has_theme_font_size("other_size"),r.has_theme_constant("score"),r.get_theme_constant("score"),
        r.get_theme_default_font_size(),r.get_theme_default_base_scale(),pending,themes]

func resize_control(i: int):
    var r: Control = $Limits
    if i == 0:
        r.resized.connect(on_resize)
        r.minimum_size_changed.connect(on_min)
        r.maximum_size_changed.connect(on_max)
        r.size_flags_changed.connect(on_flags)
    elif i == 1:
        r.size = Vector2(58,42)
    elif i == 2:
        r.custom_minimum_size = Vector2(60,64)
        r.custom_minimum_size = Vector2(70,72)
    elif i == 3:
        r.custom_maximum_size = Vector2(48,60)
    elif i == 4:
        r.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        r.size_flags_stretch_ratio = 2.0
        r.update_minimum_size()
        r.update_maximum_size()
    return [resizes,mins,maxs,flags]
"""
NATIVE="""extends SceneTree
func _initialize():
    go.call_deferred()

func go():
    var view=load("res://view.tscn").instantiate()
    root.add_child(view)
    await process_frame
    var rows=[]
    for mode in 4:
        for index in 16:
            view.preset(index,mode)
            rows.append(view.state())
    for i in 11:
        view.change(i)
        await process_frame
        rows.append(view.state())
    for i in 5:
        rows.append(view.navigate(i))
    for i in 5:
        rows.append(view.style(i))
    for i in 5:
        rows.append(view.resize_control(i))
        await process_frame
        await process_frame
        rows.append(view.resize_control(-1))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),page=pkg.entryNode(game.tree.root),rows=[]
game.frame(1/60)
for(let mode=0;mode<4;mode++)for(let index=0;index<16;index++){
  page.preset(index,mode)
  rows.push(page.state())
}
for(let i=0;i<11;i++){
  page.change(i)
  game.frame(1/60)
  rows.push(page.state())
}
for(let i=0;i<5;i++)rows.push(page.navigate(i))
for(let i=0;i<5;i++)rows.push(page.style(i))
for(let i=0;i<5;i++){
  rows.push(page.resize_control(i))
  game.frame(1/60)
  game.frame(1/60)
  rows.push(page.resize_control(-1))
}
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')

def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_control','gui_focus','gui_router','ui_colors'}<={f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE),tolerance=1e-4)
    for key,value in [('focus_behavior_recursive',3),('mouse_behavior_recursive',-1)]:
        bad=deepcopy(raw)
        grid=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='Grid')
        grid['props'].append([key,value])
        try:
            issues=link(project,bad,events)[2]
        except Unsupported as error:
            issues=[error.issue]
        assert any(issue['code']=='CANVAS_MODE' for issue in issues),(key,issues)
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-control-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native Control 64 preset combinations, size changes, pivot ratios, focus traversal and theme inheritance')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-control-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
