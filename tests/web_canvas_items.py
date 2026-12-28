"""Small stock Godot / module differential for CanvasItem notifications and repeat modes."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import tempfile

from p5_shared import HOME, TESTS, STOCK, build_payload, compare, extract, invoke, link, replay, save, stage
from registry import Registry
from source import PIN, Unsupported, set_temp_root, toolcheck

PROJECT = """config_version=5
[application]
config/name="Canvas item probes"
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=96
window/size/viewport_height=64
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
textures/canvas_textures/default_texture_filter=0
textures/canvas_textures/default_texture_repeat=1
environment/defaults/default_clear_color=Color(0,0,0,1)
"""

SEED = """extends SceneTree
func _initialize():
    var image = Image.create(3,2,false,Image.FORMAT_RGBA8)
    var colors = [Color.RED, Color.GREEN, Color.BLUE, Color.CYAN, Color.MAGENTA, Color.YELLOW]
    for i in 6:
        image.set_pixel(i % 3, i / 3, colors[i])
    image.save_png("res://tile.png")
    quit()
"""

WATCH = """extends Node2D
var events := []
var read_world := false

func _notification(what: int):
    if what == NOTIFICATION_LOCAL_TRANSFORM_CHANGED or what == NOTIFICATION_TRANSFORM_CHANGED:
        var world := -1
        if read_world:
            world = int(global_position.x)
        events.append([name, what, int(position.x), world])
"""

CONTROL = """extends Control
var events := []

func _notification(what: int):
    if what == NOTIFICATION_LOCAL_TRANSFORM_CHANGED or what == NOTIFICATION_TRANSFORM_CHANGED or what == NOTIFICATION_RESIZED:
        events.append([what, int(position.x), int(size.x)])

func watch():
    item_rect_changed.connect(record_rect)
    resized.connect(record_size)
    set_notify_local_transform(true)
    set_notify_transform(true)
    force_update_transform()
    position = Vector2(3, 0)
    size = Vector2(6, 4)
    size = Vector2(6, 4)
    position = Vector2(3, 0)
    rotation = 0.1
    pivot_offset = Vector2(1, 2)
    force_update_transform()

func record_rect():
    events.append(["rect", int(position.x), int(size.x)])

func record_size():
    events.append(["size", int(position.x), int(size.x)])
"""

MAIN = """extends Node2D
@export var tile: Texture2D
var rects := []
var draws := []

func prepare():
    var a: Node2D = $A
    var b: Node2D = $A/B
    var view := get_viewport()
    var flags := [a.is_local_transform_notification_enabled(), a.is_transform_notification_enabled(),
        get_texture_repeat(), view.get_default_canvas_item_texture_repeat()]
    a.force_update_transform()
    b.force_update_transform()
    a.set_notify_local_transform(true)
    b.set_notify_local_transform(true)
    a.set_notify_transform(true)
    b.set_notify_transform(true)
    flags.append(a.is_transform_notification_enabled())
    flags.append(b.is_local_transform_notification_enabled())
    a.position = Vector2(2, 3)
    a.position = Vector2(2, 3)
    a.transform = Transform2D(0, Vector2(4, 3))
    a.force_update_transform()
    a.force_update_transform()
    b.force_update_transform()
    a.position = Vector2(5, 3)
    a.force_update_transform()
    b.force_update_transform()
    flags.append(int(b.global_position.x))
    a.position = Vector2(6, 3)
    b.set_notify_transform(false)
    b.force_update_transform()
    a.force_update_transform()
    b.set_notify_transform(true)
    return flags

func enqueue():
    var a: Node2D = $A
    a.position = Vector2(8, 3)
    a.position = Vector2(9, 3)

func isolate():
    var a: Node2D = $A
    var b: Node2D = $A/B
    b.top_level = true
    b.force_update_transform()
    a.position = Vector2(11, 0)
    a.force_update_transform()
    b.force_update_transform()
    b.top_level = false
    b.force_update_transform()
    a.position = Vector2(10, 0)
    a.remove_child(b)
    a.add_child(b)
    b.force_update_transform()
    a.force_update_transform()

func sprite_signals():
    var sprite: Sprite2D = $Quiet
    sprite.item_rect_changed.connect(record_rect)
    sprite.texture_changed.connect(record_texture)
    sprite.frame_changed.connect(record_frame)
    sprite.texture = tile
    sprite.texture = tile
    sprite.centered = false
    sprite.centered = false
    sprite.offset = Vector2(1, 1)
    sprite.flip_h = true
    sprite.hframes = 3
    sprite.frame = 1
    sprite.vframes = 2
    sprite.region_rect = Rect2(0, 0, 3, 2)
    sprite.region_enabled = true
    sprite.region_rect = Rect2(0, 0, 3, 1)
    sprite.region_rect = Rect2(0, 0, 3, 1)
    return rects

