"""Godot 4.8 event and key-name oracle, real modules and optional Chrome input."""
import argparse
import copy
import os
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path, compare, compile_case, link, oracle, replay
from cli import project_build
from source import toolcheck

PROJECT = '''config_version=5
[application]
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=180
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
[input_devices]
joypads/ignore_joypad_on_unfocused_application=true
[input]
dash={"deadzone":0.2,"events":[Object(InputEventKey,"physical_keycode":65),Object(InputEventMouseButton,"button_index":1)]}
other={"deadzone":0.5,"events":[]}
unused={"deadzone":0.5,"events":[Object(InputEventKey,"physical_keycode":90)]}
'''

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
'''

SCRIPT = '''extends Node

var edges := []
var buffered_drags := []
var window_keys := 0

func _notification(what: int) -> void:
    if what == NOTIFICATION_WM_WINDOW_FOCUS_IN or what == NOTIFICATION_WM_WINDOW_FOCUS_OUT:
        print("WINDOW_NOTE ", what)
    if what == NOTIFICATION_APPLICATION_FOCUS_IN or what == NOTIFICATION_APPLICATION_FOCUS_OUT:
        print("APP_NOTE ", what)

func _ready() -> void:
    if OS.has_feature("web"):
        var w := get_window()
        w.size_changed.connect(on_size)
        w.focus_entered.connect(on_focus)
        w.focus_exited.connect(on_focus)
        w.window_input.connect(on_window_input)
        print("PLATFORM ", OS.get_name(), " ", OS.get_locale(), " ", OS.get_locale_language(), " ",
            OS.get_preferred_locales()[0], " ", OS.has_feature("web_noextensions"), " ",
            DisplayServer.get_name(), " ", DisplayServer.is_touchscreen_available())
        print("PREFER ", DisplayServer.is_dark_mode(), " ", DisplayServer.accessibility_should_reduce_animation())
        Input.set_default_cursor_shape(Input.CURSOR_CROSS)
        Input.mouse_mode = Input.MOUSE_MODE_HIDDEN
        print("CURSOR ", DisplayServer.cursor_get_shape(), " ", DisplayServer.mouse_get_mode(), " ",
            Input.is_ignoring_joypad_on_unfocused_application())
        DisplayServer.cursor_set_shape(DisplayServer.CURSOR_POINTING_HAND)
        Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
        print("VISIBLE ", Input.get_current_cursor_shape(), " ", Input.get_mouse_mode())
        on_size()
        print("INPUT_READY")

func on_window_input(e: InputEvent) -> void:
    if e is InputEventKey and e.is_pressed():
        window_keys += 1
    if e is InputEventMouseButton and e.is_pressed():
        var btn := e as InputEventMouseButton
        print("RAW ", btn.position.x, " ", btn.global_position.x, " ", e.is_action("dash"),
            " ", Input.is_action_just_pressed_by_event("dash", e))

func on_size() -> void:
    var size := DisplayServer.window_get_size()
    var screen := DisplayServer.screen_get_size()
    var area := DisplayServer.get_display_safe_area()
    print("SIZE ", size.x, " ", size.y, " ", get_window().get_size_with_decorations().x,
        " ", screen.x, " ", screen.y, " ", DisplayServer.screen_get_scale(), " ",
        DisplayServer.screen_get_dpi(), " ", area.size.x, " ", area.size.y)

func on_focus() -> void:
    print("FOCUS ", get_window().has_focus(), " ", DisplayServer.window_is_focused(), " ",
        DisplayServer.window_can_draw(), " ", Input.is_action_pressed("dash"))

func _input(e: InputEvent) -> void:
    if e is InputEventScreenDrag:
        var item := e as InputEventScreenDrag
        buffered_drags.append([item.index, item.position.x, item.relative.y, item.screen_relative.x])
    if e is InputEventAction:
        var action := e as InputEventAction
        edges.append([action.pressed, action.strength, action.event_index, e.is_action("dash"),
            Input.is_action_just_pressed_by_event("dash", e), Input.is_action_just_released_by_event("dash", e),
            Input.is_action_pressed("dash"), Input.get_action_strength("dash")])
    if not OS.has_feature("web"):
        return
    if e is InputEventKey and e.is_pressed():
        var key := e as InputEventKey
        print("KEY ", key.key_label, " ", key.location, " ", Input.is_key_label_pressed(key.key_label),
            " ", window_keys, " ", Input.is_action_just_pressed_by_event("dash", e))
    if e is InputEventMouseButton:
        var mouse := e as InputEventMouseButton
        print("BUTTON ", mouse.button_index, " ", mouse.pressed, " ", mouse.double_click, " ",
            int(round(mouse.factor * 100.0)), " ", mouse.button_mask, " ", Input.get_mouse_button_mask(),
            " ", DisplayServer.mouse_get_button_state(), " ", Input.is_action_just_pressed_by_event("dash", e))
    if e is InputEventMouseMotion:
        var motion := e as InputEventMouseMotion
        if motion.relative.x > 0:
            print("MOVE ", motion.relative.x, " ", motion.screen_relative.x, " ", motion.shift_pressed)
    if e is InputEventScreenDrag:
        var drag := e as InputEventScreenDrag
        print("DRAG ", drag.relative.x, " ", drag.screen_relative.x, " ", int(drag.pressure * 100.0))

