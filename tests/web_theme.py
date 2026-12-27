"""Shared live Theme resources and nested control inheritance in native Godot and browsers."""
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
THEME="""[gd_resource type="Theme" format=3]
[sub_resource type="StyleBoxFlat" id="Frame"]
bg_color = Color(1,0,0,1)
content_margin_left = 4.0
[resource]
Label/colors/font_color = Color(1,0,0,1)
Label/constants/line_spacing = 6
MarginContainer/constants/margin_left = 12
PanelContainer/styles/panel = SubResource("Frame")
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="Theme" path="res://skin.tres" id="2"]
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
theme = ExtResource("2")
[node name="Group" type="Control" parent="."]
offset_right = 400.0
offset_bottom = 240.0
[node name="Margin" type="MarginContainer" parent="Group"]
offset_left = 8.0
offset_top = 15.0
offset_right = 182.0
offset_bottom = 64.0
[node name="Caption" type="Label" parent="Group/Margin"]
text = "Theme"
[node name="Fixed" type="Label" parent="Group"]
offset_left = 230.0
offset_top = 18.0
offset_right = 364.0
offset_bottom = 65.0
theme_override_colors/font_color = Color(1,1,0,1)
text = "Fixed"
[node name="Panel" type="PanelContainer" parent="Group"]
offset_left = 10.0
offset_top = 93.0
offset_right = 182.0
offset_bottom = 214.0
[node name="Next" type="Button" parent="."]
offset_left = 221.0
offset_top = 118.0
offset_right = 369.0
offset_bottom = 195.0
text = "Next"
"""
SCRIPT="""extends Control
var original: Theme
var other: Theme
var steps := 0
var updates := 0
var resources := 0
func _ready():
    original = get_theme()
    original.changed.connect(changed)
    var label: Label = $Group/Margin/Caption
    label.theme_changed.connect(refresh)
    var button: Button = $Next
    button.pressed.connect(next)

func changed():
    resources += 1

func refresh():
    updates += 1

func next():
    steps += 1
    exercise(steps)
    print("step ",steps)

func exercise(i: int):
    var group: Control = $Group
    var label: Label = $Group/Margin/Caption
    var fixed: Label = $Group/Fixed
    if i == 1:
        original.set_color("font_color","Label",Color(0,1,0))
        original.set_constant("margin_left","MarginContainer",30)
    elif i == 2:
        var box: StyleBoxFlat = original.get_stylebox("panel","PanelContainer") as StyleBoxFlat
        box.bg_color=Color(0,1,0)
        box.content_margin_left=8
    elif i == 3:
        other = Theme.new()
        other.set_color("font_color","Control",Color(0,0,1))
        other.set_constant("margin_left","MarginContainer",20)
        other.set_type_variation("Heading","Label")
        other.set_color("font_color","Heading",Color(1,0,1))
        var panel := StyleBoxFlat.new()
        panel.bg_color = Color(0,0,1)
        other.set_stylebox("panel","PanelContainer",panel)
        group.theme=other
    elif i == 4:
        label.theme_type_variation = "Heading"
    elif i == 5:
        label.add_theme_color_override("font_color",Color(1,1,1))
        fixed.remove_theme_color_override("font_color")
    elif i == 6:
        label.remove_theme_color_override("font_color")
        other.clear_stylebox("panel","PanelContainer")
    elif i == 7:
        other.clear_color("font_color","Heading")
        other.set_default_base_scale(1.5)
        other.default_font_size=19
    elif i == 8:
        label.set_theme_type_variation("")
        other.set_font_size("font_size","Label",21)
        other.rename_constant("margin_left","margin_right","MarginContainer")
    elif i == 9:
        group.set_theme(null)
    elif i == 10:
        set_theme(null)
    elif i == 11:
        set_theme(original)

func state():
    var label: Label = $Group/Margin/Caption
    var fixed: Label = $Group/Fixed
    var panel: PanelContainer = $Group/Panel
    var c = label.get_theme_color("font_color")
    var d = fixed.get_theme_color("font_color")
    var b: StyleBox = panel.get_theme_stylebox("panel")
    return [updates,resources,theme==original,label.position.x,label.get_theme_type_variation(),
        c.r,c.g,c.b,d.r,d.g,d.b,label.has_theme_color_override("font_color"),
        label.get_theme_default_font_size(),label.get_theme_font_size("font_size"),
        label.get_theme_default_base_scale(),label.get_theme_constant("line_spacing"),b.get_margin(SIDE_LEFT),
        b==original.get_stylebox("panel","PanelContainer")]

func library():
    var t := Theme.new()
    t.add_type("Extras")
    t.set_color("a","Label",Color(1,0,0))
    t.rename_color("a","b","Label")
    t.set_type_variation("Caption","Label")
    t.set_type_variation("Tiny","Caption")
    t.set_theme_item(Theme.DATA_TYPE_CONSTANT,"gap","Extras",5)
    t.set_font_size("caption","Extras",18)
    var copy: Theme = t.duplicate() as Theme
    copy.clear_color("b","Label")
    var merged := Theme.new()
    merged.merge_with(t)
    return [t.get_type_list().size(),t.get_color_list("Label").size(),t.get_color("b","Label").r,t.has_color("a","Label"),
        t.get_font_size("caption","Extras"),t.has_constant("gap","Extras"),t.get_type_variation_base("Tiny"),
        t.get_type_variation_list("Label").size(),t.is_type_variation("Tiny","Caption"),
        copy.has_color("b","Label"),merged.has_color("b","Label"),merged.get_constant("gap","Extras")]
"""
NATIVE="""extends SceneTree
func _initialize(): run.call_deferred()
func run():
    root.size=Vector2i(400,240)
    var scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    await process_frame
    var rows=[scene.library()]
    for i in range(12):
        scene.exercise(i)
        var before=scene.state()
        await process_frame
        await process_frame
        rows.append([before,scene.state()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
game.frame(1/60)
game.frame(1/60)
const rows=[scene.library()]
for(let i=0;i<12;i++){
  scene.exercise(i)
  const before=scene.state()
  game.frame(1/60)
  game.frame(1/60)
  rows.push([before,scene.state()])
}
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('skin.tres',THEME),('view.gd',SCRIPT),('view.tscn',SCENE)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_theme','ui_stylebox','resource_changed'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE))
    bad=deepcopy(raw)
    bad['scenes']['res://view.tscn']['nodes'][0]['themeSource']['spec']['entries'][0][0]=99
    try:
        issues=link(project,bad,events)[2]
    except Unsupported as error:
        issues=[error.issue]
    assert any(item['code']=='UI_THEME' for item in issues),issues
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-theme-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native Theme edits, type variations, resource changes, inheritance and override removal')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-theme-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
