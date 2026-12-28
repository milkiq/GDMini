"""Replay 3D screen notifications and process modes in an exported project."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from p5_shared import HOME, STOCK, compare, invoke, replay, stage
from cli import project_build
from source import PIN, toolcheck

PROJECT = '''config_version=5
[application]
config/name="Spatial visibility"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=160
window/size/viewport_height=100
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Room" type="Node3D"]
script = ExtResource("1")
[node name="Camera" type="Camera3D" parent="."]
current = true
projection = 1
size = 10.0
near = 1.0
far = 20.0
cull_mask = 1
[node name="Sensor" type="VisibleOnScreenNotifier3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,40,0,-5)
aabb = AABB(-0.5,-1,-1,1,2,2)
[node name="Holder" type="Node3D" parent="."]
process_mode = 3
[node name="Peer" type="Node3D" parent="."]
process_mode = 2
'''

MAIN = '''extends Node3D

@onready var camera: Camera3D = $Camera
@onready var holder: Node3D = $Holder
@onready var peer: Node3D = $Peer
@onready var sensor: VisibleOnScreenNotifier3D = $Sensor
var gate := VisibleOnScreenEnabler3D.new()
var initial := []
var events := []
var frames := []
var tick := 0

func state() -> Array:
    return [sensor.is_on_screen(), gate.is_on_screen(), holder.process_mode, peer.process_mode,
        holder.can_process(), peer.can_process(), gate.is_inside_tree()]

func sensor_in():
    events.append([tick, "S+", state()])

func sensor_out():
    events.append([tick, "S-", state()])

func gate_in():
    events.append([tick, "G+", state()])

func gate_out():
    events.append([tick, "G-", state()])

func _ready():
    gate.name = "Gate"
    gate.position = Vector3(40, 0, -5)
    sensor.screen_entered.connect(sensor_in)
    sensor.screen_exited.connect(sensor_out)
    gate.screen_entered.connect(gate_in)
    gate.screen_exited.connect(gate_out)
    initial = [sensor.get_class(), gate.get_class(), sensor.get_aabb().position.x,
        sensor.aabb.size.x, gate.aabb.position.z, gate.get_aabb().size.y,
        sensor.get_layer_mask(), gate.get_enable_mode(), str(gate.get_enable_node_path()), state()]
    gate.enable_mode = VisibleOnScreenEnabler3D.ENABLE_MODE_ALWAYS
    holder.add_child(gate)
    initial.append(state())

func _process(_delta: float):
    frames.append(state())
    tick += 1
    if tick == 1:
        sensor.position = Vector3(0, 0, -5)
    elif tick == 2:
        sensor.position = Vector3(8.25, 0, -5)
        gate.position = Vector3(0, 0, -5)
    elif tick == 3:
        sensor.position = Vector3(10, 0, -5)
    elif tick == 4:
        camera.cull_mask = 2
    elif tick == 5:
        gate.set_layer_mask(2)
    elif tick == 6:
        gate.set_enable_node_path(^"../../Peer")
        gate.set_enable_mode(VisibleOnScreenEnabler3D.ENABLE_MODE_WHEN_PAUSED)
    elif tick == 7:
        holder.hide()
    elif tick == 8:
        holder.show()
    elif tick == 9:
        gate.set_enable_mode(VisibleOnScreenEnabler3D.ENABLE_MODE_INHERIT)
        sensor.layers = 2
        camera.set_perspective(90.0, 1.0, 20.0)
        sensor.position = Vector3(0, 0, -5)
    elif tick == 10:
        sensor.position = Vector3(0, 0, 5)
    elif tick == 11:
        camera.set_frustum(2.0, Vector2(0.5, 0), 1.0, 20.0)
        sensor.position = Vector3(19, 0, -10)
    elif tick == 12:
        sensor.hide()
    elif tick == 13:
        camera.set_orthogonal(10.0, 1.0, 20.0)
        camera.h_offset = 20.0
    elif tick == 14:
        gate.enable_node_path = ^".."
        gate.enable_mode = VisibleOnScreenEnabler3D.ENABLE_MODE_ALWAYS
        camera.h_offset = 0.0
    elif tick == 15:
        holder.remove_child(gate)
    elif tick == 16:
        sensor.position = Vector3(8.25, 0, -5)
        sensor.show()
    elif tick == 17:
        holder.add_child(gate)
    elif tick == 18:
        gate.position = Vector3(0, 0, -25)
    elif tick == 19:
        sensor.set_aabb(AABB(Vector3(-0.1, -1, -1), Vector3(0.2, 2, 2)))
'''

NATIVE_END = '''
    if tick == 20:
        print("VISIBILITY_3D=", JSON.stringify([initial, events, frames]))
        get_tree().quit()
'''

REPLAY = '''
const game=pkg.createGame().startGame(),root=game.tree.current_scene
for(let i=0;i<20;i++)game.step(1/60)
console.log(JSON.stringify([root.initial,root.events,root.frames]))
'''


def fixture(project):
    project.mkdir()
    for filename, text in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', MAIN)]:
        (project / filename).write_text(text, 'utf8')


def observe(work, project, window):
    src, profile = work / 'stock', work / 'profile'
    stage(project, src)
    (src / 'main.gd').write_text(MAIN + NATIVE_END, 'utf8')
    args = ['--fixed-fps', '60', '--quit-after', '32']
    if window:
        profile.mkdir()
        cmd = [STOCK, '--path', src, '--position', '-12000,-12000', '--resolution', '160x100',
               '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
               '--log-file', work / 'window.log', *args]
        result = subprocess.run(cmd, cwd=src, capture_output=True, timeout=25,
                                env=dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile)),
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        log = (result.stdout + result.stderr).decode('utf8', 'replace')
        assert not result.returncode and 'ERROR:' not in log and PIN['editor_version'] in log, log[-1400:]
    else:
        log = invoke(STOCK, src, profile, args)
    rows = [json.loads(s.split('=', 1)[1]) for s in log.splitlines() if s.startswith('VISIBILITY_3D=')]
    assert len(rows) == 1, log[-1200:]
    return rows[0]


def verify(actual, native, window):
    initial, events, frames = actual
    compare(initial, native[0])
    compare(frames[0], native[2][0])
    assert len(frames) == 20 and frames[0][2] == 4
    # A headless Godot renderer never performs a culling pass. Validate the
    # module's frame sim independently and compare every event with a real GL
    # window when requested.
    expected = [(1, 'S+'), (2, 'G+'), (3, 'S-'), (4, 'G-'), (5, 'G+'), (7, 'G-'), (8, 'G+'),
                (9, 'S+'), (10, 'S-'), (11, 'S+'), (12, 'S-'), (13, 'G-'), (14, 'G+'),
                (16, 'S+'), (17, 'G+'), (18, 'G-'), (19, 'S-')]
    assert [(t, tag) for t, tag, row in events] == expected, events
    for tick, tag, row in events:
        assert row[0 if tag[0] == 'S' else 1] == tag.endswith('+'), (tick, tag, row)
    assert events[1][2][2] == 4 and frames[2][2] == 3
    assert frames[6][2:4] == [3, 2] and frames[7][3] == 4 and frames[9][3] == 0
    assert frames[15][1:4] == [False, 3, 4] and not frames[15][-1]
    if window:
        compare(actual, native)
    else:
        assert not native[1] and all(not row[0] and not row[1] for row in native[2])


def run(work, window):
    project = work / 'project'
    fixture(project)
    native = observe(work, project, window)
    dest = work / 'module'
    result = project_build(project, dest, 'module', renderer='webgl3d', single_package=True)
    assert result['status'] == 'built', result.get('issues', result)
    assert {'screen_notifier_3d', 'screen_enabler_3d'} <= set(result['features'])
    assert {'dist/spatial/screen-notifier.js', 'dist/spatial/screen-enabler.js'} <= set(result['modules'])
    assert 'dist/screen-notifier.js' not in result['modules']
    verify(replay(dest / 'payload/game.mjs', REPLAY), native, window)
    print('PASS 3D frustum, layer masks, callbacks, target modes and reentry',
          '(live GL comparison)' if window else '(headless lifecycle and module frames)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--native-window', action='store_true')
    args = parser.parse_args()
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='spatial-visible-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder), args.native_window)
