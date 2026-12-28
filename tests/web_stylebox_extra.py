"""4.8 line and texture styles through the scene, Theme and draw_style_box paths."""
import argparse
from copy import deepcopy
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from make_texture import test_png
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=160
window/size/viewport_height=112
[rendering]
renderer/rendering_method="gl_compatibility"
textures/canvas_textures/default_texture_filter=0
environment/defaults/default_clear_color=Color(0,0,0,1)
"""
FRAME = """[gd_resource type="StyleBoxTexture" format=3]
[ext_resource type="Texture2D" path="res://sheet.png" id="1"]
[sub_resource type="AtlasTexture" id="Atlas"]
atlas=ExtResource("1")
region=Rect2(2,3,12,10)
filter_clip=true
[resource]
texture=SubResource("Atlas")
texture_margin_left=2.0
texture_margin_right=2.0
texture_margin_top=1.0
texture_margin_bottom=1.0
expand_margin_left=1.0
expand_margin_top=2.0
expand_margin_right=3.0
expand_margin_bottom=4.0
axis_stretch_horizontal=1
axis_stretch_vertical=2
region_rect=Rect2(1,1,10,8)
draw_center=false
"""
LINE = """[gd_resource type="StyleBoxLine" format=3]
[resource]
color=Color(1,0,0,1)
grow_begin=2.0
grow_end=3.0
thickness=3
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="StyleBoxTexture" path="res://frame.tres" id="2"]
[ext_resource type="StyleBoxLine" path="res://line.tres" id="3"]
[sub_resource type="Theme" id="Theme"]
PanelContainer/styles/panel=ExtResource("2")
[node name="View" type="Control"]
offset_right=160.0
offset_bottom=112.0
script=ExtResource("1")
theme=SubResource("Theme")
[node name="Frame" type="PanelContainer" parent="."]
offset_left=12.0
offset_top=52.0
offset_right=46.0
offset_bottom=78.0
[node name="Content" type="Control" parent="Frame"]
custom_minimum_size=Vector2(8,5)
[node name="Line" type="HSeparator" parent="."]
offset_left=70.0
offset_top=10.0
offset_right=110.0
offset_bottom=21.0
theme_override_styles/separator=ExtResource("3")
[node name="Clipped" type="Control" parent="."]
offset_left=72.0
offset_top=48.0
offset_right=96.0
offset_bottom=70.0
clip_contents=true
[node name="Panel" type="Panel" parent="Clipped"]
offset_right=34.0
offset_bottom=26.0
theme_override_styles/panel=ExtResource("2")
"""
SCRIPT = """extends Control
var frame: StyleBoxTexture = preload("res://frame.tres")
var rule: StyleBoxLine = preload("res://line.tres")
var changes = 0

func _ready():
    frame.changed.connect(style_changed)
    rule.changed.connect(style_changed)

func style_changed():
    changes += 1
    queue_redraw()

func _draw():
    draw_style_box(frame, Rect2(8, 8, 32, 24))
    draw_style_box(rule, Rect2(78.5, 26.5, 27.5, 12))

func shape(box: StyleBox) -> Array:
    var m := box.get_minimum_size()
    var pos := box.get_offset()
    return [m.x, m.y, pos.x, pos.y, box.get_margin(SIDE_RIGHT), box.get_margin(SIDE_BOTTOM)]

func status() -> Array:
    var a: PanelContainer = $Frame
    var b: Panel = $Clipped/Panel
    var c: Control = $Frame/Content
    var sep: HSeparator = $Line
    var region := frame.get_region_rect()
    return [changes, a.get_theme_stylebox("panel") == frame, b.get_theme_stylebox("panel") == frame,
        theme.get_stylebox("panel", "PanelContainer") == frame, sep.get_theme_stylebox("separator") == rule,
        shape(frame), frame.get_h_axis_stretch_mode(), frame.get_v_axis_stretch_mode(),
        frame.get_texture_margin(SIDE_LEFT), frame.get_expand_margin(SIDE_BOTTOM),
        frame.is_draw_center_enabled(), frame.get_modulate().g, frame.get_texture() != null,
        region.position.x, region.position.y, region.size.x, region.size.y,
        rule.get_grow_begin(), rule.get_grow_end(), rule.is_vertical(), rule.get_thickness(), rule.get_color().r,
        shape(rule), a.get_minimum_size().x, a.get_minimum_size().y,
        c.position.x, c.position.y, c.size.x, c.size.y]

func defaults() -> Array:
    var t := StyleBoxTexture.new()
    var line := StyleBoxLine.new()
    var values := [t.get_texture() == null, t.draw_center, t.get_texture_margin(SIDE_BOTTOM),
        t.get_expand_margin(SIDE_TOP), t.modulate_color.b, shape(t), line.thickness,
        line.vertical, line.grow_begin, line.grow_end, line.color.a, shape(line)]
    line.thickness = -3
    line.vertical = true
    values.append(shape(line))
    var cloned := frame.duplicate() as StyleBoxTexture
    cloned.set_texture_margin_all(4)
    var copy := rule.duplicate() as StyleBoxLine
    copy.vertical = true
    values.append([cloned.texture == frame.texture, cloned.texture_margin_left, frame.texture_margin_left,
        cloned.region_rect.size.y, shape(copy), rule.vertical])
    return values