func key_case() -> Array:
    var k := InputEventKey.new()
    k.keycode = KEY_Q
    k.physical_keycode = KEY_A
    k.key_label = KEY_W
    k.location = KEY_LOCATION_LEFT
    k.shift_pressed = true
    k.pressed = true
    return [k.device, k.window_id, k.key_label, k.location, k.get_key_label_with_modifiers(),
        k.as_text(), k.as_text_physical_keycode(), k.as_text_keycode(), k.as_text_key_label(), k.as_text_location(),
        k.is_action_pressed("dash"), k.is_action_pressed("dash", false, true), k.get_action_strength("dash"),
        k.is_action_type(), k.is_released(), InputMap.get_action_description("dash"),
        InputMap.get_action_description("other"), OS.get_keycode_string(KEY_LEFT),
        OS.find_keycode_from_string("Escape"), OS.is_keycode_unicode(KEY_Q), OS.is_keycode_unicode(KEY_LEFT)]

func touch_case() -> Array:
    var t := InputEventScreenTouch.new()
    t.pressed = true
    t.index = 3
    t.window_id = 7
    t.double_tap = true
    t.long_press = true
    t.position = Vector2(4, 5)
    var drag := InputEventScreenDrag.new()
    drag.position = Vector2(9, 17)
    drag.index = t.index
    drag.pressure = 0.25
    drag.tilt = Vector2(0.125, -0.25)
    drag.pen_inverted = true
    drag.relative = Vector2(3, 4)
    drag.screen_relative = Vector2(6, 8)
    drag.velocity = Vector2(10, 25)
    drag.screen_velocity = Vector2(20, 50)
    var a := [t.index, t.is_pressed(), t.is_double_tap(), t.long_press, t.window_id, t.as_text(),
        drag.index, drag.pressure, drag.tilt.y, drag.pen_inverted, drag.relative.y, drag.screen_relative.y,
        drag.velocity.x, drag.screen_velocity.y, drag.as_text()]
    t.canceled = true
    a.append_array([t.canceled, t.pressed, t.is_pressed(), t.is_released()])
    t.canceled = false
    a.append(t.pressed)
    return a

func mouse_case() -> Array:
    var b := InputEventMouseButton.new()
    b.button_index = MOUSE_BUTTON_LEFT
    b.button_mask = MOUSE_BUTTON_MASK_LEFT
    b.double_click = true
    b.factor = 0.25
    b.pressed = true
    var m := InputEventMouseMotion.new()
    m.position = Vector2(7, 9)
    m.global_position = Vector2(8, 10)
    m.button_mask = MOUSE_BUTTON_MASK_LEFT
    m.relative = Vector2(2, 3)
    m.screen_relative = Vector2(4, 6)
    m.velocity = Vector2(10, 20)
    m.screen_velocity = Vector2(20, 40)
    m.pressure = 0.75
    var a := [b.device, b.is_pressed(), b.is_action("dash"), b.factor, b.double_click, b.button_mask,
        b.as_text(), m.button_mask, m.is_pressed(), m.global_position.y, m.relative.x, m.screen_relative.y,
        m.velocity.x, m.screen_velocity.y, m.pressure, m.as_text()]
    b.canceled = true
    a.append_array([b.is_canceled(), b.pressed, b.is_pressed(), b.is_released(), b.is_action_released("dash")])
    b.canceled = false
    a.append(b.pressed)
    return a

func action_case() -> Array:
    var e := InputEventAction.new()
    e.action = &"dash"
    e.strength = 2.5
    var a := [e.event_index, e.strength, e.get_action_strength("dash"), e.as_text(), e.is_action_type()]
    e.event_index = 1
    e.strength = 0.375
    e.pressed = true
    a.append_array([e.is_action("dash"), e.is_action_pressed("dash"), e.get_action_strength("dash"),
        e.is_action("other"), e.get_action_strength("other"), InputMap.event_is_action(e, "dash")])
    Input.parse_input_event(e)
    Input.flush_buffered_events()
    return a

func release_action() -> void:
    var e := InputEventAction.new()
    e.action = &"dash"
    e.event_index = 1
    e.pressed = false
    Input.parse_input_event(e)
    Input.flush_buffered_events()

func push_drag(index: int, step: int) -> void:
    var item := InputEventScreenDrag.new()
    item.index = index
    item.position = Vector2(10 * step, 3)
    item.relative = Vector2(2, step)
    item.screen_relative = Vector2(4, step * 2)
    Input.parse_input_event(item)

