"""Wrapped and progressively revealed text, line metrics, clipping and style-box insets."""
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
[sub_resource type="StyleBoxFlat" id="Panel"]
bg_color = Color(0,0,0.5,1)
content_margin_left = 10.0
content_margin_right = 14.0
content_margin_top = 6.0
content_margin_bottom = 8.0
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="Body" type="Label" parent="."]
offset_left = 20.0
offset_top = 12.0
offset_right = 132.0
offset_bottom = 102.0
theme_override_styles/normal = SubResource("Panel")
text = "One two three four\\nWait second line"
autowrap_mode = 3
clip_text = true
[node name="Demo" type="Label" parent="."]
offset_left = 168.0
offset_top = 12.0
offset_right = 306.0
offset_bottom = 62.0
theme_override_styles/normal = SubResource("Panel")
text = "progress"
clip_text = true
visible_characters = 0
[node name="Rich" type="RichTextLabel" parent="."]
offset_left = 20.0
offset_top = 140.0
offset_right = 170.0
offset_bottom = 210.0
theme_override_styles/normal = SubResource("Panel")
bbcode_enabled = true
text = "[color=yellow]Ready[/color]"
fit_content = true
autowrap_mode = 0
[node name="Advance" type="Button" parent="."]
offset_left = 224.0
offset_top = 140.0
offset_right = 364.0
offset_bottom = 210.0
text = "Next"
"""
SCRIPT="""extends Control
var count := 0
func _ready():
    var button: Button = $Advance
    button.pressed.connect(next)

func next():
    count += 1
    exercise(count)
    print("step ",count)

func exercise(i: int):
    var a: Label = $Body
    var b: Label = $Demo
    if i == 1:
        a.set_lines_skipped(1)
        a.max_lines_visible = 2
        b.set_visible_characters(3)
    elif i == 2:
        a.set_max_lines_visible(1)
        a.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
        b.visible_characters_behavior = TextServer.VC_CHARS_AFTER_SHAPING
        b.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
    elif i == 3:
        a.lines_skipped = 0
        a.max_lines_visible = -1
        a.set_text_overrun_behavior(TextServer.OVERRUN_NO_TRIMMING)
        b.visible_ratio = 1
        b.set_uppercase(true)
    elif i == 4:
        a.set_visible_ratio(0.75)
        b.set_visible_ratio(0)
    elif i == 5:
        a.visible_characters = 5
        b.visible_characters = -1
        b.text = "abcdefghijklmno"
        b.text_overrun_behavior = TextServer.OVERRUN_TRIM_WORD_ELLIPSIS
        b.ellipsis_char = "!"
    elif i == 6:
        a.visible_characters_behavior = TextServer.VC_CHARS_AFTER_SHAPING
        b.text_overrun_behavior = TextServer.OVERRUN_TRIM_CHAR
    elif i == 7:
        a.visible_characters = -1
        a.set_clip_text(false)
    elif i == 8:
        a.set_autowrap_mode(TextServer.AUTOWRAP_ARBITRARY)
    elif i == 9:
        a.autowrap_mode = TextServer.AUTOWRAP_WORD
        a.text = "LongUnbrokenWord tiny"
    elif i == 10:
        a.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    elif i == 11:
        a.autowrap_mode = TextServer.AUTOWRAP_OFF
        a.text = "Hello\\\\nWorld".replace("\\\\n","\\n")
    elif i == 12:
        a.lines_skipped = 1
        a.set_max_lines_visible(1)
    elif i == 13:
        a.lines_skipped = 0
        a.max_lines_visible = -1
        a.visible_characters_behavior = TextServer.VC_CHARS_BEFORE_SHAPING
        a.visible_characters = 2
    elif i == 14:
        a.visible_ratio = 1.0
        a.uppercase = true
    elif i == 15:
        a.set_autowrap_mode(TextServer.AUTOWRAP_WORD_SMART)
        a.autowrap_trim_flags = 0
        a.set_clip_text(true)
        a.size = Vector2(78,80)
    elif i == 16:
        var box: StyleBox = a.get_theme_stylebox("normal")
        box.set_content_margin_all(3)

func data(a: Label):
    var m = a.get_minimum_size()
    return [m.x,m.y,a.get_total_character_count(),a.get_line_count(),a.get_visible_line_count(),a.get_line_height(),
        a.get_visible_characters(),a.get_visible_ratio(),a.get_visible_characters_behavior(),a.get_autowrap_mode(),
        a.get_autowrap_trim_flags(),a.is_clipping_text(),a.is_uppercase(),a.get_text_overrun_behavior(),
        a.get_lines_skipped(),a.get_max_lines_visible(),a.get_ellipsis_char()]

func state():
    var a: Label = $Body
    var b: Label = $Demo
    var c: RichTextLabel = $Rich
    var m = c.get_minimum_size()
    return [data(a),data(b),[m.x,m.y,c.get_content_width(),c.get_content_height()]]
"""
NATIVE="""extends SceneTree
func _initialize(): run.call_deferred()
func run():
    root.size=Vector2i(400,240)
    var scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    var rows=[]
    for i in range(17):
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
const rows=[]
for(let i=0;i<17;i++){
  scene.exercise(i)
  game.frame(1/60)
  game.frame(1/60)
  rows.push(scene.state())
}
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.gd',SCRIPT),('view.tscn',SCENE)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_label_layout','ui_stylebox'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE),tolerance=0.0001)
    for name,value in [('autowrap_mode',4),('text_overrun_behavior',7),('visible_characters_behavior',5)]:
        bad=deepcopy(raw)
        target=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['path'].endswith('/Body'))
        target['props'].append([name,value])
        try:
            issues=link(project,bad,events)[2]
        except Unsupported as error:
            issues=[error.issue]
        assert any(item['code']=='UI_MODE' for item in issues),issues
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-label-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native Label line counts, reveal, wrapping, size, overrun settings and shared RichTextLabel margins')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-label-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
