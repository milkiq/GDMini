"""Compare directory cursors and temporary handles in both module exports to Godot 4.8."""
import json
import os
import tempfile
from pathlib import Path

from p5_shared import HOME, STOCK, compare, invoke, replay
from cli import project_build
from source import toolcheck


SCRIPT = '''extends Node

func directories() -> Array:
    var root := "user://catalog"
    DirAccess.make_dir_recursive_absolute(root)
    var d := DirAccess.open(root)
    d.make_dir("Zoo")
    d.make_dir("stage10")
    d.make_dir("stage2")
    d.make_dir("archive")
    var f := FileAccess.open("user://catalog/Z.bin", FileAccess.WRITE)
    f.store_string("data")
    f.close()
    d.copy(root + "/Z.bin", root + "/A.txt")
    d.copy(root + "/Z.bin", root + "/a2.txt")
    d.copy(root + "/Z.bin", root + "/a10.txt")
    var result := [d.include_hidden, d.include_navigational, d.get_files(), d.get_directories()]
    d.set_include_hidden(true)
    d.include_navigational = true
    result.append([d.get_include_hidden(), d.get_include_navigational(), d.get_directories()])
    var names := PackedStringArray()
    var folders := PackedStringArray()
    d.list_dir_begin()
    var item := d.get_next()
    while item != "":
        if d.current_is_dir():
            folders.append(item)
        else:
            names.append(item)
        item = d.get_next()
    d.list_dir_end()
    names.sort()
    folders.sort()
    result.append([names, folders, d.get_next()])
    d.include_hidden = false
    d.set_include_navigational(false)
    result.append([d.get_include_hidden(), d.get_include_navigational(),
        DirAccess.get_files_at(root), DirAccess.get_directories_at(root)])
    return result

func identities(prefix: String) -> Array:
    var root := "user://catalog"
    var d := DirAccess.open(root)
    return [[d.is_equivalent(prefix + ".", root), d.is_equivalent(prefix + "stage2", prefix + "./stage2"),
        d.is_equivalent(prefix + "archive/../Z.bin", root + "/Z.bin"),
        d.is_equivalent(prefix + "stage2", prefix + "stage10"),
        d.is_equivalent(prefix + "missing", prefix + "missing"),
        d.is_equivalent(prefix + "missing", prefix + "./missing"),
        d.is_equivalent(root, "res://catalog"), d.is_equivalent(prefix + "..", "user://")],
        [d.is_case_sensitive(root), d.is_equivalent(prefix + "Zoo", prefix + "zoo")]]

func scratch() -> Array:
    var f := FileAccess.create_temp(FileAccess.WRITE_READ, "probe", ".dat")
    if f == null:
        return []
    var path := f.get_path()
    var alias := f
    var result := [FileAccess.get_open_error(), f.is_open(), path.ends_with(".dat"), FileAccess.file_exists(path)]
    f.store_string("sample")
    f.seek(0)
    result.append(f.get_as_text())
    f.close()
    result.append([f.is_open(), f.get_path() == path, FileAccess.file_exists(path), FileAccess.get_file_as_string(path)])
    f = null
    result.append(FileAccess.file_exists(path))
    alias = null
    result.append(FileAccess.file_exists(path))
    var d := DirAccess.create_temp("cache")
    if d == null:
        return []
    var folder := d.get_current_dir()
    d.make_dir("payload")
    d.change_dir("payload")
    var sub := d.get_current_dir()
    var child := FileAccess.open(sub.path_join("child.txt"), FileAccess.WRITE)
    child.store_string("nested")
    child.close()
    result.append([DirAccess.get_open_error(), DirAccess.dir_exists_absolute(folder),
        DirAccess.dir_exists_absolute(sub), d.get_files()])
    d = null
    result.append([DirAccess.dir_exists_absolute(folder), DirAccess.dir_exists_absolute(sub)])
    return result

func release_block() -> bool:
    var path := ""
    if DirAccess.dir_exists_absolute("user://catalog"):
        var folder := DirAccess.create_temp("inner")
        path = folder.get_current_dir()
    return DirAccess.dir_exists_absolute(path)

func keep() -> Array:
    var f := FileAccess.create_temp(FileAccess.WRITE, "keep", "txt", true)
    var path := f.get_path_absolute()
    f.store_string("saved")
    f.close()
    f = null
    var d := DirAccess.create_temp("saved", true)
    var folder := d.get_current_dir()
    d = null
    return [FileAccess.file_exists(path), FileAccess.get_file_as_string(path),
        DirAccess.dir_exists_absolute(folder), DirAccess.remove_absolute(path), DirAccess.remove_absolute(folder)]

func local_folder() -> String:
    var folder := DirAccess.create_temp()
    return folder.get_current_dir()

func local_file() -> String:
    var file := FileAccess.create_temp(FileAccess.READ)
    return file.get_path()

func exists(path: String) -> bool:
    var root := DirAccess.open("user://")
    return root.file_exists(path) or root.dir_exists(path)
'''

