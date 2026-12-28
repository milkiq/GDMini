"""Exercise post-GUI key routing against a live Godot viewport and both game exports."""
import os
import tempfile

from p5_shared import HOME, Path, compare, oracle, replay
from cli import project_build
from source import toolcheck
from web_input import PROJECT, SCENE

MAIN = '''extends Node

var trace := []
var stop := ""
var count := 0

func mark(phase: String) -> void:
    trace.append(phase)
    if phase == stop:
        get_viewport().set_input_as_handled()

func _input(_event: InputEvent) -> void:
    mark("input")

func _shortcut_input(_event: InputEvent) -> void:
    mark("shortcut")

func _unhandled_key_input(_event: InputEvent) -> void:
    mark("key")

func _unhandled_input(_event: InputEvent) -> void:
    mark("unhandled")

func probe(kind: int, consume: String) -> Array:
    trace = []
    stop = consume
    if kind == 1:
        var button := InputEventJoypadButton.new()
        button.button_index = JOY_BUTTON_X
        button.pressed = true
        Input.parse_input_event(button)
    elif kind == 2:
        var axis := InputEventJoypadMotion.new()
        axis.axis = JOY_AXIS_LEFT_X
        axis.axis_value = 0.5
        Input.parse_input_event(axis)
    elif kind == 3:
        var action := InputEventAction.new()
        action.action = "dash"
        action.pressed = true
        Input.parse_input_event(action)
    else:
        var key := InputEventKey.new()
        key.keycode = KEY_K
        key.pressed = (count % 2 == 0)
        count += 1
        Input.parse_input_event(key)
    Input.flush_buffered_events()
    return trace

func samples() -> Array:
    var rows := [[is_processing_shortcut_input(), is_processing_unhandled_key_input()]]
    rows.append(probe(0, ""))
    rows.append(probe(0, "input"))
    rows.append(probe(0, "shortcut"))
    rows.append(probe(0, "key"))
    rows.append(probe(1, ""))
    rows.append(probe(2, ""))
    rows.append(probe(3, ""))
    set_process_shortcut_input(false)
    rows.append(probe(0, ""))
    set_process_unhandled_key_input(false)
    rows.append(probe(0, ""))
    set_process_unhandled_input(false)
    set_process_shortcut_input(true)
    rows.append(probe(0, ""))
    set_process_shortcut_input(false)
    set_process_unhandled_key_input(true)
    rows.append(probe(0, ""))
    rows.append([is_processing_shortcut_input(), is_processing_unhandled_key_input()])
    return rows
'''

SHORTCUTS = '''extends Node

var events := []

func _shortcut_input(event: InputEvent) -> void:
    events.append("shortcut" if event is InputEventShortcut else "key")

func _unhandled_key_input(_event: InputEvent) -> void:
    events.append("unhandled_key")

func _unhandled_input(_event: InputEvent) -> void:
    events.append("unhandled")

func samples() -> Array:
    var s := Shortcut.new()
    var rows := [[s.has_valid_event(), s.get_as_text(), s.get_events().size()]]
    var k := InputEventKey.new()
    k.keycode = KEY_K
    k.ctrl_pressed = true
    s.set_events([null, k])
    var e := InputEventShortcut.new()
    e.shortcut = s
    var other := Shortcut.new()
    other.events = [k]
    var test := InputEventKey.new()
    test.keycode = KEY_K
    rows.append([s.has_valid_event(), s.get_as_text(), s.events.size(), s.matches_event(test)])
    test.ctrl_pressed = true
    rows.append([s.matches_event(test), e.get_shortcut() == s, e.is_pressed(), s.matches_event(e),
        other.matches_event(e), e.as_text()])
    Input.parse_input_event(e)
    Input.flush_buffered_events()
    rows.append(events)
    events = []
    Input.parse_input_event(test)
    Input.flush_buffered_events()
    rows.append(events)
    var exposed := s.get_events()
    exposed.clear()
    rows.append([s.has_valid_event(), s.matches_event(e), s.get_events().size()])
    return rows
'''

BUTTON_SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[sub_resource type="InputEventKey" id="Key"]
ctrl_pressed = true
keycode = 75
[sub_resource type="Shortcut" id="Save"]
resource_name = "Save"
events = [SubResource("Key")]
[node name="Main" type="Node"]
script = ExtResource("1")
[node name="Scope" type="Control" parent="."]
focus_mode = 2
[node name="Save" type="Button" parent="Scope"]
shortcut = SubResource("Save")
shortcut_feedback = false
[node name="Other" type="Button" parent="."]
'''

BUTTONS = '''extends Node

var log_entries := []

func _shortcut_input(_event: InputEvent) -> void:
    log_entries.append("node")

func activated() -> void:
    log_entries.append("button")

func _unhandled_key_input(_event: InputEvent) -> void:
    log_entries.append("key")

func key(modifier: bool, echo: bool = false) -> Array:
    log_entries = []
    var k := InputEventKey.new()
    k.keycode = KEY_K
    k.ctrl_pressed = modifier
    k.pressed = true
    k.echo = echo
    Input.parse_input_event(k)
    Input.flush_buffered_events()
    return log_entries

func samples() -> Array:
    var save: Button = $Scope/Save
    var scope: Control = $Scope
    var other: Button = $Other
    save.pressed.connect(activated)
    var rows := [[save.get_shortcut().get_as_text(), save.shortcut.resource_name,
        save.is_shortcut_feedback(), save.is_processing_shortcut_input(), save.get_shortcut_context() == null]]
    rows.append(key(false))
    rows.append(key(true))
    rows.append(key(true, true))
    save.shortcut_context = scope
    other.grab_focus()
    rows.append(key(true))
    scope.grab_focus()
    rows.append(key(true))
    save.disabled = true
    rows.append(key(true))
    save.disabled = false
    save.hide()
    rows.append(key(true))
    save.show()
    save.set_shortcut_context(null)
    save.set_shortcut(null)
    rows.append([save.is_processing_shortcut_input(), save.shortcut == null, save.shortcut_context == null])
    rows.append(key(true))
    return rows
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    await process_frame
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    var rows = n.samples()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    n.free()
    quit()
'''

REPLAY = '''
const spatial=!pkg.entryNode
const game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const n=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
console.log(JSON.stringify(n.samples()))
'''


def verify(work, script=MAIN, scene=SCENE, extra=None, renderers=('webgl2', 'webgl3d')):
    project = work / 'project'
    project.mkdir(parents=True)
    files = {'project.godot': PROJECT, 'main.tscn': scene, 'main.gd': script, **(extra or {})}
    for name, content in files.items():
        (project / name).write_text(content, 'utf8')
    expected = oracle(project, PROBE)
    if script == MAIN:
        assert expected[1] == ['input', 'shortcut', 'key', 'unhandled'], expected
        assert expected[5] == ['input', 'shortcut', 'unhandled'], expected
    for renderer in renderers:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        compare(replay(dest / 'payload/game.mjs', REPLAY), expected, renderer)
        print('PASS', renderer, len(expected), 'viewport input traces')
    return expected


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='key-input-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        verify(Path(tmp) / 'phases')
        verify(Path(tmp) / 'shortcut', SHORTCUTS)
        verify(Path(tmp) / 'buttons', BUTTONS, BUTTON_SCENE, renderers=('webgl2',))