func change(stage: int):
    var a: PanelContainer = $Frame
    if stage == 0:
        frame.set_region_rect(frame.region_rect)
        frame.set_texture(frame.texture)
        frame.set_modulate(frame.modulate_color)
        frame.set_draw_center(false)
        frame.set_texture_margin(SIDE_LEFT, 2)
        rule.color = rule.color
    elif stage == 1:
        frame.set_draw_center(true)
        frame.set_texture_margin_all(2.0)
        frame.set_expand_margin_all(3.0)
        frame.set_content_margin(SIDE_LEFT, 7)
        frame.set_modulate(Color(1, 0.5, 1, 1))
        frame.set_h_axis_stretch_mode(StyleBoxTexture.AXIS_STRETCH_MODE_TILE_FIT)
        frame.set_v_axis_stretch_mode(StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH)
        rule.set_grow_begin(-1.5)
        rule.set_grow_end(4.0)
        rule.set_thickness(5)
        rule.set_color(Color(0, 1, 0, 1))
    elif stage == 2:
        rule.set_vertical(true)
        rule.content_margin_top = 9
        frame.set_region_rect(Rect2(0, 0, 0, 0))
        frame.expand_margin_left = 0.0
        frame.texture_margin_bottom = 4
        a.add_theme_stylebox_override("panel", rule)
    elif stage == 3:
        a.remove_theme_stylebox_override("panel")
        frame.texture = null
"""
PROBE = """extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    await process_frame
    var rows = [scene.defaults(), scene.status()]
    for i in range(4):
        scene.change(i)
        await process_frame
        await process_frame
        rows.append(scene.status())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
"""
REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const frame=()=>game.frame(1/60)
frame()
const initial=frame()
const pictures=initial.filter(c=>c.kind==='image')
assert.ok(pictures.length>12)
assert.ok(pictures.some(c=>c.clip))
assert.ok(pictures.every(c=>{
  const [x,y,w,h]=c.texture.source
  return x>=3&&y>=4&&x+w<=13&&y+h<=12
}))
assert.ok(initial.some(c=>c.kind==='rect'&&c.color.r===1&&c.transform[4]===76&&c.transform[5]===26&&c.size.x===32))
const rows=[scene.defaults(),scene.status()]
for(let i=0;i<4;i++){
  scene.change(i)
  frame()
  const list=frame()
  if(i===1)assert.ok(list.some(c=>c.kind==='image'&&c.tint?.g===.5))
  if(i===3)assert.equal(list.filter(c=>c.kind==='image').length,0)
  rows.push(scene.status())
}
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir()
    for name, source in [('project.godot', PROJECT), ('view.tscn', SCENE), ('view.gd', SCRIPT),
                         ('frame.tres', FRAME), ('line.tres', LINE)]:
        (project / name).write_text(source, 'utf8')
    (project / 'sheet.png').write_bytes(test_png())


def run(work, chrome=False):
    project = work / 'project'
    write(project)
    module, ir, raw, events = compile_case(project, work / 'out')
    assert {'ui_stylebox_texture', 'ui_stylebox_line', 'custom_stylebox', 'ui_theme'} <= {f['id'] for f in ir['features']}
    compare(replay(module, REPLAY), oracle(project, PROBE), tolerance=1e-5)
    bad = deepcopy(raw)

    def corrupt_axis(data):
        # Keep the preload, inherited Theme and local override consistent
        # so the axis check is reached after identity validation.
        if isinstance(data, dict):
            if data.get('kind') == 'StyleBoxTexture':
                data['style']['horizontal'] = 42
            for item in data.values():
                corrupt_axis(item)
        elif isinstance(data, list):
            for item in data:
                corrupt_axis(item)

    corrupt_axis(bad)
    try:
        link(project, bad, events)
    except Unsupported as error:
        assert error.issue['code'] == 'STYLEBOX_DATA', error.issue
    else:
        raise AssertionError('invalid texture axis accepted')
    static = work / 'static'
    static.mkdir()
    (static / 'project.godot').write_text(PROJECT, 'utf8')
    (static / 'sheet.png').write_bytes(test_png())
    (static / 'line.tres').write_text(LINE, 'utf8')
    (static / 'frame.tres').write_text('\n'.join(line for line in FRAME.splitlines()
                                                  if not line.startswith('expand_margin_')), 'utf8')
    (static / 'view.tscn').write_text('\n'.join(line for line in SCENE.splitlines()
                                               if 'type="Script"' not in line and not line.startswith('script=')), 'utf8')
    baked, flat, _, _ = compile_case(static, work / 'baked')
    features = {f['id'] for f in flat['features']}
    assert 'ui_line_paint' in features and 'ui_stylebox' not in features, features
    assert replay(baked, """
const game=pkg.createGame()
game.frame(1/60)
const list=game.frame(1/60)
console.log(JSON.stringify([list.filter(c=>c.kind==='image').length>12,
    list.some(c=>c.kind==='rect'&&c.size.x===45&&c.size.y===3)]))
""") == [True, True]
    if chrome:
        ir, files, issues = link(project, deepcopy(raw), events)
        assert not issues, issues
        for renderer in ('canvas2d', 'webgl2'):
            dest = work / renderer
            dest.mkdir()
            build_payload(dest, 'browser', ir, files, renderer)
        subprocess.run(['node', TESTS / 'web-stylebox-extra-browser.cjs', work], cwd=HOME, check=True, timeout=80)
    print('PASS StyleBoxTexture and StyleBoxLine geometry, theme propagation, duplicate, clipping and draw_style_box')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='style-extra-', dir=HOME / '.work') as tmp:
        run(Path(tmp), parser.parse_args().chrome)
