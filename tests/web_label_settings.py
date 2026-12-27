"""LabelSettings resources, FontFile masks, shared updates and stacked layers in native Godot and browsers."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported, STOCK, invoke

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=400
window/size/viewport_height=240
"""
SETTINGS="""[gd_resource type="LabelSettings" format=3]
[ext_resource type="FontFile" path="res://sample.ttf" id="1"]
[resource]
font = ExtResource("1")
font_size = 28
font_color = Color(1,0,0,1)
outline_size = 2
outline_color = Color(0,1,0,1)
shadow_color = Color(1,0,1,1)
shadow_offset = Vector2(15,7)
stacked_outline_count = 1
stacked_shadow_count = 1
stacked_outline_0/size = 3
stacked_outline_0/color = Color(0,0,1,1)
stacked_shadow_0/outline_size = 1
stacked_shadow_0/offset = Vector2(0,17)
stacked_shadow_0/color = Color(0,1,1,1)
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="LabelSettings" path="res://settings.tres" id="2"]
[sub_resource type="LabelSettings" id="small"]
font_size = 19
font_color = Color(0,1,0,1)
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="Caption" type="Label" parent="."]
offset_left = 16.0
offset_top = 10.0
offset_right = 176.0
offset_bottom = 120.0
text = "HI\\nHi"
label_settings = ExtResource("2")
theme_override_colors/font_color = Color(1,1,0,1)
[node name="Other" type="Label" parent="."]
offset_left = 216.0
offset_top = 10.0
offset_right = 380.0
offset_bottom = 100.0
text = "HI"
label_settings = ExtResource("2")
[node name="Small" type="Label" parent="."]
offset_left = 16.0
offset_top = 140.0
offset_right = 180.0
offset_bottom = 210.0
text = "HI"
label_settings = SubResource("small")
[node name="Next" type="Button" parent="."]
offset_left = 221.0
offset_top = 118.0
offset_right = 369.0
offset_bottom = 195.0
text = "Next"
"""
SCRIPT="""extends Control
var original: LabelSettings
var steps := 0
var updates := 0

func _ready():
    var caption: Label = $Caption
    original = caption.get_label_settings()
    original.changed.connect(changed)
    var button: Button = $Next
    button.pressed.connect(next)

func changed():
    updates += 1

func next():
    steps += 1
    exercise(steps)
    print("step ",steps)

func exercise(i: int):
    var caption: Label = $Caption
    var other: Label = $Other
    var small: Label = $Small
    if i == 1:
        original.font_color = Color(1,1,1)
        original.set_line_spacing(7.5)
        original.paragraph_spacing = 3
    if i == 2:
        caption.set_label_settings(null)
    if i == 3:
        original.set_stacked_outline_count(0)
        original.remove_stacked_shadow(0)
        original.set_outline_size(0)
        original.shadow_color = Color(0,0,0,0)
    if i == 4:
        caption.label_settings = small.label_settings
    if i == 5:
        var copy: LabelSettings = original.duplicate()
        copy.set_font_color(Color(1,0,1))
        caption.label_settings = copy
    if i == 6:
        var made := LabelSettings.new()
        made.font_color = Color(0,0,1)
        other.label_settings = made
        caption.label_settings = made
    if i == 7:
        caption.label_settings = original
        other.label_settings = original
        original.font = null

func state():
    var caption: Label = $Caption
    var other: Label = $Other
    var small: Label = $Small
    var size := caption.get_minimum_size()
    return [updates,caption.label_settings == other.label_settings,caption.label_settings == original,
        original.font == null,original.get_line_spacing(),original.get_paragraph_spacing(),
        original.stacked_outline_count,original.stacked_shadow_count,
        caption.get_rendered_font_size(),caption.get_line_height(),caption.get_line_count(),
        other.get_rendered_font_size(),small.get_rendered_font_size(),size.x,size.y]

func library():
    var s := LabelSettings.new()
    var f := s.font_color
    s.stacked_outline_count = 2
    s.set_stacked_outline_size(0,2)
    s.add_stacked_outline(0)
    s.move_stacked_outline(1,3)
    s.add_stacked_shadow()
    s.set_stacked_shadow_outline_size(0,5)
    s.set_stacked_shadow_color(0,Color(0,1,0))
    s.set_stacked_shadow_offset(0,Vector2(4,5))
    var copy: LabelSettings = s.duplicate()
    copy.set_stacked_outline_size(2,7)
    copy.remove_stacked_shadow(0)
    return [s.font == null,s.get_font_size(),s.outline_size,s.shadow_size,s.shadow_offset.y,f.r,f.a,
        s.stacked_outline_count,s.get_stacked_outline_size(2),copy.get_stacked_outline_size(2),
        s.get_stacked_shadow_outline_size(0),s.get_stacked_shadow_offset(0).x,
        s.get_stacked_shadow_color(0).g,copy.stacked_shadow_count,original.font != null,
        original.get_stacked_outline_color(0).b,original.get_stacked_shadow_offset(0).y]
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
    for i in range(8):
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
for(let i=0;i<8;i++){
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
    for name,body in [('project.godot',PROJECT),('settings.tres',SETTINGS),('view.gd',SCRIPT),('view.tscn',SCENE)]:
        (project/name).write_text(body,'utf8')
    if not (project/'sample.ttf').exists():
        with TemporaryDirectory(dir=project.parent) as tmp:
            seed=Path(tmp)/'seed'
            seed.mkdir()
            (seed/'project.godot').write_text("config_version=5\n",'utf8')
            (seed/'seed.gd').write_bytes((TESTS/'p6_ui/seed.gd').read_bytes())
            invoke(STOCK,seed,Path(tmp)/'profile',['--script','res://seed.gd','--quit-after','6'])
            (project/'sample.ttf').write_bytes((seed/'sample.ttf').read_bytes())


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_label_layout','ui_label_settings','resource_changed'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE))
    assert {19,28} <= {f['size'] for f in ir['ui']['fonts']}
    bad=deepcopy(raw)
    bad['catalog']['res://settings.tres']['settings']['outlines'][0]['size']=33
    try:
        issues=link(project,bad,events)[2]
    except Unsupported as error:
        issues=[error.issue]
    assert any(item['code']=='LABEL_SETTINGS' for item in issues),issues
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-label-settings-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS LabelSettings, shared updates, cloning, stacked layers and optional project FontFile')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-label-settings-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