PROBE = '''extends SceneTree
func _initialize():
    var n = load("res://main.tscn").instantiate()
    # Native is_equivalent can resolve relative paths outside the open directory.
    var rows = [n.directories(), n.identities("user://catalog/"), n.scratch(), n.keep(),
        n.exists(n.local_folder()), n.exists(n.local_file()), n.release_block()]
    var out = FileAccess.open("res://probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    n.free()
    quit()
'''

REPLAY = '''
import assert from 'node:assert/strict'
import {saveStorage} from './hosts/storage.mjs'
const spatial=process.argv[1]==='webgl3d'
const records=new Map()
const sdk={getStorageSync:k=>records.get(k)??'',setStorageSync:(k,v)=>records.set(k,v),
  removeStorageSync:k=>records.delete(k),getStorageInfoSync:()=>({keys:[...records.keys()]})}
const host={storage:saveStorage(sdk,spatial)}
const game=spatial?pkg.createGame(host).startGame():pkg.createGame(undefined,undefined,host)
const n=spatial?game.tree.current_scene:pkg.entryNode(game.tree.root)
const files=n.directories(), baseline=[...records]
const identities=n.identities('')
assert.deepEqual(identities,n.identities('user://catalog/'))
const scratch=n.scratch(), kept=n.keep()
assert.deepEqual([...records],baseline)
const folder=n.local_folder(), file=n.local_file()
assert.ok(folder.startsWith('user://')&&file.startsWith('user://'))
const rows=[files,identities,scratch,kept,n.exists(folder),n.exists(file),n.release_block()]
assert.deepEqual([...records],baseline)
console.log(JSON.stringify(rows))
'''


def fixture(work):
    project = work / 'project'
    project.mkdir()
    (project / 'project.godot').write_text('''config_version=5
[application]
config/name="GDMini Directory Probe"
run/main_scene="res://main.tscn"
[rendering]
renderer/rendering_method="gl_compatibility"
''', 'utf8')
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
''', 'utf8')
    (project / 'main.gd').write_text(SCRIPT, 'utf8')
    return project


def observe(work, project):
    # Keep the stock executable's OS temp files and app data in its own profile.
    root = work / 'stock'
    root.mkdir()
    for name in ('project.godot', 'main.tscn', 'main.gd'):
        (root / name).write_bytes((project / name).read_bytes())
    (root / '__probe.gd').write_text(PROBE, 'utf8')
    profile = work / 'profile'
    env = {name: str(profile) for name in ('TEMP', 'TMP', 'TMPDIR', 'HOME', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME')}
    invoke(STOCK, root, profile, ['--script', 'res://__probe.gd', '--quit-after', '32'], env)
    return json.loads((root / 'probe.json').read_text('utf8'))


def compare_directories(actual, expected):
    # Godot uses the host filesystem's case policy. Virtual keys always match exactly.
    sensitive, same = expected[1][1]
    assert sensitive != same
    compare(actual[1], [expected[1][0], [True, False]])
    compare(actual[0], expected[0])
    compare(actual[2:], expected[2:])


def run(work):
    project = fixture(work)
    expected = observe(work, project)
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert {'directory_options', 'temp_files'} <= set(result['features'])
        compare_directories(replay(dest / 'payload/game.mjs', REPLAY, [renderer]), expected)
        print('PASS', renderer, 'Godot 4.8 directory options, equivalence and temporary lifetimes')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-directories-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
