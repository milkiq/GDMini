"""Export a 2D particle material with curves, a color ramp and an animated sprite sheet."""
import argparse
import json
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
    sheet = Image.new('RGB', (32, 16))
    sheet.putdata([(255, 255, 255) if x < 16 else (20, 140, 245) for _ in range(16) for x in range(32)])
    sheet.save(game / 'sheet.png')
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Particle effects"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=256
window/size/viewport_height=128
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0,0,0,1)
''', 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="Texture2D" path="res://sheet.png" id="2"]
[sub_resource type="Gradient" id="Ramp"]
offsets = PackedFloat32Array(0, 0.5, 1)
colors = PackedColorArray(1,0,0,1,0,1,0,1,0,0,1,1)
[sub_resource type="GradientTexture1D" id="Colors"]
gradient = SubResource("Ramp")
width = 64
[sub_resource type="Curve" id="Size"]
_data = [Vector2(0, 0.5),0.0,0.0,0,0,Vector2(0.5,1),0.0,0.0,0,0,Vector2(1,0.5),0.0,0.0,0,0]
point_count = 3
[sub_resource type="CurveTexture" id="Curve"]
curve = SubResource("Size")
[sub_resource type="Curve" id="Limit"]
max_value = 64.0
_data = [Vector2(0,32),0.0,0.0,0,0,Vector2(1,32),0.0,0.0,0,0]
point_count = 2
[sub_resource type="CurveTexture" id="Velocity"]
curve = SubResource("Limit")
[sub_resource type="Curve" id="Half"]
_data = [Vector2(0,0.5),0.0,0.0,0,0,Vector2(1,0.5),0.0,0.0,0,0]
point_count = 2
[sub_resource type="ParticleProcessMaterial" id="Color"]
particle_flag_disable_z = true
spread = 0.0
gravity = Vector3(0,0,0)
initial_velocity_min = 64.0
initial_velocity_max = 64.0
velocity_limit_curve = SubResource("Velocity")
scale_over_velocity_max = 64.0
scale_over_velocity_curve = SubResource("Curve")
scale_curve = SubResource("Curve")
color_ramp = SubResource("Colors")
[sub_resource type="ParticleProcessMaterial" id="Flipbook"]
particle_flag_disable_z = true
gravity = Vector3(0,0,0)
anim_offset_min = 0.75
anim_offset_max = 0.75
[sub_resource type="CanvasItemMaterial" id="Sheet"]
particles_animation = true
particles_anim_h_frames = 2
[node name="View" type="Node2D"]
script = ExtResource("1")
[node name="Spark" type="GPUParticles2D" parent="."]
position = Vector2(16,32)
amount = 1
speed_scale = 0.0
preprocess = 0.5
local_coords = true
fixed_fps = 32
use_fixed_seed = true
seed = 7519
texture = ExtResource("2")
material = SubResource("Sheet")
process_material = SubResource("Color")
[node name="Arrow" type="GPUParticles2D" parent="."]
position = Vector2(80,32)
amount = 1
speed_scale = 0.0
preprocess = 0.25
texture = ExtResource("2")
material = SubResource("Sheet")
process_material = SubResource("Flipbook")
[node name="Cloud" type="CPUParticles2D" parent="."]
position = Vector2(160,64)
amount = 1
speed_scale = 0.0
preprocess = 0.5
local_coords = true
fixed_fps = 32
use_fixed_seed = true
seed = 475
texture = ExtResource("2")
material = SubResource("Sheet")
emission_shape = 5
emission_points = PackedVector2Array(0,-8)
emission_normals = PackedVector2Array(0,1)
emission_colors = PackedColorArray(0.75,0.5,1,1)
particle_flag_align_y = true
spread = 0.0
gravity = Vector2(0,0)
initial_velocity_min = 16.0
initial_velocity_max = 16.0
linear_accel_min = 6.0
linear_accel_max = 6.0
radial_accel_min = 2.0
radial_accel_max = 2.0
damping_min = 8.0
damping_max = 8.0
damping_curve = SubResource("Half")
split_scale = true
scale_curve_x = SubResource("Half")
color_ramp = SubResource("Ramp")
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node2D
var trace: Array
func _ready():
    var spark: GPUParticles2D = $Spark
    var mat: ParticleProcessMaterial = spark.process_material
    var brand := GPUParticles2D.new()
    var p := ParticleProcessMaterial.new()
    brand.set_process_material(p)
    p.set_param(ParticleProcessMaterial.PARAM_SCALE, Vector2(1.5,2.0))
    var curve: CurveTexture = mat.scale_curve
    var cloud: CPUParticles2D = $Cloud
    var copy := CPUParticles2D.new()
    copy.convert_from_particles(spark)
    trace = [brand.get_amount(), brand.get_fixed_fps(), brand.get_draw_order(),
        brand.get_visibility_rect().size.x, p.get_gravity().y,
        p.get_particle_flag(ParticleProcessMaterial.PARTICLE_FLAG_DISABLE_Z),
        p.get_param_max(ParticleProcessMaterial.PARAM_SCALE),spark.get_amount(), spark.get_seed(),
        mat.get_param_min(ParticleProcessMaterial.PARAM_INITIAL_LINEAR_VELOCITY),
        mat.get_color_ramp().get_width(),curve.get_curve().get_point_count(),
        mat.get_param_max(ParticleProcessMaterial.PARAM_SCALE_OVER_VELOCITY),
        mat.get_velocity_limit_curve().get_curve().get_point_count(),
        cloud.get_param_max(CPUParticles2D.PARAM_DAMPING),
        cloud.get_param_curve(CPUParticles2D.PARAM_DAMPING).get_point_count(),
        cloud.get_particle_flag(CPUParticles2D.PARTICLE_FLAG_ALIGN_Y_TO_VELOCITY),
        cloud.get_emission_points().size(),cloud.get_emission_colors().size(),
        cloud.get_split_scale(),cloud.get_color_ramp().get_point_count(),
        copy.get_param_min(CPUParticles2D.PARAM_INITIAL_LINEAR_VELOCITY),copy.get_color_ramp().get_point_count()]
    copy.free()
    brand.free()
''', 'utf8')


