"""Compare animated, placeholder, portable compressed and baked noise textures with stock Godot."""
import json
import os
from pathlib import Path
import shutil
import tempfile

from p5_shared import HOME, TESTS, compare, oracle, replay
from cli import project_build
from source import toolcheck

PROJECT = """config_version=5
[application]
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=160
window/size/viewport_height=96
[rendering]
renderer/rendering_method="gl_compatibility"
"""

# Saved by Godot 4.8 from an 8x4 RGBA test image with one transparent corner.
LOSSLESS = """[gd_resource type="PortableCompressedTexture2D" format=4]

[resource]
_data = PackedByteArray("AAADAAUAAAABAAAACAAAAAQAAAAqAAAAUklGRiIAAABXRUJQVlA4TBUAAAAvB8AAEA8wZm/+n5n5D2nc/z+i/+EA")
size_override = Vector2(5.25, 1.75)
keep_compressed_buffer = true
"""

S3TC = """[gd_resource type="PortableCompressedTexture2D" format=3]

[resource]
_data = PackedByteArray(3, 0, 1, 0, 19, 0, 0, 0, 1, 0, 0, 0, 8, 0, 0, 0, 4, 0, 0, 0, 255, 0, 1, 0, 0, 0, 0, 0, 6, 251, 32, 200, 169, 170, 170, 170, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 38, 203, 85, 85, 85, 85)
size_override = Vector2(5.25, 1.75)
keep_compressed_buffer = true
"""

SCENE = """[gd_scene format=4]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="AnimatedTexture" path="res://cycle.tres" id="2"]
[sub_resource type="PortableCompressedTexture2D" id="Lossy"]
_data = PackedByteArray("AQADAAUAAAABAAAACAAAAAQAAABsAAAAUklGRmQAAABXRUJQVlA4WAoAAAAQAAAABwAAAwAAQUxQSA0AAAABDzD/ERHi/v8R/Q8HAFZQOCAwAAAAUAEAnQEqCAAEAAFAJiWoAATjgAD+Ex//82B/9m/+XXl3//9JuTH/8TZ//SbPgAAA")
size_override = Vector2(16.5, 8.25)
keep_compressed_buffer = true
[node name="Probe" type="Node2D"]
script = ExtResource("1")
[node name="Icon" type="Sprite2D" parent="."]
texture = ExtResource("2")
position = Vector2(16,16)
[node name="Copy" type="Sprite2D" parent="."]
texture = ExtResource("2")
position = Vector2(48,16)
[node name="Region" type="Sprite2D" parent="."]
texture = SubResource("Lossy")
position = Vector2(96,16)
region_enabled = true
region_rect = Rect2(4, 2, 8, 4)
"""

CYCLE = """[gd_resource type="AnimatedTexture" format=3]
[ext_resource type="Texture2D" path="res://sheet.png" id="1"]
[ext_resource type="PlaceholderTexture2D" path="res://empty.tres" id="2"]
[sub_resource type="AtlasTexture" id="Crop"]
atlas = ExtResource("1")
region = Rect2(2, 3, 4, 5)
[resource]
frames = 3
pause = true
frame_0/texture = SubResource("Crop")
frame_0/duration = 0.125
frame_1/texture = ExtResource("2")
frame_1/duration = 0.25
frame_2/texture = ExtResource("1")
frame_2/duration = 0.0625
"""

EMPTY = """[gd_resource type="PlaceholderTexture2D" format=3]
[resource]
size = Vector2(7, 6)
"""

NOISE = """[gd_resource type="NoiseTexture2D" format=3]
[sub_resource type="FastNoiseLite" id="Noise"]
seed = 23
[resource]
width = 8
height = 4
generate_mipmaps = false
invert = true
in_3d_space = true
bump_strength = 3.5
noise = SubResource("Noise")
"""