func record_rect():
    rects.append("rect")

func record_frame():
    rects.append("frame")

func record_texture():
    rects.append("texture")

func hit_test():
    var image := Image.create(3,1,false,Image.FORMAT_RGBA8)
    image.fill(Color.TRANSPARENT)
    image.set_pixel(0, 0, Color.RED)
    var sprite: Sprite2D = $Hit
    sprite.texture = ImageTexture.create_from_image(image)
    var rows := []
    for mode in [1, 2, 3]:
        sprite.texture_repeat = mode
        var hits := []
        for i in 12:
            if sprite.is_pixel_opaque(Vector2(i+0.5, 0.5)):
                hits.append(i)
        rows.append(hits)
    return rows

func change():
    var group: Node2D = $Group
    group.set_texture_repeat(CanvasItem.TEXTURE_REPEAT_MIRROR)
    set_texture_repeat(CanvasItem.TEXTURE_REPEAT_ENABLED)
    get_viewport().set_default_canvas_item_texture_repeat(Viewport.DEFAULT_CANVAS_ITEM_TEXTURE_REPEAT_MIRROR)
    return [group.get_texture_repeat(), texture_repeat, get_viewport().canvas_item_default_texture_repeat]

func _notification(what: int):
    if what == NOTIFICATION_DRAW:
        draws.append(what)

func _draw():
    draws.append(1)
    draw_texture_rect_region(tile, Rect2(4,28,12,2), Rect2(-1,0,12,2))
    draw_texture_rect(tile, Rect2(4,32,12,2), true)
    var points = PackedVector2Array([Vector2(4,36),Vector2(16,36),Vector2(16,38),Vector2(4,38)])
    var uv = PackedVector2Array([Vector2(0,0),Vector2(4,0),Vector2(4,1),Vector2(0,1)])
    draw_colored_polygon(points, Color.WHITE, uv, tile)
    draw_texture_rect_region(tile, Rect2(4,40,12,6), Rect2(0,-2,12,6))
    draw_set_transform(Vector2(2, 1))
    var style := StyleBoxFlat.new()
    style.bg_color = Color.CYAN
    style.border_color = Color.MAGENTA
    style.set_border_width_all(1)
    style.anti_aliasing = false
    draw_style_box(style, Rect2(2,55,12,4))
    style.bg_color = Color.RED
    draw_style_box(StyleBoxEmpty.new(), Rect2(2,55,12,4))
"""

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="Script" path="res://watch.gd" id="2"]
[ext_resource type="Script" path="res://control.gd" id="3"]
[ext_resource type="Texture2D" path="res://tile.png" id="4"]
[sub_resource type="CanvasTexture" id="Map"]
diffuse_texture = ExtResource("4")
texture_repeat = 3
[node name="Root" type="Node2D"]
texture_repeat = 3
script = ExtResource("1")
tile = ExtResource("4")
[node name="A" type="Node2D" parent="."]
script = ExtResource("2")
[node name="B" type="Node2D" parent="A"]
position = Vector2(1,0)
script = ExtResource("2")
[node name="C" type="Control" parent="."]
script = ExtResource("3")
[node name="Quiet" type="Sprite2D" parent="."]
visible = false
[node name="Hit" type="Sprite2D" parent="."]
visible = false
centered = false
region_enabled = true
region_rect = Rect2(-3,0,12,1)
[node name="Group" type="Node2D" parent="."]
texture_repeat = 2
[node name="Tile" type="TextureRect" parent="."]
offset_left = 4.0
offset_top = 24.0
offset_right = 16.0
offset_bottom = 26.0
texture = ExtResource("4")
stretch_mode = 1
[node name="Linear" type="Sprite2D" parent="Group"]
position = Vector2(4,52)
centered = false
scale = Vector2(2,1)
texture_filter = 2
texture = ExtResource("4")
region_enabled = true
region_rect = Rect2(0,0,6,2)
"""
for name, parent, y, props in [
        ('Inherited', 'Group', 4, ''), ('Mirror', '.', 8, ''),
        ('Clamp', '.', 12, 'texture_repeat = 1'), ('Top', '.', 16, 'top_level = true'),
        ('Map', 'Group', 20, ''), ('Flip', 'Group', 48, 'flip_h = true')]:
    resource = 'SubResource("Map")' if name == 'Map' else 'ExtResource("4")'
    SCENE += f"""[node name="{name}" type="Sprite2D" parent="{parent}"]
position = Vector2(4,{y})
centered = false
texture = {resource}
region_enabled = true
region_rect = Rect2(-1,0,12,2)
{props}
"""