func buffer_case() -> Array:
    var old := Input.is_using_accumulated_input()
    var ignored := Input.ignore_joypad_on_unfocused_application
    Input.use_accumulated_input = true
    Input.set_ignore_joypad_on_unfocused_application(false)
    push_drag(4, 1)
    push_drag(4, 2)
    push_drag(5, 3)
    var before := buffered_drags.size()
    Input.flush_buffered_events()
    var after := buffered_drags.size()
    Input.set_use_accumulated_input(false)
    push_drag(5, 4)
    var a := [before, after, buffered_drags.size(), buffered_drags, Input.use_accumulated_input,
        ignored, Input.is_ignoring_joypad_on_unfocused_application()]
    Input.use_accumulated_input = old
    Input.ignore_joypad_on_unfocused_application = ignored
    return a

func result() -> Array:
    return edges
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    # Module replay has no presentation transform. Avoid the editor's
    # headless fallback window applying its 64 px stretch to injected drags.
    root.content_scale_mode = Window.CONTENT_SCALE_MODE_DISABLED
    await process_frame
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    var rows = [n.key_case(), n.touch_case(), n.mouse_case(), n.buffer_case(), n.action_case()]
    Input.flush_buffered_events()
    n.release_action()
    Input.flush_buffered_events()
    await physics_frame
    n.action_case()
    Input.flush_buffered_events()
    n.release_action()
    Input.flush_buffered_events()
    rows.append(n.result())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    n.free()
    quit()
'''

REPLAY = '''
const host={platformFeatures:['mobile'],mobile:true,locale:'es-MX'}
const game=SPATIAL?pkg.createGame(host).startGame():pkg.createGame(undefined,undefined,host)
const n=SPATIAL?game.tree.current_scene:pkg.entryNode(game.tree.root)
const rows=[n.key_case(),n.touch_case(),n.mouse_case(),n.buffer_case(),n.action_case()]
n.release_action()
game.tree.input.beginStep(true)
n.action_case()
n.release_action()
game.tree.input.endStep(true)
rows.push(n.result())
console.log(JSON.stringify(rows))
'''


def fixture(project):
    project.mkdir()
    for name, contents in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', SCRIPT)]:
        (project / name).write_text(contents, 'utf8')


def guards(project, raw, events):
    # Mutate one Recorder operand, leaving the rest of the compiled class and
    # method descriptors unchanged. A secondary window must never alias 0.
    for name, number, code in [('mouse_mode', 2, 'MOUSE_MODE'), ('window_get_size', 1, 'DISPLAY_WINDOW'),
                               ('screen_get_size', -5, 'DISPLAY_WINDOW')]:
        rows = copy.deepcopy(events)
        for row in rows:
            ops = row['events']
            target = next((e for e in ops if (e.get('op') == 'write_set_named' and e['name'] == name)
                           or isinstance(e.get('method'), dict) and e['method']['name'] == name), None)
            if target is None:
                continue
            index = 1 + max(e['out'] for e in ops if e['op'] == 'add_or_get_constant')
            ops.insert(ops.index(target), {'op': 'add_or_get_constant', 'out': index,
                                            'constant': {'t': 'int', 'v': str(number)}})
            value = {'i': index, 'm': 'const', 't': 'int'}
            if name == 'mouse_mode':
                target['source'] = value
            else:
                target['arguments'] = [value]
            break
        else:
            raise AssertionError(name)
        issues = link(project, copy.deepcopy(raw), rows)[2]
        assert any(issue['code'] == code for issue in issues), (name, issues)


def run(work, browser):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, PROBE)
    assert [row[4:6] for row in expected[-1]] == [[True, False], [False, True], [False, False], [False, False]], expected
    module, ir, raw, events = compile_case(project, work / 'webgl2')
    compare(replay(module, REPLAY.replace('SPATIAL', 'false')), expected, tolerance=1e-6)
    assert set(ir['actions']) == {'dash', 'other'}, ir['actions']
    guards(project, raw, events)
    print('PASS stock Godot, event fields, action strengths and event-specific edges, WebGL2 module')
    dest = work / 'webgl3d'
    result = project_build(project, dest, 'module', renderer='webgl3d', single_package=True)
    assert result['status'] == 'built', result.get('issues', result)
    compare(replay(dest / 'payload/game.mjs', REPLAY.replace('SPATIAL', 'true')), expected, tolerance=1e-6)
    print('PASS WebGL3D module uses the same event constructors, text and InputMap')
    if browser:
        for renderer in ['webgl2', 'webgl3d']:
            dest = work / ('browser-' + renderer)
            result = project_build(project, dest, 'browser', renderer=renderer, single_package=True)
            assert result['status'] == 'built', result.get('issues', result)
            subprocess.run(['node', TESTS / 'web-input-browser.cjs', dest], cwd=HOME, check=True, timeout=90)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', action='store_true')
    args = parser.parse_args()
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-input-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp), args.browser)
