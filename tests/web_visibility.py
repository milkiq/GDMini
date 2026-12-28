"""Compare stock screen signals, processing modes and exported 2D viewport culling."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import tempfile

from p5_shared import HOME, TESTS, STOCK, build_payload, compare, extract, invoke, link, read, replay, save, stage
from source import PIN, set_temp_root, toolcheck

PROJECT = """config_version=5
[application]
config/name="Screen events"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=160
window/size/viewport_height=100
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0,0,0,1)
"""

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Room" type="Node2D"]
visibility_layer = 3
script = ExtResource("1")
[node name="Holder" type="Node2D" parent="."]
process_mode = 3
position = Vector2(40,40)
[node name="Sensor" type="VisibleOnScreenNotifier2D" parent="Holder"]
rect = Rect2(-10,-8,20,16)
show_rect = false
[node name="Peer" type="Node2D" parent="."]
process_mode = 2
[node name="Standby" type="Node2D" parent="."]
[node name="Configured" type="VisibleOnScreenEnabler2D" parent="."]
visible = false
enable_mode = 2
enable_node_path = NodePath("../Standby")
[node name="Camera" type="Camera2D" parent="."]
enabled = false
[node name="Overlay" type="CanvasLayer" parent="."]
[node name="Marker" type="ColorRect" parent="Overlay"]
visibility_layer = 3
offset_right = 8.0
offset_bottom = 8.0
"""

MAIN = """extends Node2D
@onready var holder: Node2D = $Holder
@onready var peer: Node2D = $Peer
@onready var sensor: VisibleOnScreenNotifier2D = $Holder/Sensor
@onready var camera: Camera2D = $Camera
@onready var marker: ColorRect = $Overlay/Marker
var gate: VisibleOnScreenEnabler2D
var initial: Array = []
var events: Array = []
var frames: Array = []
var tick := 0

func note(label: String):
    events.append([tick, label, sensor.is_on_screen(), gate.is_on_screen(),
        holder.process_mode, peer.process_mode, holder.can_process(), peer.can_process(), gate.is_inside_tree()])

func enter_gate():
    note("G+")

func exit_gate():
    note("G-")

func enter_sensor():
    note("S+")

func exit_sensor():
    note("S-")

func visibility():
    note("visible")

func attached():
    note("attached")

func exiting():
    note("exiting")

func detached():
    note("detached")

func _ready():
    var configured: VisibleOnScreenEnabler2D = $Configured
    var standby: Node2D = $Standby
    gate = VisibleOnScreenEnabler2D.new()
    var area = gate.get_rect()
    initial = [area.position.x, area.position.y, area.size.x, area.size.y, gate.is_showing_rect(),
        gate.get_enable_mode(), gate.get_enable_node_path() == ^"..", sensor.rect.size.y, sensor.show_rect,
        configured.enable_mode, configured.enable_node_path == ^"../Standby", standby.process_mode]
    sensor.screen_entered.connect(enter_sensor)
    sensor.screen_exited.connect(exit_sensor)
    gate.screen_entered.connect(enter_gate)
    gate.screen_exited.connect(exit_gate)
    gate.visibility_changed.connect(visibility)
    gate.tree_entered.connect(attached)
    gate.tree_exiting.connect(exiting)
    gate.tree_exited.connect(detached)
    note("before")
    holder.add_child(gate)
    gate.set_show_rect(false)
    gate.set_enable_mode(VisibleOnScreenEnabler2D.ENABLE_MODE_ALWAYS)
    note("added")

func _process(_delta: float):
    tick += 1
    frames.append([sensor.is_on_screen(), gate.is_on_screen(), holder.can_process(), holder.process_mode, peer.process_mode])
    var red := 0.0
    var green := 0.0
    var blue := 0.0
    if sensor.is_on_screen():
        red = 1.0
    if gate.is_on_screen():
        green = 1.0
    if holder.can_process():
        blue = 1.0
    marker.color = Color(red,green,blue,1)
    if tick == 2:
        sensor.hide()
    elif tick == 3:
        sensor.show()
        holder.hide()
    elif tick == 4:
        holder.show()
    elif tick == 5:
        holder.position = Vector2(170,40)
    elif tick == 6:
        holder.position = Vector2(170.25,40)
    elif tick == 7:
        camera.enabled = true
        camera.position = Vector2(170.25,50)
        camera.force_update_scroll()
    elif tick == 8:
        gate.enable_mode = VisibleOnScreenEnabler2D.ENABLE_MODE_WHEN_PAUSED
    elif tick == 9:
        gate.enable_node_path = ^"../../Peer"
    elif tick == 10:
        gate.set_enable_node_path(NodePath())
        peer.process_mode = Node.PROCESS_MODE_INHERIT
        gate.enable_mode = VisibleOnScreenEnabler2D.ENABLE_MODE_ALWAYS
    elif tick == 11:
        gate.enable_node_path = ^"../../Peer"
        peer.process_mode = Node.PROCESS_MODE_PAUSABLE
        gate.enable_node_path = ^"../../Peer"
    elif tick == 12:
        gate.enable_mode = gate.enable_mode
    elif tick == 13:
        gate.enable_node_path = ^".."
        holder.remove_child(gate)
    elif tick == 14:
        holder.process_mode = Node.PROCESS_MODE_ALWAYS
        holder.add_child(gate)
    elif tick == 15:
        get_viewport().canvas_cull_mask = 2
    elif tick == 16:
        sensor.visibility_layer = 2
        gate.visibility_layer = 2
    elif tick == 17:
        holder.visibility_layer = 2
    elif tick == 18:
        holder.modulate = Color(1,1,1,0.006)
    elif tick == 19:
        holder.modulate = Color(1,1,1,0.008)
        gate.self_modulate = Color(1,1,1,0)
    elif tick == 20:
        holder.position = Vector2(500,40)
        gate.set_rect(Rect2(-300,-10,20,20))
    elif tick == 21:
        holder.position = Vector2(170,40)
        gate.rect = Rect2(400,-10,20,20)
    elif tick == 22:
        gate.rect = Rect2(400,400,0,0)
        sensor.rect = Rect2(-10,-10,20,20)
    elif tick == 23:
        holder.remove_child(gate)
        holder.remove_child(sensor)
    elif tick == 24:
        peer.process_mode = Node.PROCESS_MODE_ALWAYS
        gate.enable_node_path = ^"../../Peer"
    elif tick == 25:
        holder.add_child(gate)
    elif tick == 26:
        holder.remove_child(gate)
"""