SCRIPT = """extends Node2D
const CYCLE = preload("res://cycle.tres")
const EMPTY = preload("res://empty.tres")
const GRAIN = preload("res://noise.tres")
const STORED = preload("res://stored.tres")
const GPU = preload("res://gpu.tres")
var calls := 0

func changed():
    calls += 1

func exercise() -> Array:
    var t := $Icon.texture as AnimatedTexture
    var p := t.get_frame_texture(1) as PlaceholderTexture2D
    var rows := [[t == CYCLE, t == $Copy.texture, p == EMPTY, t.resource_path, p.resource_path]]
    rows.append([t.frames, t.current_frame, t.pause, t.one_shot, t.speed_scale, AnimatedTexture.MAX_FRAMES])
    rows.append([t.get_width(), t.get_height(), t.get_frame_duration(1), t.get_frame_texture(0) is AtlasTexture])
    var image := t.get_image()
    rows.append([image.get_width(), image.get_height()])
    t.set_current_frame(1)
    rows.append([t.get_current_frame(), t.get_width(), t.get_height(), t.has_alpha(), t.get_image() == null])
    t.current_frame = 2
    t.frames = 1
    rows.append([t.current_frame, t.get_frames(), t.get_width(), t.get_height(), t.get_frame_duration(2)])
    t.set_frames(3)
    t.current_frame = 0
    var other := AnimatedTexture.new()
    var placeholder := PlaceholderTexture2D.new()
    rows.append([other.get_width(), other.get_height(), other.get_image() == null, other.get_frame_duration(255),
        placeholder.get_width(), placeholder.get_height(), placeholder.get_image() == null])
    placeholder.changed.connect(changed)
    placeholder.size = Vector2(8.75, 3.25)
    placeholder.set_size(Vector2(8.75, 3.25))
    other.set_frame_texture(0, placeholder)
    other.set_frame_duration(0, 0.375)
    other.set_one_shot(true)
    other.set_pause(true)
    other.set_speed_scale(-2)
    rows.append([placeholder.size.x, placeholder.size.y, calls, other.get_size().x, other.get_frame_duration(0),
        other.get_one_shot(), other.get_pause(), other.get_speed_scale()])
    var n := GRAIN as NoiseTexture2D
    rows.append([n is NoiseTexture2D, n.resource_path, n.width, n.height, n.generate_mipmaps, n.seamless,
        n.seamless_blend_skirt, n.invert, n.in_3d_space, n.as_normal_map, n.bump_strength, n.normalize])
    rows.append([n.get_width(), n.get_height(), n.is_generating_mipmaps(), n.get_seamless(), n.get_invert(),
        n.is_in_3d_space(), n.is_normal_map(), n.get_bump_strength(), n.is_normalized(), n.has_alpha()])
    var stored := STORED as PortableCompressedTexture2D
    var gpu := GPU as PortableCompressedTexture2D
    var region := $Region.texture as PortableCompressedTexture2D
    rows.append([stored is PortableCompressedTexture2D, stored.resource_path, stored.get_compression_mode(),
        stored.get_width(), stored.get_height(), stored.size_override.x, stored.size_override.y,
        stored.has_alpha(), stored.get_format(), stored.get_image().get_format()])
    rows.append([gpu.get_compression_mode() == PortableCompressedTexture2D.COMPRESSION_MODE_S3TC,
        gpu.get_format(), gpu.has_alpha(), gpu.get_image().get_width(), gpu.get_image().get_height()])
    rows.append([region.get_compression_mode() == PortableCompressedTexture2D.COMPRESSION_MODE_LOSSY,
        region.get_size().x, region.get_size().y, region.get_size_override().x, region.get_size_override().y])
    stored.set_size_override(Vector2(12.5, 6.5))
    rows.append([stored.size_override.x, stored.size_override.y, stored.get_width(), stored.get_image().get_width()])
    return rows

func resize_region():
    var region := $Region.texture as PortableCompressedTexture2D
    region.size_override = Vector2(32, 16)
"""

