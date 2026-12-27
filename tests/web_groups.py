"""SceneTree group calls, flags, notification propagation and script fields."""
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from cli import project_build
from source import toolcheck

SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="Root" type="Node2D"]
script = ExtResource("1")

[node name="Alpha" type="Node2D" parent="." groups=["party"]]
script = ExtResource("1")

[node name="Beta" type="Node2D" parent="Alpha" groups=["party"]]
script = ExtResource("1")

[node name="Gamma" type="Node2D" parent="." groups=["party"]]
script = ExtResource("1")

[node name="Other" type="Node2D" parent="." groups=["other"]]
script = ExtResource("1")
'''

MAIN = '''extends Node2D
var weight := 0
var history := []

func trace_to(target: Array):
    history = target

func mark(tag: String, count: int = 0):
    history.append([name, tag, count, weight, visible])

func _notification(what: int):
    if what >= 9000:
        history.append([name, "notification", what])

func execute():
    var tree := get_tree()
    tree.call_group("party", "trace_to", history)
    tree.call_group("other", "trace_to", history)
    tree.call_group("party", "mark", "forward", 1)
    tree.call_group_flags(SceneTree.GROUP_CALL_REVERSE, "party", "mark", "back", 2)
    tree.set_group("party", "weight", 10)
    tree.set_group_flags(SceneTree.GROUP_CALL_REVERSE, "party", "visible", false)
    propagate_call("mark", ["parent", 3], true)
    tree.call_group("party", "show")
    propagate_call("mark", ["child"])
    tree.notify_group("party", 9001)
    tree.notify_group_flags(SceneTree.GROUP_CALL_REVERSE, "party", 9002)
    propagate_notification(9003)
    notification(9010, true)
    tree.set_group_flags(SceneTree.GROUP_CALL_DEFERRED, "party", "weight", 15)
    tree.call_group_flags(SceneTree.GROUP_CALL_DEFERRED | SceneTree.GROUP_CALL_REVERSE, "party", "mark", "later", 4)
    tree.notify_group_flags(SceneTree.GROUP_CALL_DEFERRED, "other", 9004)
    tree.call_group_flags(SceneTree.GROUP_CALL_UNIQUE | SceneTree.GROUP_CALL_DEFERRED, "party", "mark", "once", 5)
    tree.call_group_flags(SceneTree.GROUP_CALL_UNIQUE | SceneTree.GROUP_CALL_DEFERRED, "party", "mark", "skipped", 6)
    tree.call_group("empty", "mark", "unused")
    mark("end")
'''

PROBE = '''extends SceneTree
func _initialize():
    start.call_deferred()

func start():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    n.execute()
    var rows = [n.history.duplicate(true)]
    await process_frame
    await process_frame
    rows.append(n.history)
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const node=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
let first
// start.call_deferred() runs inside the queue, including calls appended
// during the flush. The next process phase drains unique calls separately.
game.tree.defer(()=>{node.execute();first=node.history.slice()})
if(spatial)game.step(1/60)
else game.frame(1/60)
console.log(JSON.stringify([first,node.history]))
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    expected = oracle(project, PROBE)
    assert len(expected[0]) > 20 and len(expected[1]) == len(expected[0]) + 7
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        rows = replay(dest / 'payload/game.mjs', DRIVER)
        if rows != expected:
            from difflib import ndiff
            print(*ndiff(list(map(str, expected[-1])), list(map(str, rows[-1]))), sep='\n')
        compare(rows, expected, renderer)
        print('PASS', renderer, len(rows[0]), 'immediate +', len(rows[1]) - len(rows[0]), 'deferred group/notification events')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-groups-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