DRIVER = """extends SceneTree
func _initialize(): run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    current_scene = scene
    var a = scene.get_node("A")
    var b = scene.get_node("A/B")
    var c = scene.get_node("C")
    b.events = a.events
    var result = {"flags": scene.prepare(), "sprite": scene.sprite_signals(), "hits": scene.hit_test()}
    c.watch()
    result.control = c.events
    a.read_world = true
    b.read_world = true
    scene.enqueue()
    result.before = a.events.duplicate()
    await process_frame
    await process_frame
    result.after = a.events.duplicate()
    scene.isolate()
    result.final = a.events
    result.draws = scene.draws.duplicate()
    if DisplayServer.get_name() != "headless":
        await RenderingServer.frame_post_draw
        var image = root.get_texture().get_image()
        result.pixels = []
        for y in [4,8,12,16,20,24,28,32,36,40,41,42,43,44,45,48,52,56,57,59]:
            var row = []
            for x in range(4,16):
                row.append(image.get_pixel(x,y).to_html(false))
            result.pixels.append(row)
    result.change = scene.change()
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(result))
    quit()
"""

REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const a=scene.get_node('A'),b=scene.get_node('A/B'),c=scene.get_node('C')
b.events=a.events
const result={flags:scene.prepare(),sprite:scene.sprite_signals(),hits:scene.hit_test()}
c.watch()
result.control=c.events
a.read_world=b.read_world=true
scene.enqueue()
result.before=a.events.slice()
game.frame(1/60)
const commands=game.frame(1/60)
result.after=a.events.slice()
scene.isolate()
result.final=a.events
result.draws=scene.draws.slice()
const modes=items=>Object.fromEntries(items.filter(i=>i.kind==='image').map(i=>[i.transform[5]+i.offset.y,i.repeat??1]))
assert.deepEqual(modes(commands),{4:2,8:3,12:1,16:2,20:3,24:2,28:3,32:2,40:3,48:2,52:2})
assert.ok(commands.some(i=>i.mesh?.texture&&i.repeat===3))
assert.ok(commands.some(i=>i.kind==='rect'&&i.color.g===1&&i.color.b===1&&i.transform[5]===57))
assert.throws(()=>scene.draw_style_box(null,null),/draw notification/)
result.change=scene.change()
const changed=game.frame(1/60)
assert.deepEqual(modes(changed),{4:3,8:2,12:1,16:3,20:3,24:2,28:2,32:2,40:2,48:3,52:3})
assert.ok(changed.some(i=>i.mesh?.texture&&i.repeat===2))
console.log(JSON.stringify(result))
"""


def fixture(work):
    project = work / 'source'
    project.mkdir()
    (project/'project.godot').write_text('config_version=5\n', 'utf8')
    seed = work / 'seed.gd'
    seed.write_text(SEED, 'utf8')
    invoke(STOCK, project, work/'profile', ['--script', str(seed), '--quit-after', '5'])
    for name, data in [('project.godot', PROJECT), ('watch.gd', WATCH), ('main.gd', MAIN),
                       ('control.gd', CONTROL), ('main.tscn', SCENE)]:
        (project/name).write_text(data, 'utf8')
    return project


def observe(work, project, window):
    src, user = work/'stock', work/'stock-user'
    stage(project, src)
    invoke(STOCK, src, user, ['--editor', '--import'])
    probe = work/'probe.gd'
    probe.write_text(DRIVER, 'utf8')
    args = ['--script', str(probe), '--fixed-fps', '60', '--quit-after', '16']
    if window:
        cmd = [STOCK, '--path', src, '--position', '-12000,-12000', '--resolution', '96x64',
               '--rendering-method', 'gl_compatibility', '--disable-vsync', '--audio-driver', 'Dummy',
               '--log-file', work/'stock.log', *args]
        proc = subprocess.run(cmd, cwd=src, capture_output=True, timeout=30,
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                              env=dict(os.environ, APPDATA=str(user), LOCALAPPDATA=str(user)))
        log = (proc.stdout + proc.stderr).decode('utf8', 'replace')
        assert not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log, log[-1600:]
    else:
        invoke(STOCK, src, user, args)
    return json.loads((src/'.godot/probe.json').read_text('utf8'))


def static_cases(work, project, capture, optional):
    # Relink the same imported PNG without scripts or project defaults. Only
    # the directly inherited or explicitly overridden static cases can wrap.
    raw = deepcopy(capture)
    raw['project'].pop('texture_repeat')
    raw['scripts'] = {}
    raw['textures'] = {'res://tile.png': raw['textures']['res://tile.png']}
    scene = raw['scenes']['res://main.tscn']
    nodes = {n['name']: n for n in scene['nodes']}
    nodes['Root'].pop('script')
    nodes['Root']['props'] = []

    def check(names, invalid=False, repeat=True):
        scene['nodes'] = [nodes['Root'], *[nodes[name] for name in names]]
        ir, files, errors = link(project, deepcopy(raw), [])
        if invalid:
            assert [e['code'] for e in errors] == ['SPRITE_REGION'], errors
        else:
            assert not errors, errors
            assert ('canvas_repeat' in {f['id'] for f in ir['features']}) == repeat
        return ir, files

    check(['Group', 'Inherited'])
    check(['Group', 'Mirror'], True)
    check(['Clamp'])
    check(['Tile'])
    nodes['Mirror']['props'] = [[k, v] for k, v in nodes['Mirror']['props'] if not k.startswith('region_')]
    ir, files = check(['Mirror'], repeat=False)
    assert not optional.intersection(f['id'] for f in ir['features'])
    dest = work/'minimal'
    dest.mkdir()
    build_payload(dest, 'browser', ir, files, 'webgl2')
    payload = (dest/'payload/game.js').read_text('utf8')
    for marker in ('gmRepeat', 'canvasTransforms', 'set_notify_transform', 'item_rect_changed',
                   'Invalid CanvasItem texture repeat', 'draw_style_box', 'Canvas tile extent'):
        assert marker not in payload, marker


def run(args):
    base = HOME/'.work/web-canvas-items'
    base.mkdir(exist_ok=True, parents=True)
    work = Path(tempfile.mkdtemp(prefix='probe-', dir=base))
    print('Canvas item probe', work, flush=True)
    os.environ['GDMINI_TEMP'] = str(work)
    set_temp_root(work)
    toolcheck()
    project = fixture(work)
    expected = observe(work, project, args.native_window)
    pixels = expected.pop('pixels', None)
    raw, events, issues = extract(project)
    assert not issues, issues
    save(work/'capture.json', [raw, events])
    required = {'canvas_notifications': 'force_update_transform', 'canvas_rect': 'item_rect_changed',
                'canvas_repeat': 'texture_repeat', 'custom_stylebox': 'draw_style_box'}
    static_cases(work, project, raw, set(required))
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    assert required.keys() <= {f['id'] for f in ir['features']}
    disabled = Registry(disabled=list(required))
    for feature, member in required.items():
        try:
            disabled.member('CanvasItem', member, 'canvas item probe')
        except Unsupported as e:
            assert e.issue['code'] == 'MODULE_DISABLED' and e.issue['feature'] == feature, e.issue
        else:
            raise AssertionError('Accepted disabled ' + member)
    dest = work/'module'
    dest.mkdir()
    build_payload(dest, 'module', ir, files)
    result = replay(dest/'payload/game.mjs', REPLAY)
    save(work/'result.json', result)
    compare(result, expected)
    print('PASS Godot', PIN['editor_version'], 'notifications, signals and repeat inheritance', flush=True)
    if args.chrome or args.mini or args.native_window:
        jobs = []
        for target in ['browser'] + (['wechat', 'douyin', 'taptap'] if args.mini else []):
            for renderer in ['canvas2d', 'webgl2']:
                dest = work/(target+'-'+renderer)
                dest.mkdir()
                build_payload(dest, target, ir, files, renderer)
                jobs.append(dict(dir=str(dest), target=target, renderer=renderer))
        save(work/'jobs.json', dict(jobs=jobs, pixels=pixels))
        subprocess.run(['node', TESTS/'web-canvas-items-browser.cjs', work/'jobs.json'],
                       cwd=HOME, check=True, timeout=90)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--native-window', action='store_true', help='compare real Godot OpenGL pixels')
    parser.add_argument('--mini', action='store_true', help='include local mini-game SDK shims')
    run(parser.parse_args())