PROBE = """extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    var rows = scene.exercise()
    for texture in [load("res://stored.tres"), load("res://gpu.tres"), scene.get_node("Region").texture]:
        var image = texture.get_image()
        if image.is_compressed():
            image.decompress()
        var point = image.get_pixel(1, 1)
        rows.append([point.r, point.g, point.b, point.a])
    FileAccess.open("res://.godot/probe.json", FileAccess.WRITE).store_string(JSON.stringify(rows, "", true, true))
    quit()
"""

DRIVER = """
const {strict:assert}=await import('node:assert')
const pixels=JSON.parse(process.argv[1])
const display={width:160,height:96,readPixels:asset=>pixels[asset]}
const game=pkg.createGame(undefined,undefined,display),scene=pkg.entryNode(game.tree.root)
const tex=scene.get_node('Icon').texture,sheet=tex.get_frame_texture(2).asset
const rows=scene.exercise(),region=scene.get_node('Region').texture
const read=path=>game.tree.resources.load(path,'PortableCompressedTexture2D')
for(const texture of [read('res://stored.tres'),read('res://gpu.tres'),region]){
  const p=texture.get_image().get_pixel(1,1)
  rows.push([p.r,p.g,p.b,p.a])
}
const firstFrame=game.frame(0)
const first=firstFrame.filter(c=>c.kind==='image'&&c.texture===tex)
const cut=frame=>frame.find(c=>c.kind==='image'&&c.texture.asset===region.asset).texture.source
assert.deepEqual(cut(firstFrame),[2,1,4,2])
scene.resize_region()
assert.deepEqual(cut(game.frame(0)),[1,.5,2,1])
assert.equal(first.length,2)
assert.deepEqual(first[0].texture.source,[2,3,4,5])
assert.ok(Math.abs(tex.get_image().get_pixel(0,0).r-pixels[sheet].data[4*(3*12+2)]/255)<1e-5)
tex.pause=false
game.frame(.125)
assert.equal(tex.current_frame,0)
const second=game.frame(.015625).filter(c=>c.kind==='image'&&c.texture===tex)
assert.equal(tex.current_frame,1)
assert.equal(second.length,2)
assert.equal(second[1].texture.width,7)
assert.equal(second[0].texture.runtimePixels().width,4)
game.frame(.25)
assert.equal(tex.current_frame,2)
assert.equal(tex.get_width(),12)
tex.speed_scale=-2
game.frame(.03125)
assert.equal(tex.current_frame,1)
const another=pkg.createGame(undefined,undefined,display)
assert.equal(pkg.entryNode(another.tree.root).get_node('Icon').texture.current_frame,0)
console.log(JSON.stringify(rows))
"""


def fixture(path):
    path.mkdir(exist_ok=True)
    for name, text in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', SCRIPT),
                       ('cycle.tres', CYCLE), ('empty.tres', EMPTY), ('noise.tres', NOISE),
                       ('stored.tres', LOSSLESS), ('gpu.tres', S3TC)]:
        (path / name).write_text(text, 'utf8')
    shutil.copyfile(TESTS / 'fixtures/filter/contrast.png', path / 'sheet.png')


def run(work):
    from PIL import Image
    project, dest = work / 'project', work / 'module'
    fixture(project)
    expected = oracle(project, PROBE)
    result = project_build(project, dest, 'module', renderer='webgl2', single_package=True)
    assert result['status'] == 'built', result.get('issues', result)
    assert {'animated_texture','placeholder_texture','noise_texture','portable_texture','atlas'} <= set(result['features']), result
    assert {'dist/animated-texture.js','dist/noise-texture.js','dist/portable-texture.js'} <= set(result['modules']), result['modules']
    payload = dest / 'payload'
    pixels = {}
    for path in (payload / 'assets').glob('*.png'):
        with Image.open(path) as image:
            pixels[path.relative_to(payload).as_posix()] = dict(
                width=image.width, height=image.height, data=list(image.convert('RGBA').tobytes()))
    compare(replay(payload / 'game.mjs', DRIVER, [json.dumps(pixels)]), expected, tolerance=2e-6)
    print('PASS animated atlas rendering, shared frame state, placeholder, noise and portable textures')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-texture-frames-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
