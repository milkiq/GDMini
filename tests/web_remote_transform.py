"""Replay actual RemoteTransform scenes and GDScript against stock Godot."""
from pathlib import Path
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, compare, oracle, replay
from cli import project_build
from source import toolcheck


SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
'''

PROBE = '''extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var instance = load("res://main.tscn").instantiate()
    root.add_child(instance)
    await process_frame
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
for(let i=0;i<2;i++)spatial?game.step(1/60):game.frame(1/60)
console.log(JSON.stringify(root.exercise()))
'''


def branch(d):
    def vector(x):
        return f'Vector2({x},{2*x})' if d == 2 else f'Vector3({x},{2*x},{-3*x})'

    def position(x):
        if d == 2:
            return 'position = ' + vector(x)
        return f'transform = Transform3D(1,0,0,0,1,0,0,0,1,{x},{2*x},{-3*x})'

    scene = f'''
[node name="Left{d}" type="Node{d}D" parent="."]
{position(10)}
[node name="Source" type="RemoteTransform{d}D" parent="Left{d}"]
{position(1)}
remote_path = NodePath("../../Right{d}/Target")
update_scale = false
[node name="Right{d}" type="Node{d}D" parent="."]
{position(3)}
[node name="Target" type="Node{d}D" parent="Right{d}"]
{position(50)}
'''
    matrix = ('[t.x.x, t.x.y, t.y.x, t.y.y, t.origin.x, t.origin.y]' if d == 2 else
              '''[t.basis.x.x, t.basis.x.y, t.basis.x.z, t.basis.y.x, t.basis.y.y,
        t.basis.y.z, t.basis.z.x, t.basis.z.y, t.basis.z.z, t.origin.x, t.origin.y, t.origin.z]''')
    if d == 2:
        source = 'Transform2D(Vector2(-3,-4),Vector2(-6,2),Vector2(1,2))'
        target = 'Transform2D(Vector2(2,-3),Vector2(4,1),Vector2(50,100))'
    else:
        source = 'Transform3D(Basis(Vector3(-3,-4,0),Vector3(-6,2,1),Vector3(1,0,2)),Vector3(1,2,-3))'
        target = 'Transform3D(Basis(Vector3(2,-3,0),Vector3(4,1,2),Vector3(1,0,3)),Vector3(50,100,-150))'
    script = f'''
func matrix{d}(t: Transform{d}D) -> Array:
    return {matrix}

func probe{d}() -> Array:
    var a: Node{d}D = $Left{d}
    var b: Node{d}D = $Right{d}
    var source: RemoteTransform{d}D = $Left{d}/Source
    var target: Node{d}D = $Right{d}/Target
    var rows := [[source.get_class(), str(source.get_remote_node()), source.get_use_global_coordinates(),
        source.get_update_position(), source.get_update_rotation(), source.get_update_scale(),
        source.is_transform_notification_enabled(), source.is_local_transform_notification_enabled(),
        target.position.x]]
    source.position = {vector(2)}
    rows.append(target.position.x)
    source.force_update_transform()
    rows.append(target.position.x)
    a.position = {vector(20)}
    source.force_update_transform()
    rows.append(target.position.x)
    source.set_use_global_coordinates(false)
    rows.append(target.position.x)
    source.position = {vector(3)}
    rows.append(target.position.x)
    source.remote_path = ^""
    for mask in range(8):
        source.set_update_position((mask & 1) != 0)
        source.set_update_rotation((mask & 2) != 0)
        source.set_update_scale((mask & 4) != 0)
        source.transform = {source}
        target.transform = {target}
        source.set_remote_node(^"../../Right{d}/Target")
        rows.append(matrix{d}(target.transform))
        source.remote_path = ^""

    var link := RemoteTransform{d}D.new()
    link.use_global_coordinates = false
    link.remote_path = ^"../../Right{d}/Late"
    a.add_child(link)
    var late := Node{d}D.new()
    late.name = "Late"
    late.position = {vector(90)}
    b.add_child(late)
    link.position = {vector(4)}
    link.force_update_cache()
    rows.append(late.position.x)
    link.position = {vector(5)}
    rows.append(late.position.x)
    b.remove_child(late)
    link.position = {vector(6)}
    rows.append(late.position.x)
    late.name = "Renamed"
    b.add_child(late)
    link.position = {vector(7)}
    rows.append(late.position.x)
    link.remote_path = ^".."
    link.position = {vector(8)}
    rows.append(a.position.x)
    link.remote_path = ^"../../Right{d}/Renamed"
    get_tree().physics_interpolation = true
    late.position = {vector(99)}
    link.reset_physics_interpolation()
    rows.append(late.position.x)
    get_tree().physics_interpolation = false
    link.free()
    late.free()
    return rows
'''
    return scene, script


def fixture(path, dimensions):
    path.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', path)
    scene, script = SCENE, 'extends Node\n'
    for dimension in dimensions:
        nodes, methods = branch(dimension)
        scene += nodes
        script += methods
    script += '\nfunc exercise() -> Array:\n    return [' + ','.join(f'probe{d}()' for d in dimensions) + ']\n'
    (path / 'main.tscn').write_text(scene, 'utf8')
    (path / 'main.gd').write_text(script, 'utf8')


def run(work):
    for label, renderer, dimensions in [('canvas', 'webgl2', [2]), ('mixed', 'webgl3d', [2, 3]),
                                        ('space', 'webgl3d', [3]), ('plain', 'webgl3d', [])]:
        project, dest = work / (label + '-game'), work / label
        fixture(project, dimensions)
        expected = oracle(project, PROBE) if dimensions else []
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        modules = set(result['modules'])
        for d in (2, 3):
            module = f'dist/spatial/remote-{d}d.js' if renderer == 'webgl3d' else f'dist/remote-transform-{d}d.js'
            assert (module in modules) == (d in dimensions), (label, module)
            assert (f'remote_transform_{d}d' in result['features']) == (d in dimensions), result['features']
        assert ('dist/remote-transform.js' in modules) == bool(dimensions), label
        assert ('dist/spatial/remote-events.js' in modules) == (renderer == 'webgl3d' and bool(dimensions)), label
        rows = replay(dest / 'payload/game.mjs', DRIVER)
        compare(rows, expected, label, tolerance=0.00003)
        for row in rows:
            assert row[0][-1] == 8 and row[1:6] == [8, 9, 19, 2, 3], row
            assert row[-6:] == [90, 5, 5, 7, 20, 8], row
        print('PASS', label, len(rows), 'remote transform scenes, masks, cache, notifications and module selection')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-remote-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
