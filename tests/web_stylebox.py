"""StyleBox identity, theme inheritance and mutable margins from Godot through browser rendering."""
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
SKIN="""[gd_resource type="StyleBoxFlat" format=3]
[resource]
bg_color = Color(1,0,0,1)
border_color = Color(1,1,0,1)
border_width_left = 3
border_width_top = 2
border_width_right = 4
border_width_bottom = 6
corner_radius_top_left = 12
corner_radius_top_right = 3
corner_radius_bottom_right = 2
anti_aliasing = false
"""
LOCAL="""[gd_scene format=3]
[sub_resource type="StyleBoxEmpty" id="Local"]
resource_local_to_scene = true
content_margin_left = 4.0
[node name="UI" type="Control"]
visible = false
[node name="Left" type="PanelContainer" parent="."]
theme_override_styles/panel = SubResource("Local")
[node name="Right" type="PanelContainer" parent="."]
theme_override_styles/panel = SubResource("Local")
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="StyleBoxFlat" path="res://skin.tres" id="2"]
[ext_resource type="PackedScene" path="res://local.tscn" id="3"]
[sub_resource type="StyleBoxFlat" id="Base"]
bg_color = Color(0,0,1,1)
content_margin_left = 8.0
content_margin_top = 9.0
content_margin_bottom = 5.0
content_margin_right = 7.0
[sub_resource type="Theme" id="Theme"]
PanelContainer/styles/panel = SubResource("Base")
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
theme = SubResource("Theme")
[node name="A" type="PanelContainer" parent="."]
offset_left = 20.0
offset_top = 20.0
offset_right = 150.0
offset_bottom = 100.0
theme_override_styles/panel = ExtResource("2")
[node name="Badge" type="ColorRect" parent="A"]
custom_minimum_size = Vector2(16,12)
size_flags_horizontal = 0
size_flags_vertical = 0
color = Color(0,1,1,1)
[node name="B" type="PanelContainer" parent="."]
offset_left = 185.0
offset_top = 20.0
offset_right = 315.0
offset_bottom = 100.0
theme_override_styles/panel = ExtResource("2")
[node name="C" type="PanelContainer" parent="."]
offset_left = 20.0
offset_top = 130.0
offset_right = 150.0
offset_bottom = 210.0
[node name="Toggle" type="Button" parent="."]
offset_left = 185.0
offset_top = 130.0
offset_right = 315.0
offset_bottom = 210.0
text = "Style"
[node name="First" parent="." instance=ExtResource("3")]
[node name="Second" parent="." instance=ExtResource("3")]
"""
SCRIPT="""extends Control
var skin: StyleBoxFlat = preload("res://skin.tres")
var changes = 0
var clicks = 0
func _ready():
    var button: Button = $Toggle
    button.pressed.connect(advance)
    skin.changed.connect(changed_style)

func changed_style():
    changes += 1

func advance():
    clicks += 1
    exercise(clicks)
    print("step ",clicks)

func exercise(i: int):
    var a: PanelContainer = $A
    var b: PanelContainer = $B
    if i == 1:
        skin.bg_color = Color(0,1,0)
        skin.set_content_margin(SIDE_LEFT,13)
        skin.border_width_left = 6
        skin.set_corner_radius(CORNER_TOP_LEFT,18)
        skin.expand_margin_right = 5
    elif i == 2:
        a.remove_theme_stylebox_override("panel")
    elif i == 3:
        var blank := StyleBoxEmpty.new()
        blank.set_content_margin_all(5)
        b.add_theme_stylebox_override("panel",blank)
    elif i == 4:
        var clone: StyleBoxFlat = skin.duplicate() as StyleBoxFlat
        clone.set_bg_color(Color(1,0,1))
        clone.set_border_width_all(2)
        clone.set_corner_radius_all(8)
        clone.set_expand_margin_all(3)
        clone.set_border_color(Color(1,1,1))
        b.add_theme_stylebox_override("panel",clone)
    elif i == 5:
        var copy: StyleBoxFlat = b.get_theme_stylebox("panel") as StyleBoxFlat
        copy.set_draw_center(false)
        copy.set_anti_aliased(false)
        copy.corner_detail = 6
    elif i == 6:
        b.remove_theme_stylebox_override("panel")
        var inherited: StyleBoxFlat = a.get_theme_stylebox("panel") as StyleBoxFlat
        inherited.content_margin_top = 17
        inherited.bg_color = Color(0,1,1)
    elif i == 7:
        a.add_theme_stylebox_override("panel",skin)
        b.add_theme_stylebox_override("panel",skin)
        skin.set_content_margin_all(-1)
        skin.set_border_width(SIDE_TOP,10)

func read_style(c: PanelContainer):
    var box: StyleBox = c.get_theme_stylebox("panel")
    var pos = box.get_offset()
    var minimum = box.get_minimum_size()
    var total = c.get_combined_minimum_size()
    return [box == skin,c.has_theme_stylebox("panel"),c.has_theme_stylebox_override("panel"),
        box.get_content_margin(SIDE_LEFT),pos.x,pos.y,minimum.x,minimum.y,total.x,total.y]

func defaults():
    var b: Button = $Toggle
    var p: StyleBox = b.get_theme_stylebox("normal")
    var f: StyleBoxFlat = b.get_theme_stylebox("focus") as StyleBoxFlat
    return [b.has_theme_stylebox("normal"),b.has_theme_stylebox("text"),b.has_theme_stylebox_override("normal"),
        p.get_margin(SIDE_BOTTOM),f.get_border_width_min(),f.corner_detail,f.is_draw_center_enabled(),
        f.get_expand_margin(SIDE_TOP),f.get_corner_radius(CORNER_TOP_RIGHT)]

func instances():
    var left: PanelContainer = $First/Left
    var right: PanelContainer = $First/Right
    var second: PanelContainer = $Second/Left
    var local := left.get_theme_stylebox("panel")
    var duplicate: PanelContainer = left.duplicate() as PanelContainer
    var same = duplicate.get_theme_stylebox("panel") == local
    duplicate.free()
    local.set_content_margin_all(16)
    return [same,local==right.get_theme_stylebox("panel"),local!=second.get_theme_stylebox("panel"),
        right.get_theme_stylebox("panel").content_margin_left,second.get_theme_stylebox("panel").content_margin_left]

func state():
    var a: PanelContainer = $A
    var b: PanelContainer = $B
    var c: PanelContainer = $C
    var child: Control = $A/Badge
    return [changes,read_style(a),read_style(b),read_style(c),child.position.x,child.position.y,
        a.get_theme_stylebox("panel")==c.get_theme_stylebox("panel"),
        a.get_theme_stylebox("panel")==b.get_theme_stylebox("panel"),
        skin.get_border_width_min(),skin.get_border_width(SIDE_LEFT),skin.get_corner_radius(CORNER_TOP_LEFT)]
"""
NATIVE="""extends SceneTree
func _initialize(): run.call_deferred()
func run():
    root.size=Vector2i(400,240)
    var scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    var rows=[scene.defaults(),scene.instances()]
    for i in range(8):
        scene.exercise(i)
        await process_frame
        await process_frame
        rows.append(scene.state())
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
game.frame(1/60)
const rows=[scene.defaults(),scene.instances()]
for(let i=0;i<8;i++){
  scene.exercise(i)
  game.frame(1/60)
  game.frame(1/60)
  rows.push(scene.state())
}
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('skin.tres',SKIN),('view.gd',SCRIPT),('view.tscn',SCENE),('local.tscn',LOCAL)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_stylebox','ui_asymmetric','resource_changed'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE))
    bad=deepcopy(raw)
    bad['catalog']['res://skin.tres']['style']['corners']=[-1,1,2,3]
    try:
        link(project,bad,events)
    except Unsupported as error:
        assert error.issue['code']=='STYLEBOX_DATA',error.issue
    else:
        raise AssertionError('invalid style box accepted')
    # A theme with no style queries needs the drawing code only.
    static=work/'static'
    static.mkdir()
    for name,body in [('project.godot',PROJECT),('skin.tres',SKIN),('local.tscn',LOCAL),
                      ('view.tscn','\n'.join(s for s in SCENE.splitlines() if 'type="Script"' not in s and not s.startswith('script =')))]:
        (static/name).write_text(body,'utf8')
    _,flat,_,_=compile_case(static,work/'flat')
    features={f['id'] for f in flat['features']}
    assert 'ui_asymmetric' in features and 'ui_stylebox' not in features,features
    assert 'res://skin.tres' not in flat.get('catalog',{})
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-stylebox-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native StyleBoxFlat/Empty identity, fallback, shape updates and container relayout')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-stylebox-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
