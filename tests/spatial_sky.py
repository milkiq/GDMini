"""An editor-style default sky plus an independent panorama in a subviewport."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, STOCK, import_assets, invoke, toolcheck


def fixture(game):
    from PIL import Image
    game.mkdir()
    panorama = Image.new('RGB', (64, 32))
    panorama.putdata([(20, 210, 80) if 11 <= x <= 20 else (210, 45, 15) if x < 11 else (25, 65, 205)
                      for _ in range(32) for x in range(64)])
    panorama.save(game / 'panorama.png')
    cutout = Image.new('RGBA', (16, 8))
    cutout.putdata([(255, 255, 255, 255 if x < 8 else 0) for _ in range(8) for x in range(16)])
    cutout.save(game / 'cutout.png')
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Sky Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=800
window/size/viewport_height=600
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
[rendering]
renderer/rendering_method="gl_compatibility"
''', 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="Texture2D" path="res://panorama.png" id="2"]
[ext_resource type="Texture2D" path="res://studio.exr" id="3"]
[ext_resource type="Texture2D" path="res://dusk.hdr" id="4"]
[ext_resource type="Texture2D" path="res://cutout.png" id="5"]
[sub_resource type="ProceduralSkyMaterial" id="Haze"]
[sub_resource type="Sky" id="Sky"]
sky_material = SubResource("Haze")
[sub_resource type="Environment" id="Default"]
background_mode = 2
sky = SubResource("Sky")
[sub_resource type="PanoramaSkyMaterial" id="Photo"]
panorama = ExtResource("2")
filter = false
[sub_resource type="Sky" id="Inside"]
sky_material = SubResource("Photo")
[sub_resource type="Environment" id="Interior"]
background_mode = 2
sky = SubResource("Inside")
sky_rotation = Vector3(0, 1.5707963, 0)
sky_custom_fov = 90.0
tonemap_mode = 4
tonemap_agx_white = 8.0
tonemap_agx_contrast = 1.15
[sub_resource type="PanoramaSkyMaterial" id="FloatPhoto"]
panorama = ExtResource("3")
[sub_resource type="Sky" id="FloatSky"]
sky_material = SubResource("FloatPhoto")
[sub_resource type="Environment" id="FloatRoom"]
background_mode = 2
background_energy_multiplier = 0.125
sky = SubResource("FloatSky")
tonemap_mode = 1
tonemap_white = 2.0
[sub_resource type="PanoramaSkyMaterial" id="RadiancePhoto"]
panorama = ExtResource("4")
[sub_resource type="Sky" id="RadianceSky"]
sky_material = SubResource("RadiancePhoto")
[sub_resource type="Environment" id="Dusk"]
background_mode = 2
background_energy_multiplier = 0.125
sky = SubResource("RadianceSky")
tonemap_mode = 2
tonemap_white = 2.0
[sub_resource type="StandardMaterial3D" id="Metal"]
metallic = 1.0
roughness = 0.0
[sub_resource type="StandardMaterial3D" id="Chalk"]
specular_mode = 2
[sub_resource type="Environment" id="Overcast"]
background_mode = 2
sky = SubResource("Sky")
ambient_light_source = 1
reflected_light_source = 1
tonemap_mode = 3
fog_enabled = true
fog_mode = 1
fog_density = 0.25
fog_light_color = Color(0.25, 0.5, 0.75, 1)
fog_sky_affect = 0.5
fog_depth_begin = 1.0
fog_depth_end = 2.0
[sub_resource type="StandardMaterial3D" id="Cutout"]
transparency = 2
albedo_texture = ExtResource("5")
texture_filter = 0
[sub_resource type="QuadMesh" id="Canopy"]
size = Vector2(1.6, 0.8)
material = SubResource("Cutout")
[sub_resource type="QuadMesh" id="Wall"]
size = Vector2(2, 1.3)
material = SubResource("Chalk")
[sub_resource type="QuadMesh" id="Tile"]
[node name="SkyLab" type="Node3D"]
script = ExtResource("1")
[node name="World" type="WorldEnvironment" parent="."]
environment = SubResource("Default")
[node name="Sun" type="DirectionalLight3D" parent="."]
rotation = Vector3(-0.46364761, 3.14159265, 0)
light_angular_distance = 4.0
sky_mode = 2
[node name="Camera" type="Camera3D" parent="."]
fov = 90
current = true
[node name="Ambient" type="MeshInstance3D" parent="."]
mesh = SubResource("Tile")
position = Vector3(-1, -1, -3)
material_override = SubResource("Chalk")
[node name="Mirror" type="MeshInstance3D" parent="."]
mesh = SubResource("Tile")
position = Vector3(1, -1, -3)
rotation = Vector3(-0.45, 0, 0)
material_override = SubResource("Metal")
[node name="Inset" type="SubViewportContainer" parent="."]
offset_right = 240.0
offset_bottom = 120.0
stretch = true
[node name="Room" type="SubViewport" parent="Inset"]
size = Vector2i(240, 120)
[node name="Camera" type="Camera3D" parent="Inset/Room"]
environment = SubResource("Interior")
current = true
[node name="EXR" type="SubViewportContainer" parent="."]
offset_left = 560.0
offset_right = 800.0
offset_bottom = 120.0
stretch = true
[node name="Room" type="SubViewport" parent="EXR"]
size = Vector2i(240, 120)
[node name="Camera" type="Camera3D" parent="EXR/Room"]
environment = SubResource("FloatRoom")
current = true
[node name="HDR" type="SubViewportContainer" parent="."]
offset_left = 560.0
offset_top = 480.0
offset_right = 800.0
offset_bottom = 600.0
stretch = true
[node name="Room" type="SubViewport" parent="HDR"]
size = Vector2i(240, 120)
[node name="Camera" type="Camera3D" parent="HDR/Room"]
environment = SubResource("Dusk")
current = true
[node name="Shadow" type="SubViewportContainer" parent="."]
offset_top = 480.0
offset_right = 240.0
offset_bottom = 600.0
stretch = true
[node name="Room" type="SubViewport" parent="Shadow"]
size = Vector2i(240, 120)
[node name="Camera" type="Camera3D" parent="Shadow/Room"]
environment = SubResource("Overcast")
projection = 1
size = 2.0
current = true
[node name="Key" type="DirectionalLight3D" parent="Shadow/Room"]
shadow_enabled = true
sky_mode = 1
[node name="Wall" type="MeshInstance3D" parent="Shadow/Room"]
mesh = SubResource("Wall")
position = Vector3(0, 0, -3)
cast_shadow = 0
[node name="Blocker" type="MeshInstance3D" parent="Shadow/Room"]
mesh = SubResource("Canopy")
position = Vector3(0, 0, -2.5)
cast_shadow = 3
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D
var trace: Array
func _ready():
    var env: Environment = $World.get_environment()
    var sky: Sky = env.get_sky()
    var material: ProceduralSkyMaterial = sky.get_material()
    var other: Environment = $Inset/Room/Camera.get_environment()
    var panorama: PanoramaSkyMaterial = other.sky.sky_material
    var exr: PanoramaSkyMaterial = $EXR/Room/Camera.environment.sky.sky_material
    var hdr: PanoramaSkyMaterial = $HDR/Room/Camera.environment.sky.sky_material
    var local := Sky.new()
    var paint := ProceduralSkyMaterial.new()
    local.set_material(paint)
    paint.set_sky_energy_multiplier(0.25)
    var probe := Environment.new()
    probe.set_tonemapper(Environment.TONE_MAPPER_ACES)
    probe.set_tonemap_exposure(0.5)
    trace = [env.get_background(), env.get_ambient_light_sky_contribution(),
        sky.get_process_mode(), sky.get_radiance_size(), material.get_ground_curve(),
        material.get_sky_curve(), material.get_sun_angle_max(), material.get_sun_curve(),
        material.get_ground_bottom_color().b, material.get_sky_top_color().r,
        other.get_sky_custom_fov(), other.get_sky_rotation().y, panorama.is_filtering_enabled(),
        panorama.get_panorama().get_width(), local.sky_material.get_sky_energy_multiplier(),
        exr.panorama.get_height(), hdr.panorama.get_height(), env.get_tonemapper(),
        other.get_tonemapper(), other.get_tonemap_agx_white(), other.get_tonemap_agx_contrast(),
        $EXR/Room/Camera.environment.get_tonemap_white(), probe.tonemap_mode, probe.tonemap_exposure,
        probe.tonemap_agx_white, probe.tonemap_agx_contrast]
''', 'utf8')
    # A tiny uncompressed Radiance scanline. Use Godot itself to encode EXR.
    (game / 'dusk.hdr').write_bytes(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n' +
                                    bytes((4, 64, 128, 131)) * 8)
    writer = game.parent / 'write_exr.gd'
    writer.write_text('''extends SceneTree
func _initialize():
    var image = Image.create(16, 8, false, Image.FORMAT_RGBF)
    image.fill(Color(4.0, 0.25, 1.0))
    quit(image.save_exr("res://studio.exr"))
''', 'utf8')
    invoke(STOCK, game, game.parent / 'profile', ['--script', str(writer), '--quit-after', '5'])


def pixels(root, target):
    from PIL import Image
    with Image.open(root / f'{target}-start.png') as start, Image.open(root / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800, 600)
        assert start.tobytes() == restored.tobytes()

        def sample(x, y, rgb, tolerance=3):
            actual = start.getpixel((x, y))[:3]
            assert max(abs(a-b) for a, b in zip(actual, rgb)) <= tolerance, (x, y, actual, rgb)

        sample(400, 150, (255, 255, 255))    # sky-only directional light
        sample(400, 560, (51, 43, 34))       # ground
        sample(400, 298, (165, 167, 171), 5)
        sample(260, 15, (101, 118, 142), 5)
        sample(120, 60, (95, 179, 93))       # panorama rotated by PI/2, AgX
        sample(20, 60, (192, 63, 26))
        sample(220, 60, (30, 93, 187))
        sample(680, 60, (165, 49, 95))       # EXR (4.0, 0.25, 1.0) at 1/8 energy, Reinhard
        sample(680, 540, (35, 155, 196))     # HDR (0.125, 2.0, 4.0) at 1/8 energy, Filmic
        sample(100, 540, (0, 63, 117))       # ACES, shadow-only alpha cutout, depth fog
        sample(140, 540, (245, 247, 250))    # transparent part passes directional light
        sample(10, 580, (54, 116, 177))      # procedural ground, half-strength sky fog
        sample(500, 400, (103, 120, 142), 5)  # tilted metal reflects the sky over the brown ground
        ambient = start.getpixel((300, 400))[:3]
        assert min(ambient) > 100 and ambient != (255, 255, 255), ambient
    print('PASS', target, 'sun, sky, IBL, HDR/EXR, 5 tone mappers, cutout shadows, fog and WebGL restore')


def run(root, targets=()):
    toolcheck()
    game = root / 'game'
    fixture(game)
    import_assets(game, root / 'profile', None)
    oracle = root / 'oracle.gd'
    oracle.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    print("SKY_LAB=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(oracle), '--quit-after', '5'])
    trace = json.loads(next(line[8:] for line in log.splitlines() if line.startswith('SKY_LAB=')))
    assert len(trace) == 26, log
    (root / 'oracle.json').write_text(json.dumps(trace), 'utf8')
    for target in ['module', *targets]:
        out = root / target
        result = project_build(game, out, target, renderer='webgl3d')
        assert result['status'] == 'built', result['issues']
        assert {'sky3d', 'hdr_textures'}.issubset(result['features'])
        assert result['modules']['dist/spatial/hdr.js'] > 0
        assert result['modules']['dist/spatial/sky.js'] > 0
        if target == 'module':
            assert not result['modules'].get('dist/spatial/sky-render.js')
            subprocess.run(['node', HOME / 'tests/spatial_sky.mjs', out / 'payload/game.mjs',
                            root / 'oracle.json'], cwd=HOME, check=True)
        else:
            assert result['modules']['dist/spatial/sky-render.js'] > 0
            assert result['modules']['dist/spatial/tonemap.js'] > 0
            subprocess.run(['node', HOME / 'compat/spatial.cjs', out / 'payload', target, '--restore'],
                           cwd=HOME, check=True, timeout=150, env=dict(os.environ, GDMINI_CAPTURE=str(root)))
            pixels(root, target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--mini', action='store_true')
    args = parser.parse_args()
    work = HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='sky3d-', dir=work) as temp:
        run(Path(temp), (['browser'] if args.chrome or args.mini else []) +
            (['wechat', 'douyin', 'taptap'] if args.mini else []))