def compare(root, native):
    from PIL import Image
    base = HOME / 'compat/p6'
    browser = root / 'browser'
    steps = [dict(name='start')]
    jobs = [dict(root=str(browser/'payload'), dest=str(browser/'images'), width=256, height=128, steps=steps)]
    (root/'jobs.json').write_text(json.dumps(jobs), 'utf8')
    subprocess.run(['node',base/'canvas.cjs',root/'jobs.json'], cwd=HOME, check=True, timeout=90)
    with Image.open(browser/'images/start.png') as image:
        web = image.convert('RGB')
    assert web.getbbox() == (24,24,164,72), web.getbbox()
    assert web.getpixel((32,32)) == (0,255,0)
    assert web.getpixel((80,32)) == (20,140,245)
    assert web.getpixel((160,64))[1]>110
    if native:
        sys.path.insert(0,str(base))
        import canvas
        canvas.native(root/'game', root/'stock', [256,128], steps)
        with Image.open(root/'stock/start.png') as image:
            stock = image.convert('RGB')
        assert stock.getbbox() == web.getbbox(), stock.getbbox()
        # A 64-texel ramp interpolates its two central texels around the peak.
        # The runtime evaluates the curve at the exact particle age instead.
        delta = max(abs(a-b) for a,b in zip(stock.tobytes(), web.tobytes(), strict=True))
        assert delta<=5,delta
        print('PASS native vs packaged WebGL2 particle frame, max RGB difference',delta)


def run(root, chrome=False, mini=False, native=False):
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
    print("EFFECTS=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(oracle), '--quit-after', '5'])
    trace = json.loads(next(line[8:] for line in log.splitlines() if line.startswith('EFFECTS=')))
    assert len(trace) == 23, log
    (root / 'oracle.json').write_text(json.dumps(trace), 'utf8')
    visual = chrome or mini or native
    for target in ['module'] + (['browser'] if visual else []) + (['wechat', 'douyin', 'taptap'] if mini else []):
        out = root / target
        result = project_build(game, out, target, renderer='webgl2' if target != 'module' else 'canvas2d')
        assert result['status'] == 'built', result['issues']
        assert {'gpu_particles', 'particles', 'particle_motion', 'curve_texture', 'gradient_texture'}.issubset(result['features']), result['features']
        assert not any(size and '/spatial/' in name for name, size in result['modules'].items())
        assert not set(result['modules']).intersection({'dist/canvas-lighting.js','dist/light-shadows.js','dist/lights.js'})
        if target == 'module':
            subprocess.run(['node', HOME / 'tests/particle_effects.mjs', out / 'payload', root / 'oracle.json'] +
                           (['--chrome'] if visual else []), check=True, cwd=HOME, timeout=80)
        if target == 'browser':
            compare(root, native)
        print('PASS', target, '2D particle export and 3D module elimination')
    blocked = project_build(game, root / 'without', 'module', disabled=['gpu_particles'])
    assert blocked['status'] == 'blocked' and any(i['code'] == 'MODULE_DISABLED' for i in blocked['issues']), blocked
    scene = game / 'main.tscn'
    scene.write_text(scene.read_text('utf8').replace('spread = 0.0', 'turbulence_enabled = true'), 'utf8')
    blocked = project_build(game, root / 'turbulence', 'module')
    assert blocked['status'] == 'blocked' and 'turbulence' in str(blocked['issues']), blocked
    print('PASS disabled GPU particle feature and unsupported turbulence rejected')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--mini', action='store_true')
    parser.add_argument('--native-window', action='store_true')
    args = parser.parse_args()
    work = HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='particles2d-', dir=work) as temp:
        run(Path(temp), args.chrome, args.mini, args.native_window)
