"""Spatial particle resources and reproducible WebGL frames in all host shims."""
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
    atlas = Image.new('RGB', (32, 16))
    atlas.putdata([(255,0,0) if x < 16 else (40+(x-16)*8, 50+y*7, 230)
                   for y in range(16) for x in range(32)])
    atlas.save(game / 'atlas.png')
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Particle Lab"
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
[ext_resource type="Texture2D" path="res://atlas.png" id="2"]
[sub_resource type="StandardMaterial3D" id="Paint"]
shading_mode = 0
vertex_color_use_as_albedo = true
[sub_resource type="QuadMesh" id="Tile"]
material = SubResource("Paint")
[sub_resource type="StandardMaterial3D" id="Sprite"]
shading_mode = 0
billboard_mode = 3
particles_anim_h_frames = 2
albedo_texture = ExtResource("2")
[sub_resource type="QuadMesh" id="Strip"]
material = SubResource("Sprite")
[sub_resource type="Curve" id="Ease"]
_data = [Vector2(0, 0.5), 0.0, 0.0, 0, 0, Vector2(1, 1), 0.0, 0.0, 0, 0]
point_count = 2
[sub_resource type="CurveTexture" id="Scale"]
curve = SubResource("Ease")
[sub_resource type="Gradient" id="Warm"]
colors = PackedColorArray(1,0,0,1,0,1,0,1)
[sub_resource type="Gradient" id="Cool"]
colors = PackedColorArray(0,1,1,1,1,0,1,1)
[sub_resource type="GradientTexture1D" id="Colors"]
gradient = SubResource("Cool")
[sub_resource type="Gradient" id="Gray"]
interpolation_color_space = 2
[sub_resource type="GradientTexture2D" id="Map"]
width = 3
height = 1
gradient = SubResource("Gray")
[sub_resource type="StandardMaterial3D" id="Mapped"]
shading_mode = 0
texture_filter = 0
albedo_texture = SubResource("Map")
[sub_resource type="QuadMesh" id="Card"]
material = SubResource("Mapped")
[sub_resource type="ParticleProcessMaterial" id="Process"]
gravity = Vector3(0,0,0)
scale_curve = SubResource("Scale")
color_ramp = SubResource("Colors")
[sub_resource type="ParticleProcessMaterial" id="Manual"]
gravity = Vector3(0,0,0)
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0,0,5)
projection = 1
size = 6.0
current = true
[node name="Chart" type="MeshInstance3D" parent="."]
position = Vector3(0,1,0)
mesh = SubResource("Card")
[node name="CPU" type="CPUParticles3D" parent="."]
position = Vector3(-3,1,0)
mesh = SubResource("Tile")
spread = 0.0
gravity = Vector3(0,0,0)
amount = 1
lifetime = 10.0
preprocess = 5.0
speed_scale = 0.0
initial_velocity_min = 0.2
initial_velocity_max = 0.2
color_ramp = SubResource("Warm")
scale_amount_curve = SubResource("Ease")
use_fixed_seed = true
seed = 123
[node name="GPU" type="GPUParticles3D" parent="."]
position = Vector3(2,1,0)
amount = 1
lifetime = 2.0
preprocess = 1.0
speed_scale = 0.0
process_material = SubResource("Process")
draw_pass_1 = SubResource("Tile")
[node name="Manual" type="GPUParticles3D" parent="."]
emitting = false
amount = 2
lifetime = 10.0
process_material = SubResource("Manual")
draw_pass_1 = SubResource("Strip")
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D

var trace := []

func _ready():
    var cpu: CPUParticles3D = $CPU
    var gpu: GPUParticles3D = $GPU
    var manual: GPUParticles3D = $Manual
    var material: ParticleProcessMaterial = gpu.process_material
    var ramp: CurveTexture = material.get_param_texture(ParticleProcessMaterial.PARAM_SCALE)
    material.set_param(ParticleProcessMaterial.PARAM_ANGULAR_VELOCITY, Vector2(0,0))
    material.set_particle_flag(ParticleProcessMaterial.PARTICLE_FLAG_DISABLE_Z, true)
    var local := Curve.new()
    local.add_point(Vector2(0,0))
    local.add_point(Vector2(1,1))
    var gradient := Gradient.new()
    var chart: MeshInstance3D = $Chart
    var mapped: GradientTexture2D = chart.mesh.material.albedo_texture
    gradient.set_color(0, Color.RED)
    gradient.set_color(1, Color.BLUE)
    trace = [cpu.get_amount(),cpu.get_lifetime(),cpu.get_use_fixed_seed(),cpu.seed,
        cpu.get_param_min(CPUParticles3D.PARAM_INITIAL_LINEAR_VELOCITY),
        cpu.get_param_curve(CPUParticles3D.PARAM_SCALE).sample(0.5),
        cpu.color_ramp.sample(0.5).g, gpu.get_draw_pass_mesh(0) == cpu.mesh,
        material.get_particle_flag(ParticleProcessMaterial.PARTICLE_FLAG_DISABLE_Z),
        material.get_param_max(ParticleProcessMaterial.PARAM_ANGULAR_VELOCITY),
        ramp.curve.sample(0.5),local.sample(0.25),gradient.sample(0.25).b,
        mapped.get_width(),mapped.get_height(),mapped.gradient.sample(0.5).g,mapped.get_fill_to().x]
    for x in [-2,2]:
        var frame := 0.75 if x < 0 else 0.25
        var pose := Transform3D(Basis.IDENTITY, Vector3(x,-1,0))
        manual.emit_particle(pose, Vector3.ZERO, Color.WHITE, Color(0,0,frame,1),
            GPUParticles3D.EMIT_FLAG_POSITION | GPUParticles3D.EMIT_FLAG_CUSTOM)
''', 'utf8')


def pixels(root, target):
    from PIL import Image
    with Image.open(root / f'{target}-start.png') as start, Image.open(root / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800,600)
        assert start.tobytes() == restored.tobytes()
        def check(x, y, expected):
            actual = start.getpixel((x,y))[:3]
            assert max(abs(a-b) for a,b in zip(actual,expected)) <= 3, (x,y,actual,expected)
        check(200,200,(188,188,0))
        check(600,200,(188,188,255))
        check(400,200,(99,99,99))
        check(436,200,(255,255,255))
        check(200,400,(101,103,230))
        check(600,400,(255,0,0))
        assert start.getpixel((200,155)) == start.getpixel((400,300)), 'scale curve missing'
    print('PASS',target,'CPU/GPU particles, prewarm, color ramp, atlas frames and WebGL restoration')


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
    print("PART_LAB=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(oracle), '--quit-after', '5'])
    trace = json.loads(next(line[9:] for line in log.splitlines() if line.startswith('PART_LAB=')))
    (root / 'oracle.json').write_text(json.dumps(trace), 'utf8')
    for target in ['module', *targets]:
        out = root / target
        result = project_build(game, out, target, renderer='webgl3d')
        assert result['status'] == 'built', result['issues']
        assert {'particles3d', 'ramps3d'}.issubset(result['features'])
        if target == 'module':
            subprocess.run(['node', HOME / 'tests/spatial_particles.mjs', out / 'payload/game.mjs',
                            root / 'oracle.json'], cwd=HOME, check=True)
        else:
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
    with TemporaryDirectory(prefix='particle3d-', dir=work) as temp:
        run(Path(temp), (['browser'] if args.chrome or args.mini else []) +
            (['wechat', 'douyin', 'taptap'] if args.mini else []))