NATIVE_END = """
    if tick == 26:
        print("SCREEN_TRACE ", JSON.stringify([initial, events, frames]))
        sensor.free()
        gate.free()
        get_tree().quit()
"""

REPLAY = """
const game=pkg.createGame(),room=pkg.entryNode(game.tree.root)
for(let i=0;i<26;i++)game.frame(1/60)
console.log(JSON.stringify([room.initial,room.events,room.frames]))
"""


def fixture(work):
    project = work / 'source'
    project.mkdir()
    for key, content in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', MAIN)]:
        (project / key).write_text(content, 'utf8')
    return project


def observe(work, project, window):
    scene, user = work / 'native', work / 'profile'
    stage(project, scene)
    (scene / 'main.gd').write_text(MAIN + NATIVE_END, 'utf8')
    args = ['--fixed-fps', '60', '--quit-after', '35']
    if window:
        user.mkdir()
        cmd = [STOCK, '--path', scene, '--position', '-12000,-12000', '--resolution', '160x100',
               '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
               '--log-file', work / 'window.log', *args]
        proc = subprocess.run(cmd, cwd=scene, capture_output=True, timeout=25,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                              env=dict(os.environ, APPDATA=str(user), LOCALAPPDATA=str(user)))
        log = (proc.stdout + proc.stderr).decode('utf8', 'replace')
        assert not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log, log[-1600:]
    else:
        log = invoke(STOCK, scene, user, args)
    rows = [json.loads(s[13:]) for s in log.splitlines() if s.startswith('SCREEN_TRACE ')]
    assert len(rows) == 1, log[-1600:]
    return rows[0]


# Headless Godot does not render. Keep the simultaneous callback order and
# the target's mode inside each callback from 4.8.stable.official.6b1d9928d.
SCREEN = [
    [1, 'G+', 4, 2], [1, 'S+', 3, 2], [2, 'S-', 3, 2], [3, 'G-', 3, 2],
    [4, 'G+', 4, 2], [4, 'S+', 3, 2], [6, 'G-', 3, 2], [6, 'S-', 4, 2],
    [7, 'G+', 4, 2], [7, 'S+', 3, 2], [14, 'G+', 4, 3], [15, 'G-', 3, 3],
    [15, 'S-', 4, 3], [17, 'G+', 4, 3], [17, 'S+', 3, 3], [18, 'G-', 3, 3],
    [18, 'S-', 4, 3], [19, 'G+', 4, 3], [19, 'S+', 3, 3], [20, 'S-', 3, 3],
    [21, 'S+', 3, 3], [25, 'G+', 3, 4],
]


