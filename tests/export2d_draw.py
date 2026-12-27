"""Compile an isolated custom-draw project and compare text metrics with stock Godot."""
from pathlib import Path
import json
import os
import tempfile

from p5_shared import HOME, STOCK, compare, extract, invoke, link, oracle, replay
from distribution import arrange
from emit import compile_js
from packages import font_users
from source import set_temp_root

SEED = """extends SceneTree
func _initialize():
    var label = Label.new()
    FileAccess.open("res://local.woff2", FileAccess.WRITE).store_buffer(label.get_theme_font("font").data)
    label.free()
    var image = Image.create(8, 4, false, Image.FORMAT_RGBA8)
    image.fill(Color.WHITE)
    image.save_png("res://paper.png")
    quit()
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://draw.gd" id="1"]
[ext_resource type="FontFile" path="res://local.woff2" id="2"]
[ext_resource type="Texture2D" path="res://paper.png" id="3"]
[ext_resource type="Script" path="res://caption.gd" id="4"]
[sub_resource type="Resource" id="Caption"]
script = ExtResource("4")
title = "Sun"
[node name="Root" type="Node2D"]
script = ExtResource("1")
font = ExtResource("2")
paper = ExtResource("3")
caption = SubResource("Caption")
"""
SCRIPT = """extends Node2D
@export var font: Font
@export var paper: Texture2D
@export var caption: DrawCaption
var names: Array[String] = []

func _ready():
    names.append(caption.title)

func measure():
    var box := font.get_string_size("Hold", HORIZONTAL_ALIGNMENT_LEFT, -1, 22)
    var dim := paper.get_size()
    return [box.x, box.y, dim.x, dim.y]

func words(text: String, big: int, edge: int) -> void:
    draw_string_outline(font, Vector2(-60, 50), text, HORIZONTAL_ALIGNMENT_CENTER, 120, big, edge, Color.BLACK)
    draw_string(font, Vector2(-60, 50), text, HORIZONTAL_ALIGNMENT_CENTER, 120, big, Color.WHITE)

func _draw():
    draw_set_transform_matrix(Transform2D(0.0, Vector2(3, 5)))
    draw_texture(paper, -paper.get_size() * 0.5)
    draw_set_transform(Vector2.ZERO)
    draw_texture_rect(paper, Rect2(1, 2, 3, 4), false)
    draw_texture_rect_region(paper, Rect2(2, 2, 4, 4), Rect2(0, 0, 4, 4))
    var points := PackedVector2Array([Vector2(0, 0), Vector2(1, 0), Vector2(1, 1)])
    draw_colored_polygon(points, Color.WHITE, points, paper)
    draw_polygon(points, PackedColorArray([Color.RED, Color.GREEN, Color.BLUE]), points, paper)
    draw_line(Vector2.ZERO, Vector2(12, 4), Color.WHITE, 3, true)
    draw_polyline(points, Color.WHITE, 2, true)
    draw_circle(Vector2.ZERO, 4, Color.WHITE, true, -1, true)
    draw_arc(Vector2.ZERO, 10, 0, TAU, 20, Color.WHITE, 3, true)
    draw_rect(Rect2(1, 2, 12, 8), Color.WHITE, false, 3, true)
    words("Hold", 22, 5)
    words("Tap", 16, 3)
    words(names[0], 15, 4)
"""
DRIVER = """extends SceneTree
func _initialize():
    var item = load("res://main.tscn").instantiate()
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(item.measure()))
    item.free()
    quit()
"""
REPLAY = r"""
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
let manager
if(pkg.packageManifest){
  const tables=JSON.parse(readFileSync(process.argv[1],'utf8'))
  manager=new pkg.PackageManager(pkg.packageManifest,{
    async mount(){},release(){},
    async load(key,info){if(info.kind==='data')return tables[key]}
  })
  await manager.start()
}
const game=pkg.createGame(undefined,undefined,undefined,undefined,manager),node=game.tree.current_scene
const items=game.frame(1/60)
assert.equal(items.length,30)
assert.deepEqual(items[0].transform.slice(-2),[3,5])
assert.deepEqual(items[2].texture.source,[0,0,4,4])
assert.deepEqual(items[3].mesh.indices,[0,1,2])
assert.equal(items[3].mesh.texture,node.paper)
assert.equal(items[4].mesh.colors[0].r,1)
assert.equal(items[4].mesh.colors[2].b,1)
assert.ok(items.slice(5,10).every(c=>c.kind==='polygon'&&c.mesh.indices.length))
assert.ok(items.slice(10).every(c=>c.texture.source&&pkg.assets.includes(c.texture.asset)))
assert.notEqual(items[10].texture.asset,items[14].texture.asset)
console.log(JSON.stringify(node.measure()))
"""


def verify(work):
    project = work / 'source'
    project.mkdir()
    cfg = project / 'project.godot'
    cfg.write_text('config_version=5\n', 'utf8')
    (project / 'seed.gd').write_text(SEED, 'utf8')
    invoke(STOCK, project, work / 'profile', ['--script', 'res://seed.gd', '--quit-after', '5'])
    (project / 'seed.gd').unlink()
    cfg.write_text('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n', 'utf8')
    (project / 'caption.gd').write_text('class_name DrawCaption\nextends Resource\n@export var title: String\n', 'utf8')
    (project / 'draw.gd').write_text(SCRIPT, 'utf8')
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    expected = oracle(project, DRIVER)
    raw, events, issues = extract(project)
    assert not issues, issues
    path = 'res://local.woff2'
    for rules in (None, {'version': 1, 'packages': []}):
        ir, files, issues = link(project, raw, events, rules=rules)
        assert not issues, issues
        assert {'custom_paint', 'custom_text', 'lines', 'fonts'} <= {f['id'] for f in ir['features']}
        assert font_users(ir) == {0: [path], 1: [path], 2: [path]}
        fonts = ir['ui']['fonts']
        assert [(f['size'], f['outlineSize']) for f in fonts] == [(15, 4), (16, 3), (22, 5)]
        for i, word in enumerate(('Sun', 'Tap', 'Hold')):
            assert [j for j, f in enumerate(fonts) if '|' + word in f['runs']] == [i]
        assert all(isinstance(files[k], bytes) for k in ir['ui']['images'])
        linked, physical, report = arrange(ir, files, rules, 'module')
        js = compile_js(linked)
        engine = (Path(os.environ.get('GDMINI_DIST', HOME / 'dist')) / 'index.js').resolve()
        module = work / 'script.mjs'
        tables = work / 'tables.json'
        if report:
            assert linked['catalog'][path]['font_tables'] == linked['ui']['font_tables']
            assert 'packages.data(' in js and 'uiFonts[' not in js
            values = {key: json.loads(physical[info['path']]) for key, info in linked['package_manifest']['assets'].items()
                      if info['kind'] == 'data'}
            tables.write_text(json.dumps(values), 'utf8')
            js += '\nexport {PackageManager} from "@gdmini/engine2d"\n'
        module.write_text(js.replace('@gdmini/engine2d', engine.as_uri()), 'utf8')
        compare(replay(module, REPLAY, [tables]), expected, tolerance=.001)
    print('PASS stock measurements', expected, 'custom painting, font atlas sharing and package ownership')


if __name__ == '__main__':
    base = HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='draw-', dir=base) as folder:
        set_temp_root(folder)
        verify(Path(folder))
