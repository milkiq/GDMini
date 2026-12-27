"""Compare tree queries, node identity, hierarchy changes and signal order to Godot."""
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from cli import project_build
from source import toolcheck


MAIN = '''extends Node

var events := []
var lifecycle := []
var replacement_name := ""

func _notification(code: int):
    if code == 10 or code == 13 or code == 27 or code == 2010 or (code >= 14 and code <= 15) or code == 28 or code == 29:
        lifecycle.append(code)

func replacing(next: Node):
    replacement_name = next.name

func replacement() -> Array:
    var old := Node.new()
    old.name = "Old"
    var other := Node.new()
    other.name = "Next"
    var kid := Node.new()
    kid.name = "Kid"
    var sub := Node.new()
    sub.name = "Sub"
    var helper := Node.new()
    helper.name = "Helper"
    add_child(old)
    old.add_child(kid)
    old.add_child(helper, false, Node.INTERNAL_MODE_BACK)
    kid.add_child(sub)
    old.owner = self
    kid.owner = old
    sub.owner = self
    old.set_scene_file_path("probe")
    old.add_to_group("actors")
    old.replacing_by.connect(replacing)
    old.replace_by(other, true)
    var row := [replacement_name, old.is_inside_tree(), old.get_child_count(), old.get_child_count(true),
        other.owner == self, other.is_in_group("actors"), other.get_scene_file_path(),
        other.get_tree_string(), other.get_index(), kid.owner == other, sub.owner == self,
        get_tree().get_first_node_in_group("actors") == other, is_instance_valid(old)]
    old.free()
    remove_child(other)
    other.free()
    process_mode = Node.PROCESS_MODE_DISABLED
    process_mode = Node.PROCESS_MODE_INHERIT
    get_tree().paused = true
    get_tree().paused = false
    row.append(lifecycle.duplicate())
    return row

func added(n: Node):
    events.append(["add", n.name, get_tree().get_node_count()])

func removed(n: Node):
    events.append(["remove", n.name, get_tree().get_node_count()])

func renamed_node(n: Node):
    events.append(["rename", n.name])

func changed():
    events.append(["tree", get_tree().get_node_count()])

func reordered():
    events.append(["order", get_child_count()])

func self_renamed():
    events.append(["self"])

func parent_entry(n: Node):
    events.append(["parent_in", n.name])

func parent_exit(n: Node):
    events.append(["parent_out", n.name])

func check_tree() -> Array:
    var tree := get_tree()
    tree.set_current_scene(self)
    var result := [name, get_name(), get_class(), get_scene_file_path(),
        tree.get_current_scene() == self, tree.get_node_count(), tree.get_frame() >= 0]
    tree.node_added.connect(added)
    tree.node_removed.connect(removed)
    tree.node_renamed.connect(renamed_node)
    tree.tree_changed.connect(changed)
    child_order_changed.connect(reordered)
    child_entered_tree.connect(parent_entry)
    child_exiting_tree.connect(parent_exit)
    var a := Node2D.new()
    a.set_name("First")
    a.renamed.connect(self_renamed)
    var b := Node2D.new()
    var c := Marker2D.new()
    c.name = "Marker"
    a.add_child(c)
    add_child(a)
    add_child(b, true)
    result.append([a.get_class(), b.name, c.get_class(), c.is_greater_than(a), c.is_greater_than(b),
        b.is_greater_than(c), a.is_greater_than(a), b.is_greater_than(self)])
    a.set_process_priority(-3)
    a.set_physics_process_priority(7)
    c.set_scene_file_path("unit")
    result.append([a.process_priority, a.process_physics_priority, a.get_process_priority(),
        a.get_physics_process_priority(), c.scene_file_path, c.get_scene_file_path()])
    a.set_name("New@.:/%")
    b.name = "New_____"
    a.name = a.name
    result.append([a.get_name(), b.get_name(), get_tree_string(), get_tree_string_pretty()])
    a.owner = self
    c.owner = self
    result.append([find_children("*").size(), find_children("", "Node", true, false).size(),
        find_children("N*", "CanvasItem", false, false).size(), find_children("?", "", true, false).size(),
        find_children("Mar*", "Node2D", true, false).size(), find_children("Mar*", "Node2D", false, false).size(),
        find_children("*", "Marker2D").size(), find_children("*", "Unlinked").size()])
    move_child(b, 0)
    result.append([b.is_greater_than(c), get_tree_string_pretty(), tree.get_node_count()])
    remove_child(a)
    result.append([tree.get_node_count(), a.is_inside_tree()])
    a.free()
    tree.queue_delete(b)
    result.append([b.is_queued_for_deletion(), tree.get_node_count()])
    tree.node_added.disconnect(added)
    tree.node_removed.disconnect(removed)
    tree.node_renamed.disconnect(renamed_node)
    tree.tree_changed.disconnect(changed)
    result.append(events.duplicate(true))
    return result
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify([n.check_tree(),n.replacement()]))
    out.close()
    quit()
'''

DRIVER = '''
const spatial=!pkg.entryNode,game=spatial?pkg.createGame({}).startGame():pkg.createGame()
const tree=game.tree,node=spatial?tree.current_scene:pkg.entryNode(tree.root)
const results=[node.check_tree(),node.replacement()]
const before=tree.get_frame()
if(spatial)game.step(1/60)
else game.frame(1/60)
if(tree.get_frame()!==before+1||node.get_child_count()!==0)throw Error("Frame or delete queue")
console.log(JSON.stringify(results))
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    expected = oracle(project, PROBE)
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        rows = replay(dest / 'payload/game.mjs', DRIVER)
        if rows != expected:
            from difflib import ndiff
            print(*ndiff(list(map(str, expected[0][-1])), list(map(str, rows[0][-1]))), sep='\n')
            print('Replacement', rows[1], 'expected', expected[1])
        compare(rows, expected, renderer)
        print('PASS', renderer, len(rows[0])-1, 'queries,', len(rows[0][-1]), 'events,', len(rows[1]), 'replacement, lifetime and ownership checks, frame and queued deletion')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-tree-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