def verify(actual, native, window):
    initial, events, frames = actual
    compare(initial, [-10, -10, 20, 20, True, 0, True, 16, False, 2, True, 4])
    compare(initial, native[0])
    compare(events[:4], native[1][:4])
    compare([[r[0], r[1], r[4], r[5]] for r in events if r[1] in ('G+', 'S+', 'G-', 'S-')], SCREEN)
    for row in events:
        if row[1] in ('G+', 'G-', 'S+', 'S-'):
            assert row[2 if row[1][0] == 'S' else 3] == row[1].endswith('+'), row
    assert len(frames) == 26
    assert [r[4] for r in frames[9:13]] == [2, 0, 1, 3]
    assert frames[13] == [True, False, True, 3, 3]
    assert frames[23] == [False, False, True, 3, 3]
    if window:
        compare(actual, native)
    else:
        assert not any(row[0] or row[1] for row in native[2])


def trimmed(work, project, raw):
    for include in (False, True):
        data = deepcopy(raw)
        data['scripts'] = {}
        scene = data['scenes']['res://main.tscn']
        keep = {'Room', 'Holder', 'Sensor'} if include else {'Room', 'Holder'}
        scene['nodes'] = [n for n in scene['nodes'] if n['name'] in keep]
        scene['nodes'][0].pop('script')
        scene['nodes'][1]['props'] = []
        ir, files, issues = link(project, data, [])
        assert not issues, issues
        ids = {f['id'] for f in ir['features']}
        assert ('screen_notifier' in ids) == include and not ids.intersection({'screen_enabler', 'scene_timers'}), ids
        dest = work / ('sensor' if include else 'empty')
        dest.mkdir()
        build_payload(dest, 'browser', ir, files)
        modules = read(dest / 'report/modules.json')
        assert ('dist/screen-notifier.js' in modules) == include
        assert 'dist/screen-enabler.js' not in modules
        script = (dest / 'payload/game.js').read_text('utf8')
        assert ('screen_entered' in script) == include and 'enable_node_path' not in script


def run(args):
    base = HOME / '.work/web-visibility'
    base.mkdir(exist_ok=True, parents=True)
    work = Path(tempfile.mkdtemp(prefix='probe-', dir=base))
    print('Screen visibility probe', work, flush=True)
    os.environ['GDMINI_TEMP'] = str(work)
    set_temp_root(work)
    toolcheck()
    project = fixture(work)
    native = observe(work, project, args.native_window)
    save(work / 'native.json', native)
    raw, trace, issues = extract(project)
    assert not issues, issues
    trimmed(work, project, raw)
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    ids = {f['id'] for f in ir['features']}
    assert {'screen_enabler', 'screen_notifier', 'scene_timers', 'visibility', 'canvas_mask', 'camera'} <= ids, ids
    dest = work / 'module'
    dest.mkdir()
    build_payload(dest, 'module', ir, files)
    result = replay(dest / 'payload/game.mjs', REPLAY)
    save(work / 'result.json', result)
    verify(result, native, args.native_window)
    print('PASS', PIN['editor_version'], 'screen callbacks, target modes and tree transitions',
          '(live graphics)' if args.native_window else '(headless lifecycle and recorded graphics)', flush=True)
    jobs = []
    for renderer in ('canvas2d', 'webgl2'):
        dest = work / renderer
        dest.mkdir()
        build_payload(dest, 'browser', ir, files, renderer)
        modules = read(dest / 'report/modules.json')
        assert {'dist/screen-notifier.js', 'dist/screen-enabler.js'} <= set(modules)
        jobs.append(dict(dir=str(dest / 'payload'), renderer=renderer))
    print('PASS Canvas2D and WebGL2 bundle selection, notifier-only and empty scenes', flush=True)
    if args.chrome:
        save(work / 'jobs.json', dict(jobs=jobs, samples=[row[:3] for row in result[2]]))
        subprocess.run(['node', TESTS / 'web-visibility-browser.cjs', work / 'jobs.json'],
                       cwd=HOME, check=True, timeout=45)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-window', action='store_true', help='compare every event against live Godot OpenGL')
    parser.add_argument('--chrome', action='store_true', help='sample the Canvas2D and WebGL2 status indicators')
    run(parser.parse_args())
