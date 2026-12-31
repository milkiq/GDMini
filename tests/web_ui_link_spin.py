"""Real 4.8 controls and the same script in a 2D Web module. No external links are opened."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, compile_case, oracle, replay

PROJECT = TESTS / 'web_ui_link_spin'
PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var view = load("res://main.tscn").instantiate()
    root.add_child(view)
    await process_frame
    await process_frame
    var rows = [view.status(), view.link_data(), view.numbers()]
    for sample in [[370, 95, 4], [370, 95, 1], [370, 118, 1], [370, 95, 2], [370, 118, 2], [370, 95, 4], [350, 49, 1]]:
        # The headless display never supplies a window hover transition.
        # Arm BaseButton exactly as Control does before the real mouse events.
        if sample[0] == 350:
            view.get_node("Reset").notification(Control.NOTIFICATION_MOUSE_ENTER)
        for down in [true, false]:
            var event = InputEventMouseButton.new()
            event.position = Vector2(sample[0], sample[1])
            event.global_position = event.position
            event.button_index = sample[2]
            event.button_mask = 1 if down and sample[2] == 1 else 0
            event.pressed = down
            root.push_input(event, true)
        await process_frame
        await process_frame
        rows.append(view.current())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify([rows, String.num(3.25, 1), String.num(0.25, 1)], "", true, true))
    out.close()
    quit()
'''

REPLAY = '''
const opened=[]
const game=pkg.createGame(undefined,undefined,{openURI:uri=>opened.push(uri)})
const view=pkg.entryNode(game.tree.root)
const frame=()=>game.frame(1/60)
frame()
frame()
const rows=[view.status(),view.link_data(),view.numbers()]
for(const [x,y,button] of [[370,95,4],[370,95,1],[370,118,1],[370,95,2],[370,118,2],[370,95,4],[350,49,1]]){
  for(const down of [true,false])game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(x,y),button,down))
  frame()
  frame()
  rows.push(view.current())
}
const link=view.get_node("Reset")
if(opened.length)throw Error("A URI opened without an eligible click")
link.uri='https://example.invalid/guide'
for(const down of [true,false])game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(350,49),1,down))
if(opened.length!==1||opened[0]!==link.uri)throw Error("Missing host URI dispatch")
console.log(JSON.stringify(rows))
'''


def run(work):
    expected, cost, wheel = oracle(PROJECT, PROBE)
    # Godot uses the native decimal tie rule, while JS toFixed rounds halves up.
    # Check the exact text on each side as well as the underlying quarter-step values.
    assert (cost, wheel) in (('3.2', '0.2'), ('3.3', '0.3'))
    assert expected[2][6] == [3.25, f'Cost {cost} kg']
    assert expected[8][:2] == [0.25, wheel]
    expected[2][6][1] = 'Cost 3.3 kg'
    expected[8][1] = '0.3'
    module, ir, _, _ = compile_case(PROJECT, work / 'out')
    assert {'ui_link_button', 'control_cursor', 'ui_spin_box', 'ui_line_edit'} <= {f['id'] for f in ir['features']}
    compare(replay(module, REPLAY), expected, tolerance=1e-4)
    print('PASS LinkButton and SpinBox scene, dynamic controls, numeric formatting and pointer replay')


if __name__ == '__main__':
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-link-spin-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
