"""Replay one unmodified TouchScreenButton scene in Godot, JS and Chromium."""
import argparse
import copy
import json
import os
import struct
import subprocess
import tempfile
import zlib

from p5_shared import HOME, TESTS, Path, compile_case, compare, link, oracle, replay
from cli import project_build
from source import Unsupported, toolcheck

PROJECT = """config_version=5
[application]
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=180
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
[input]
jump={"deadzone":0.5,"events":[Object(InputEventKey,"physical_keycode":74)]}
roll={"deadzone":0.25,"events":[]}
unused={"deadzone":0.5,"events":[Object(InputEventKey,"physical_keycode":90)]}
"""

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="Texture2D" path="res://idle.png" id="2"]
[ext_resource type="Texture2D" path="res://down.png" id="3"]
[sub_resource type="CircleShape2D" id="Circle"]
radius = 10.0
[sub_resource type="BitMap" id="Mask"]
data = {"data":PackedByteArray(1,64),"size":Vector2i(5,3)}
[sub_resource type="RectangleShape2D" id="Box"]
size = Vector2(12,12)
[node name="Main" type="Node2D"]
script = ExtResource("1")
[node name="Hud" type="CanvasLayer" parent="."]
[node name="Keys" type="Node2D" parent="Hud"]
position = Vector2(10,10)
[node name="Jump" type="TouchScreenButton" parent="Hud/Keys"]
texture_normal = ExtResource("2")
texture_pressed = ExtResource("3")
action = &"jump"
[node name="Roll" type="TouchScreenButton" parent="Hud/Keys"]
position = Vector2(60,0)
texture_normal = ExtResource("2")
shape = SubResource("Circle")
passby_press = true
action = &"roll"
[node name="Pixel" type="TouchScreenButton" parent="Hud/Keys"]
position = Vector2(120,0)
texture_normal = ExtResource("2")
shape = SubResource("Box")
bitmask = SubResource("Mask")
[connection signal="pressed" from="Hud/Keys/Jump" to="." method="jump_down"]
[connection signal="released" from="Hud/Keys/Jump" to="." method="jump_up"]
[connection signal="pressed" from="Hud/Keys/Roll" to="." method="roll_down"]
[connection signal="released" from="Hud/Keys/Roll" to="." method="roll_up"]
"""

SCRIPT = """extends Node2D
var log: Array = []
@onready var jump: TouchScreenButton = $Hud/Keys/Jump
@onready var roll: TouchScreenButton = $Hud/Keys/Roll
@onready var pixel: TouchScreenButton = $Hud/Keys/Pixel

func _ready():
    print("TOUCH_READY")

func _input(event: InputEvent):
    if event is InputEventAction:
        var a := event as InputEventAction
        log.append([a.action, a.pressed, a.strength, a.event_index, a.is_action_type(),
            a.is_action_pressed("jump"), a.is_action_released("roll"), a.get_action_strength("jump")])

func jump_down():
    log.append(["J+", jump.is_pressed(), Input.is_action_pressed("jump")])
    print("J_DOWN")

func jump_up():
    log.append(["J-", jump.is_pressed(), Input.is_action_pressed("jump")])
    print("J_UP")

func roll_down():
    log.append(["R+", roll.is_pressed(), Input.is_action_pressed("roll")])
    print("R_DOWN")

func roll_up():
    log.append(["R-", roll.is_pressed(), Input.is_action_pressed("roll")])
    print("R_UP")

func state() -> Array:
    var result := [jump.is_pressed(), roll.is_pressed(), pixel.is_pressed(), Input.get_action_strength("jump"),
        Input.get_action_strength("roll"), log]
    log = []
    return result

func setup() -> Array:
    var mask := pixel.get_bitmask()
    var made := BitMap.new()
    made.create(Vector2i(5, 3))
    made.set_bit_rect(Rect2i(3, 1, 5, 5), true)
    made.set_bitv(Vector2i(4, 2), false)
    var temp := TouchScreenButton.new()
    temp.set_texture_normal(jump.get_texture_normal())
    temp.set_shape_centered(false)
    temp.set_shape_visible(false)
    temp.set_passby_press(true)
    temp.set_bitmask(made)
    var flags := [mask.get_true_bit_count(), mask.get_bit(0, 0), mask.get_bitv(Vector2i(4, 2)),
        made.get_true_bit_count(), made.get_bit(3, 2), temp.get_bitmask() == made, temp.is_shape_centered(),
        temp.is_shape_visible(), temp.is_passby_press_enabled(), temp.get_texture_normal() == jump.texture_normal,
        roll.get_action(), roll.is_shape_centered(), jump.get_visibility_mode()]
    temp.free()
    return flags
