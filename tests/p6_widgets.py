"""Compare the same Range edits in Godot 4.8 and a linked module, including signal order."""
from copy import deepcopy
import json
from pathlib import Path
import tempfile

from make_texture import test_png
from p5_shared import TESTS, compare, compile_case, link, oracle, replay
from catalog import validate_node
from source import Unsupported


SCENE = """[gd_scene load_steps=3 format=3]

[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="Texture2D" path="res://sheet.png" id="2"]

[node name="View" type="Node"]
script = ExtResource("1")

[node name="Bar" type="TextureProgressBar" parent="."]
step = 5.0
value = 12.0
fill_mode = 4
texture_progress = ExtResource("2")

[node name="Patch" type="NinePatchRect" parent="."]
offset_right = 31.0
offset_bottom = 21.0
texture = ExtResource("2")
axis_stretch_horizontal = 1
axis_stretch_vertical = 2

[node name="Words" type="RichTextLabel" parent="."]
offset_right = 108.0
offset_bottom = 120.0
bbcode_enabled = true
text = "A [color=#ff0000]B[/color] C\\nAA AA AA AA AA"
horizontal_alignment = 3
"""

SCRIPT = """extends Node

func edit_ratio(r: float) -> float:
    var bar: TextureProgressBar = $Bar
    bar.ratio = r
    return bar.get_as_ratio()
"""

EDITS = [
    ['value', 12], ['value', 12.5], ['min_value', 1], ['allow_lesser', True],
    ['value', -1.5], ['value', -1.6], ['allow_lesser', False], ['value', -10],
    ['allow_greater', True], ['value', 106.8], ['ratio', 1.3], ['allow_greater', False],
    ['value', 106.8], ['step', 0], ['min_value', -2.4], ['max_value', 7.8],
    ['rounded', True], ['value', 7.8], ['value', -1.5], ['value', -2.7],
    ['max_value', -4], ['min_value', 10], ['max_value', 100], ['rounded', False],
    ['exp_edit', True], ['ratio', 0.5], ['min_value', 0], ['ratio', 0], ['ratio', 0.5],
    ['value', 0], ['min_value', -1], ['ratio', 0.5], ['exp_edit', False],
    ['min_value', 0], ['step', 0.1], ['value', 0.15], ['value', 0.35], ['value', 0.3],
    ['silent', 0.55], ['value', 0.6], ['step', -1], ['value', 0.625],
]

NATIVE = """extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    var bar = scene.get_node("Bar")
    var words = scene.get_node("Words")
    var events = []
    bar.value_changed.connect(func(v): events.append(v))
    var rows = [[bar.value, words.get_content_width(), words.get_line_count()]]
    for op in JSON.parse_string(OS.get_cmdline_user_args()[0]):
        events.clear()
        if op[0] == "ratio":
            scene.edit_ratio(op[1])
        elif op[0] == "silent":
            bar.set_value_no_signal(op[1])
        else:
            bar.set(op[0],op[1])
        rows.append([bar.min_value,bar.max_value,bar.value,bar.ratio,events.duplicate()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""

JS = """
const game=pkg.createGame(),scene=game.tree.current_scene
const [sector,left,right]=game.frame(0)
if(!sector.mesh?.texture || !sector.sampling || left.size.x!==16 || right.size.x!==15)
  throw Error('missing textured sector or partial tile in the exported frame')
const bar=scene.get_node('Bar'),words=scene.get_node('Words'),events=[]
bar.value_changed.connect(v=>events.push(v))
const rows=[[bar.value,words.get_content_width(),words.get_line_count()]]
for(const [key,v] of JSON.parse(process.argv[1])){
  events.length=0
  if(key==='ratio')scene.edit_ratio(v)
  else if(key==='silent')bar.set_value_no_signal(v)
  else bar[key]=v
  rows.push([bar.min_value,bar.max_value,bar.value,bar.ratio,[...events]])
}
console.log(JSON.stringify(rows))
"""


def run(work):
    project = work / 'src'
    project.mkdir()
    (project / 'project.godot').write_text('config_version=5\n[application]\nrun/main_scene="res://view.tscn"\n', 'utf8')
    (project / 'view.tscn').write_text(SCENE, 'utf8')
    (project / 'view.gd').write_text(SCRIPT, 'utf8')
    (project / 'sheet.png').write_bytes(test_png())
    module, ir, raw, records = compile_case(project, work / 'out')
    assert 'lines' in {f['id'] for f in ir['features']}, 'radial fills require the textured mesh renderer'
    args = [json.dumps(EDITS)]
    expected = oracle(project, NATIVE, args)
    assert expected[0] == [10, 108, 3], expected[0]
    compare(replay(module, JS, args), expected, tolerance=1e-10)
    for keys in [('fill_mode', 'axis_stretch_horizontal', 'horizontal_alignment'), ('axis_stretch_vertical',)]:
        bad = deepcopy(raw)
        for n in bad['scenes']['res://view.tscn']['nodes']:
            for prop in n['props']:
                if prop[0] in keys:
                    prop[1] = 9
        issues = link(project, bad, records)[2]
        assert {e['feature'] for e in issues if e['code'] == 'UI_MODE'} == set(keys), issues
    bar = deepcopy(next(n for n in ir['scene']['nodes'] if n['type'] == 'TextureProgressBar'))
    bar['props'].append(['material', {'k': 'ShaderMaterial'}])
    fill = next(prop for prop in bar['props'] if prop[0] == 'fill_mode')
    for mode in (4, 5, 8):
        fill[1] = mode
        try:
            validate_node(bar, ir)
        except Unsupported as exc:
            assert exc.issue['code'] == 'UI_MODE' and 'ShaderMaterial' in exc.issue['detail'], exc
        else:
            raise AssertionError(f'accepted a custom quad shader on radial mode {mode}')
    print(f'PASS Godot 4.8 vs exported module: {len(EDITS)} Range edits, rich text metrics, 7 mode diagnostics')


if __name__ == '__main__':
    root = TESTS.parent / '.work'
    root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='widgets-', dir=root) as folder:
        run(Path(folder))
