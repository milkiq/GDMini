"""Godot 4.8 against the exported GDScript UI container scene."""
import os
from tempfile import TemporaryDirectory
from pathlib import Path

from p5_shared import HOME, TESTS, compare, compile_case, oracle, replay

PROJECT = TESTS / 'web_ui_containers'
PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func press(x, y, down):
    var event = InputEventMouseButton.new()
    event.position = Vector2(x, y)
    event.global_position = event.position
    event.button_index = MOUSE_BUTTON_LEFT
    event.button_mask = 1 if down else 0
    event.pressed = down
    root.push_input(event, true)

func run():
    var view = load("res://main.tscn").instantiate()
    root.add_child(view)
    await process_frame
    await process_frame
    var rows = [view.status()]
    press(150, 76, true)
    for x in [188, 211]:
        var move = InputEventMouseMotion.new()
        move.position = Vector2(x, 76)
        move.global_position = move.position
        move.button_mask = 1
        root.push_input(move, true)
        await process_frame
        rows.append(view.status())
    press(211, 76, false)
    for p in [Vector2(62, 226), Vector2(352, 351), Vector2(62, 226)]:
        press(p.x, p.y, true)
        press(p.x, p.y, false)
        await process_frame
        rows.append(view.status())
    for i in range(6):
        view.change_layout(i)
        await process_frame
        await process_frame
        rows.append(view.status())
    view.build_dynamic()
    await process_frame
    rows.append(view.rotate_split())
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()
'''

REPLAY = '''
const game=pkg.createGame()
const view=pkg.entryNode(game.tree.root)
const frame=()=>game.frame(1/60)
const press=(x,y,down)=>game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(x,y),1,down))
frame()
frame()
const rows=[view.status()]
press(150,76,true)
for(const x of [188,211]){
  game.tree.inputEvent(new pkg.InputEventMouseMotion(new pkg.Vector2(x,76),new pkg.Vector2(),1))
  frame()
  rows.push(view.status())
}
press(211,76,false)
for(const [x,y] of [[62,226],[352,351],[62,226]]){
  press(x,y,true)
  press(x,y,false)
  frame()
  rows.push(view.status())
}
for(let i=0;i<6;i++){
  view.change_layout(i)
  frame()
  frame()
  rows.push(view.status())
}
view.build_dynamic()
frame()
rows.push(view.rotate_split())
console.log(JSON.stringify(rows))
'''


def run(work):
    expected = oracle(PROJECT, PROBE)
    module, ir, _, _ = compile_case(PROJECT, work / 'out')
    required = {'ui_split', 'ui_split_touch', 'ui_split_nested', 'ui_foldable',
                'ui_foldable_group', 'ui_reference_rect'}
    assert required <= {f['id'] for f in ir['features']}
    compare(replay(module, REPLAY), expected, tolerance=1e-4)
    print('PASS multi-pane drag, layout changes, foldable panels, group and reference bounds')


if __name__ == '__main__':
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-containers-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