"""

# kind, owner, x, y. Touch 9 cannot steal a press. Roll receives drag-in
# without a prior touch on it. Pixel uses the union of its mask and shape.
STEPS = [
    ['down', 5, 24, 24], ['down', 9, 26, 26], ['up', 9, 24, 24], ['drag', 5, 56, 28],
    ['down', 8, 70, 10], ['drag', 8, 86, 26], ['drag', 5, 82, 26], ['drag', 8, 103, 26],
    ['drag', 8, 85, 26], ['cancel', 8, 86, 26], ['up', 5, 180, 90],
    ['down', 1, 130, 10], ['up', 1, 130, 10], ['down', 1, 131, 10], ['up', 1, 131, 10],
    ['down', 2, 146, 26], ['up', 2, 146, 26], ['down', 3, 26, 26], ['hide', 0, 0, 0],
    ['show', 0, 0, 0], ['down', 3, 26, 26], ['pause', 0, 0, 0], ['resume', 0, 0, 0],
    ['down', 4, 26, 26], ['touch_only', 0, 0, 0], ['up', 4, 26, 26],
]
PROBE = """extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var main = load("res://main.tscn").instantiate()
    root.add_child(main)
    var rows = [main.setup()]
    for step in STEPS:
        var kind = step[0]
        if kind == "hide" or kind == "show":
            main.get_node("Hud/Keys").visible = kind == "show"
        elif kind == "pause" or kind == "resume":
            paused = kind == "pause"
        elif kind == "touch_only":
            main.jump.visibility_mode = TouchScreenButton.VISIBILITY_TOUCHSCREEN_ONLY
        else:
            var event = InputEventScreenDrag.new() if kind == "drag" else InputEventScreenTouch.new()
            event.index = step[1]
            event.position = Vector2(step[2], step[3])
            if kind != "drag":
                event.pressed = kind == "down"
                event.canceled = kind == "cancel"
            root.push_input(event, true)
        rows.append(main.state())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    main.free()
    quit()
"""
REPLAY = """
const game=pkg.createGame(),tree=game.tree,main=pkg.entryNode(tree.root),rows=[main.setup()]
for(const [kind,id,x,y] of STEPS){
  const p=new pkg.Vector2(x,y)
  if(kind==='hide'||kind==='show')main.get_node('Hud/Keys').visible=kind==='show'
  else if(kind==='pause'||kind==='resume')tree.paused=kind==='pause'
  else if(kind==='touch_only')main.jump.visibility_mode=1
  else tree.inputEvent(kind==='drag'?new pkg.InputEventScreenDrag(p,id):
    new pkg.InputEventScreenTouch(p,id,kind==='down',kind==='cancel'))
  rows.push(main.state())
}
console.log(JSON.stringify(rows))
"""


def solid_png(rgb):
    def chunk(kind, payload):
        return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', 32, 32, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress((bytes(1) + bytes(rgb) * 32) * 32)) + chunk(b'IEND', b''))


def fixture(project):
    project.mkdir()
    (project / 'project.godot').write_text(PROJECT, 'utf8')
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(SCRIPT, 'utf8')
    (project / 'idle.png').write_bytes(solid_png([32, 80, 220]))
    (project / 'down.png').write_bytes(solid_png([230, 50, 20]))


def run(work, browser, mini):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, PROBE.replace('STEPS', json.dumps(STEPS)))
    module, ir, raw, events = compile_case(project, work / 'module')
    assert set(ir['actions']) == {'jump', 'roll'}, ir['actions']
    assert expected[1][0] and expected[6][1] and expected[12][2] and not expected[14][2]
    assert expected[-2][0] and not expected[-1][0] and expected[-1][3] == 0
    # Ignore the fixture's normal print() output only during module replay.
    replay_src = 'const output=console.log;console.log=()=>{};\n' + REPLAY.replace('STEPS', json.dumps(STEPS))
    compare(replay(module, replay_src.replace('console.log(JSON', 'output(JSON')), expected)
    for key, value, code in [('action', 'unknown', 'UNKNOWN_ACTION'), ('visibility_mode', 4, 'TOUCH_BUTTON_MODE'),
                            ('texture_normal', 4, 'TOUCH_BUTTON_RESOURCE')]:
        bad = copy.deepcopy(raw)
        button = next(n for n in bad['scenes']['res://main.tscn']['nodes'] if n['name'] == 'Jump')
        button['props'] = [p for p in button['props'] if p[0] != key] + [[key, value]]
        issues = link(project, bad, events)[2]
        assert any(issue['code'] == code for issue in issues), issues
    bad = copy.deepcopy(raw)
    next(v for v in bad['catalog'].values() if v['kind'] == 'BitMap')['bits'] = 'ff'
    try:
        link(project, bad, events)
        raise AssertionError('truncated mask accepted')
    except Unsupported as exc:
        assert exc.issue['code'] == 'BITMAP_DATA', exc.issue
    print('PASS stock TouchScreenButton, masks, shape, action ordering, pause, hide, multi-touch and guards')
    targets = (['browser'] if browser else []) + (['wechat', 'douyin', 'taptap'] if mini else [])
    for target in targets:
        result = project_build(project, work / target, target, renderer='webgl2', single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
    if targets:
        subprocess.run(['node', TESTS / 'web-touch-browser.cjs', *(work / t for t in targets)],
                       check=True, cwd=HOME, timeout=80 * len(targets))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', action='store_true')
    parser.add_argument('--mini', action='store_true', help='boot actual mini-game bundles against local SDK shims')
    args = parser.parse_args()
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-touch-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp), args.browser, args.mini)
