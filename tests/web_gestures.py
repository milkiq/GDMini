"""Gesture event construction, viewport localization and Godot 4.8 dispatch count."""
from pathlib import Path
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, compare, oracle, replay
from cli import project_build
from source import toolcheck


SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Control"]
offset_left = 10.0
offset_top = 5.0
offset_right = 110.0
offset_bottom = 90.0
script = ExtResource("1")
'''

SCRIPT = '''extends Control

var rows: Array = []
var source: InputEvent

func record(label: String, event: InputEvent) -> void:
    if event is InputEventPanGesture:
        var pan := event as InputEventPanGesture
        rows.append([label, "pan", source == event, event is InputEventGesture, event is InputEventWithModifiers,
            pan.position.x, pan.get_position().y, pan.delta.x, pan.get_delta().y, pan.device, pan.window_id,
            pan.shift_pressed, pan.ctrl_pressed, pan.as_text()])
    if event is InputEventMagnifyGesture:
        var zoom := event as InputEventMagnifyGesture
        rows.append([label, "zoom", source == event, event is InputEventGesture, event is InputEventWithModifiers,
            zoom.get_position().x, zoom.position.y, zoom.get_factor(), zoom.device, zoom.window_id,
            zoom.alt_pressed, zoom.meta_pressed, zoom.as_text()])

func _input(event: InputEvent) -> void:
    record("input", event)

func _gui_input(event: InputEvent) -> void:
    record("gui", event)
    if event is InputEventMagnifyGesture:
        accept_event()

func _unhandled_input(event: InputEvent) -> void:
    record("unhandled", event)

func send(event: InputEventGesture) -> void:
    source = event
    event.device = 3
    event.set_window_id(0)
    event.position = Vector2(28.25, 17.5)
    record("original", event)
    var t := Transform2D(Vector2(2, 1), Vector2(-1, -3), Vector2(1, 2))
    record("xformed", event.xformed_by(t, Vector2(1, 2)))
    record("local", make_input_local(event))
    rows.append([event.is_match(event), event.is_action_type(), event.is_pressed(),
        event.is_released(), event.is_echo(), event.accumulate(event)])
    rows.append("push")
    get_viewport().push_input(event, true)
    rows.append("parse")
    Input.parse_input_event(event)
    rows.append("flush")
    Input.flush_buffered_events()
    rows.append("end")

func exercise() -> Array:
    Input.use_accumulated_input = true
    var pan := InputEventPanGesture.new()
    var zoom := InputEventMagnifyGesture.new()
    record("default", pan)
    record("default", zoom)
    pan.set_delta(Vector2(1.75, -3.125))
    pan.shift_pressed = true
    pan.ctrl_pressed = true
    zoom.set_factor(1.25)
    zoom.alt_pressed = true
    zoom.meta_pressed = true
    send(pan)
    send(zoom)
    return rows
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var instance = load("res://main.tscn").instantiate()
    root.add_child(instance)
    await process_frame
    var rows = instance.exercise()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const root=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
if(spatial)game.step(1/60)
else game.frame(1/60)
console.log(JSON.stringify(root.exercise()))
'''


def fixture(path):
    path.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', path)
    (path / 'main.tscn').write_text(SCENE, 'utf8')
    (path / 'main.gd').write_text(SCRIPT, 'utf8')


def run(work):
    project = work / 'source'
    fixture(project)
    expected = oracle(project, PROBE)
    for phase, count in [('input', 6), ('gui', 6), ('unhandled', 3)]:
        assert sum(isinstance(row, list) and row[0] == phase for row in expected) == count, expected
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'gesture_input' in result['features'], result['features']
        rows = replay(dest / 'payload/game.mjs', DRIVER)
        compare(rows, expected, renderer, tolerance=1e-6)
        print('PASS', renderer, 'gesture values, positions, input, GUI acceptance and unhandled delivery')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-gestures-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
