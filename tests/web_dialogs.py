"""Compare embedded Godot 4.8 dialogs with exported GDScript."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, compile_case, oracle, replay
from registry import Registry
from source import Unsupported

PROJECT = TESTS / 'web_dialogs'
PROBE = """extends SceneTree
func _initialize():
    run.call_deferred()

func click(p):
    for down in [true, false]:
        var event = InputEventMouseButton.new()
        event.position = Vector2(p[0], p[1])
        event.global_position = event.position
        event.button_index = MOUSE_BUTTON_LEFT
        event.button_mask = 1 if down else 0
        event.pressed = down
        root.push_input(event, true)

func escape():
    var event = InputEventKey.new()
    event.keycode = KEY_ESCAPE
    event.pressed = true
    root.push_input(event, true)

func run():
    root.gui_embed_subwindows = true
    root.size = Vector2i(640, 360)
    var view = load("res://main.tscn").instantiate()
    root.add_child(view)
    await process_frame
    await process_frame
    var rows = [view.state()]
    click([50, 40])
    await process_frame
    rows.append(view.state())
    click([50, 40])
    click(view.point(2))
    rows.append(view.state())
    view.change(0)
    escape()
    await process_frame
    click(view.point(0))
    rows.append(view.state())
    view.change(1)
    await process_frame
    await process_frame
    click(view.point(0))
    rows.append(view.state())
    click(view.point(1))
    rows.append(view.state())
    await process_frame
    rows.append(view.state())
    view.change(2)
    await process_frame
    rows.append(view.state())
    escape()
    rows.append(view.state())
    await process_frame
    rows.append(view.state())
    view.change(3)
    await process_frame
    rows.append(view.state())
    click(view.point(0))
    rows.append(view.state())
    rows.append(view.dynamic())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
"""

REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),view=pkg.entryNode(game.tree.root)
const frame=()=>game.frame(1/60)
const click=([x,y])=>{
  for(const down of [true,false])
    game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(x,y),1,down))
}
const escape=()=>game.tree.inputEvent(new pkg.InputEventKey(0,4194305,true))
frame()
const hidden=frame()
const rows=[view.state()]
click([50,40])
const shown=frame()
assert.ok(shown.length>hidden.length)
assert.ok(shown.some(c=>c.clip?.join(',')==='180,100,280,160'))
rows.push(view.state())
click([50,40])
click(view.point(2))
rows.push(view.state())
view.change(0)
escape()
frame()
click(view.point(0))
rows.push(view.state())
view.change(1)
frame()
frame()
click(view.point(0))
rows.push(view.state())
click(view.point(1))
rows.push(view.state())
frame()
rows.push(view.state())
view.change(2)
frame()
rows.push(view.state())
escape()
rows.push(view.state())
frame()
rows.push(view.state())
view.change(3)
frame()
rows.push(view.state())
click(view.point(0))
rows.push(view.state())
rows.push(view.dynamic())
console.log(JSON.stringify(rows))
"""


def check_window_receivers():
    # ClassDB puts shared popup members and dialog-only members on Window.
    # Check both branches of the inheritance walk and keep the host restricted.
    reg = Registry()
    for name in ('visible', 'popup', 'show', 'popup_centered', 'visibility_changed',
                 'title', 'set_title', 'close_requested', 'popup_centered_clamped'):
        shared = name in ('visible', 'popup', 'show', 'popup_centered', 'visibility_changed')
        for target in ('AcceptDialog', 'ConfirmationDialog', 'PopupMenu', 'Window'):
            allowed = target in ('AcceptDialog', 'ConfirmationDialog') or (shared and target == 'PopupMenu')
            try:
                reg.check_popup_receiver('Window', name, target, 'dialog fixture')
            except Unsupported as exc:
                assert not allowed and exc.issue['code'] == 'RECEIVER', exc.issue
            else:
                assert allowed, (target, name)


def run(work):
    check_window_receivers()
    expected = oracle(PROJECT, PROBE)
    module, ir, _, _ = compile_case(PROJECT, work / 'out')
    features = {f['id'] for f in ir['features']}
    assert {'viewports', 'gui_focus', 'ui_dialog', 'ui_label', 'ui_button'} <= features
    assert 'ui_close_dialog' in ir['actions']
    assert not {'ui_popup_menu', 'ui_option', 'subviewports'} & features
    compare(replay(module, REPLAY), expected, tolerance=1e-4)
    print('PASS embedded dialogs, focus, modal input, custom actions, cancel timing and button layout')


if __name__ == '__main__':
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='dialogs-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
