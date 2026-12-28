"""Typed collections and deep subresource identity, stock vs both module targets."""
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from web_values import PROBE, DRIVER
from cli import project_build
from source import toolcheck

ITEM = '''class_name WebItem
extends Resource

signal amount_changed(amount: int)

@export var amount: int = 4
@export var inventory: Array = []
var counter: int = 1

func deep() -> WebItem:
    return duplicate(true)

func shallow() -> WebItem:
    return duplicate(false)

func by_mode(mode: int) -> WebItem:
    return duplicate_deep(mode)
'''

MAIN = '''extends Node

var profile: WebItem
var stats := {"hp":12, "gauge":Vector2(4,7)}
var bounds := Rect2(1,2,3,4)

func paths() -> Array:
    profile = WebItem.new()
    profile.amount = 9
    var before = get_indexed("profile:amount")
    set_indexed("profile:amount", 14)
    set_indexed("stats:hp",25)
    set_indexed("stats:bonus",33)
    set_indexed("stats:gauge:x",10.0)
    set_indexed("bounds:size:y",17.0)
    var box := Node2D.new()
    box.name = "Avatar"
    add_child(box)
    box.position = Vector2(7,8)
    box.set_indexed("position:x",13.0)
    box.set_indexed("modulate:a",0.25)
    box.set_indexed("modulate:r8",73)
    box.set_indexed("modulate:v",0.5)
    var result := [before, profile.amount, stats.hp, stats.gauge, bounds, box.position,
        box.get_indexed("position:y"),box.get_indexed("modulate:a"),get_indexed("profile:amount"),
        has_node_and_resource("Avatar"),has_node_and_resource(":profile:amount"),
        has_node_and_resource("Absent"),has_node_and_resource("Avatar:bad_property")]
    result.append([stats.bonus,get_indexed("stats:bonus:"),box.get_indexed(":position:x:"),
        box.get_indexed("modulate:r8"),box.get_indexed("modulate:g8"),box.get_indexed("modulate:v"),
        get_node_or_null("Avatar:position:x")==box,get_node(":name")==self])
    for path in [".", ":name", ".:profile", ".:profile:amount", ".:profile:bad_property", "Avatar:position:x", "Absent:position"]:
        var parts := get_node_and_resource(path)
        result.append([parts[0]==self,parts[0]==box,parts[1]==profile,str(parts[2])])
    box.free()
    return result

const START := preload("res://actors/one.tscn")
const OTHER := preload("res://actors/more/two.tscn")

func metadata() -> Array:
    var item := WebItem.new()
    var source: Script = item.get_script()
    item.set_name("A")
    var names := ResourceLoader.list_directory("res://actors")
    names.sort()
    var deps := ResourceLoader.get_dependencies("res://main.tscn")
    return [item.resource_name,item.is_built_in(),item.get_path(),source.get_path(),source.is_built_in(),
        source.is_tool(),source.is_abstract(),source.get_base_script() == null,source.can_instantiate(),
        source.has_script_signal("amount_changed"),source.has_script_signal("changed"),source.has_script_method("deep"),
        source.has_script_method("to_string"),source.has_script_method("missing"),source.instance_has(item),
        source.instance_has(self),START.can_instantiate(),START.is_built_in(),START.get_path(),OTHER.can_instantiate(),
        ResourceLoader.has_cached(START.resource_path),ResourceLoader.get_cached_ref(START.resource_path) == START,
        ResourceLoader.get_cached_ref("res://nothing.tscn") == null,ResourceLoader.get_resource_type(START.resource_path),
        ResourceLoader.get_resource_type("res://missing.tres"),ResourceLoader.get_resource_type("res://item.gd"),
        names,typeof(names),typeof(deps),deps]

func run_case(mode: int) -> Array:
    var item := WebItem.new()
    item.resource_name = "Inventory"
    item.amount = 12
    item.counter = 9
    item.inventory.append([42])
    var data: Array[WebItem] = [item,item]
    var cache: Dictionary[WebItem, WebItem] = { item:item }
    var empty: Array[Node] = []
    var a := data.duplicate_deep(mode)
    var d := cache.duplicate_deep(mode)
    var first: WebItem = a[0]
    var second: WebItem = a[1]
    var k: WebItem = d.keys()[0]
    var v: WebItem = d.values()[0]
    var shallow := item.shallow()
    var deep := item.deep()
    var root := item.by_mode(mode)
    var arr := [[1,2]]
    var repeated := [arr,arr].duplicate_deep()
    var results := [data.get_typed_builtin(), data.get_typed_class_name(), data.get_typed_script() == WebItem,
        cache.get_typed_key_class_name(),cache.get_typed_value_class_name(),
        cache.get_typed_key_script() == WebItem, cache.get_typed_value_script() == WebItem, empty.get_typed_script() == null,
        a.get_typed_script() == WebItem,d.get_typed_key_script() == WebItem,
        item == first, first == second, first.amount, first.counter, first.get_script() == WebItem,
        is_same(first.inventory,item.inventory),is_same(first.inventory[0],item.inventory[0]),
        item == k, item == v, k == v, d.has(k),
        is_same(shallow.inventory,item.inventory),is_same(deep.inventory,item.inventory),
        is_same(root.inventory,item.inventory),is_same(root.inventory[0],item.inventory[0]), root == item, shallow.counter, deep.counter, root.counter,
        is_same(repeated[0],repeated[1]),is_same(repeated[0],arr),
        first.get_name(),root.resource_name,shallow.get_name(),deep.resource_name]
    first.amount = 25
    first.inventory.append([8])
    results.append([item.amount,second.amount,item.inventory.size(),second.inventory.size()])
    return results
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    (project / 'item.gd').write_text(ITEM, 'utf8')
    (project / 'actors/more').mkdir(parents=True)
    for path in ['actors/one.tscn', 'actors/more/two.tscn']:
        (project / path).write_text('[gd_scene format=3]\n[node name="Token" type="Node"]\n', 'utf8')
    calls = '[["paths",[]],["metadata",[]],["run_case",[0]],["run_case",[1]],["run_case",[2]]]'
    expected = oracle(project, PROBE.replace('CALLS',calls))
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        rows = replay(dest / 'payload/game.mjs', DRIVER.replace('CALLS',calls))
        if rows != expected:
            for i, (got, want) in enumerate(zip(rows, expected, strict=True)):
                print(renderer, i, [(k,x,y) for k,(x,y) in enumerate(zip(got,want,strict=True)) if x != y])
        compare(rows, expected, renderer)
        print('PASS', renderer, sum(map(len, rows)), 'typed script, resource and nested collection checks')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-resources-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
