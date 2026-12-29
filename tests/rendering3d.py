"""Small Compatibility scene, stock mesh data, real export and WebGL pixel contracts."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, toolcheck


def fixture(root):
    from PIL import Image
    root.mkdir()
    # Constant tangent-space normal and packed occlusion/roughness/metallic.
    Image.new('RGB', (4, 4), (128, 128, 255)).save(root / 'normal.png')
    Image.new('RGB', (4, 4), (230, 150, 40)).save(root / 'orm.png')
    (root / 'project.godot').write_text('''config_version=5
[application]
config/name="Light Lab"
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
    (root / 'lab.gd').write_text('''extends Node3D

var probe: Array

func _ready():
    var lamp: OmniLight3D = $Omni
    lamp.set_param(Light3D.PARAM_ENERGY, 0.8)
    var spot: SpotLight3D = $Spot
    spot.set_param(Light3D.PARAM_SPOT_ANGLE, 18.0)
    var plate: MeshInstance3D = $Point
    plate.set_layer_mask_value(1, false)
    plate.set_layer_mask_value(2, true)
    var mat := StandardMaterial3D.new()
    mat.set_feature(BaseMaterial3D.FEATURE_EMISSION, true)
    mat.set_emission(Color(0.5,0.2,0.1,1.0))
    $Emissive.material_override = mat
    var mesh := CylinderMesh.new()
    mesh.radial_segments = 8
    mesh.rings = 1
    mesh.cap_bottom = false
    var arrays := mesh.get_mesh_arrays()
    var tool := SurfaceTool.new()
    tool.begin(Mesh.PRIMITIVE_TRIANGLES)
    tool.add_vertex(Vector3.ZERO)
    tool.add_vertex(Vector3.RIGHT)
    tool.add_vertex(Vector3.UP)
    probe = [lamp.get_param(Light3D.PARAM_ENERGY), spot.spot_angle,
        plate.get_layer_mask_value(2), mat.emission_enabled, mesh.get_faces().size(),
        arrays[Mesh.ARRAY_VERTEX].size(), arrays[Mesh.ARRAY_TANGENT].size(), tool.commit().get_faces().size()]
''', 'utf8')
    (root / 'lighting.gdshader').write_text('''shader_type spatial;
render_mode ambient_light_disabled;
void fragment() { ALBEDO = vec3(1.0); }
void light() {
    if (LIGHT_IS_DIRECTIONAL) {
        DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION / PI;
    }
}
''', 'utf8')
    (root / 'mask.gdshader').write_text('''shader_type spatial;
render_mode unshaded;
void fragment() {
    ALBEDO = vec3(0.08, 0.2, 0.9);
    ALPHA = UV.x;
    ALPHA_SCISSOR_THRESHOLD = 0.5;
}
''', 'utf8')
    scene = '''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="Shader" path="res://lighting.gdshader" id="2"]
[ext_resource type="Shader" path="res://mask.gdshader" id="3"]
[ext_resource type="Texture2D" path="res://normal.png" id="4"]
[ext_resource type="Texture2D" path="res://orm.png" id="5"]
[sub_resource type="Environment" id="Env"]
background_mode = 1
background_color = Color(0.02, 0.04, 0.06, 1)
ambient_light_source = 1
fog_enabled = true
fog_mode = 1
fog_density = 1.0
fog_depth_begin = 7.5
fog_depth_end = 9.5
fog_light_color = Color(0.4, 0.5, 0.8, 1)
[sub_resource type="StandardMaterial3D" id="Flat"]
diffuse_mode = 1
specular_mode = 2
[sub_resource type="ShaderMaterial" id="Custom"]
shader = ExtResource("2")
[sub_resource type="ShaderMaterial" id="Mask"]
shader = ExtResource("3")
[sub_resource type="StandardMaterial3D" id="NoFog"]
shading_mode = 0
disable_fog = true
albedo_color = Color(0.8, 0.1, 0.7, 1)
[sub_resource type="ORMMaterial3D" id="Orm"]
orm_texture = ExtResource("5")
normal_enabled = true
normal_texture = ExtResource("4")
albedo_color = Color(0.8, 0.9, 1, 1)
emission_enabled = true
emission = Color(0.05, 0.3, 0.1, 1)
ao_enabled = true
rim_enabled = true
rim = 0.08
clearcoat_enabled = true
clearcoat = 0.15
backlight_enabled = true
backlight = Color(0.1, 0.2, 0.3, 1)
uv1_offset = Vector3(0.25, 0.5, 0)
texture_filter = 2
[sub_resource type="StandardMaterial3D" id="Prepass"]
transparency = 4
metallic = 0.3
roughness = 0.4
albedo_color = Color(0.4, 0.7, 1, 1)
[sub_resource type="StandardMaterial3D" id="Cutout"]
transparency = 2
alpha_scissor_threshold = 0.2
billboard_mode = 1
billboard_keep_scale = true
grow = true
grow_amount = 0.01
[sub_resource type="QuadMesh" id="Plate"]
size = Vector2(1.8, 1.7)
material = SubResource("Flat")
[sub_resource type="QuadMesh" id="Caster"]
size = Vector2(0.5, 0.5)
material = SubResource("Mask")
[sub_resource type="CylinderMesh" id="Cylinder"]
top_radius = 0.3
bottom_radius = 0.7
radial_segments = 12
rings = 2
height = 1.5
material = SubResource("Orm")
[sub_resource type="CapsuleMesh" id="Capsule"]
radial_segments = 8
rings = 3
radius = 0.45
height = 1.6
material = SubResource("Prepass")
[sub_resource type="TorusMesh" id="Torus"]
inner_radius = 0.35
outer_radius = 0.8
rings = 12
ring_segments = 8
material = SubResource("Cutout")
[sub_resource type="PrismMesh" id="Prism"]
size = Vector3(1.6, 1.35, 1.2)
left_to_right = 0.25
subdivide_width = 2
subdivide_height = 1
subdivide_depth = 2
[sub_resource type="PlaneMesh" id="Plane"]
size = Vector2(1.5, 3)
orientation = 0
subdivide_width = 2
subdivide_depth = 1
center_offset = Vector3(0.1, 0.2, 0.3)
flip_faces = true
[sub_resource type="BoxMesh" id="Box"]
size = Vector3(1.2, 2.6, 3)
subdivide_width = 2
subdivide_height = 1
[sub_resource type="SphereMesh" id="Sphere"]
is_hemisphere = true
height = 1.5
radius = 0.7
radial_segments = 8
rings = 5
[sub_resource type="StandardMaterial3D" id="Vertex"]
shading_mode = 0
vertex_color_use_as_albedo = true
[sub_resource type="QuadMesh" id="Dot"]
size = Vector2(0.12, 0.12)
material = SubResource("Vertex")
[sub_resource type="MultiMesh" id="Batch"]
transform_format = 1
use_colors = true
instance_count = 2
mesh = SubResource("Dot")
buffer = PackedFloat32Array(1, 0, 0, -0.25, 0, 1, 0, 1, 0, 0, 1, 0.25, 1, 0, 0, 1, 1, 0, 0, 0.25, 0, 1, 0, 1, 0, 0, 1, 0.25, 0, 0, 1, 1)
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Batch" type="MultiMeshInstance3D" parent="."]
multimesh = SubResource("Batch")
[node name="Camera" type="Camera3D" parent="."]
position = Vector3(0, 0, 5)
projection = 1
size = 6.0
current = true
[node name="World" type="WorldEnvironment" parent="."]
environment = SubResource("Env")
[node name="ShadowOnly" type="MeshInstance3D" parent="."]
position = Vector3(-2.5, 2, 1)
mesh = SubResource("Caster")
cast_shadow = 3
[node name="Red" type="DirectionalLight3D" parent="."]
light_color = Color(1, 0, 0, 1)
light_energy = 0.24
light_cull_mask = 1
shadow_enabled = true
[node name="Green" type="DirectionalLight3D" parent="."]
light_color = Color(0, 1, 0, 1)
light_energy = 0.24
light_cull_mask = 1
[node name="Subtract" type="DirectionalLight3D" parent="."]
light_color = Color(1, 0, 0, 1)
light_energy = 0.04
light_negative = true
light_cull_mask = 1
[node name="Omni" type="OmniLight3D" parent="."]
position = Vector3(-1, 2, 1.4)
light_color = Color(1, 0, 0, 1)
light_cull_mask = 2
omni_range = 2.25
[node name="Spot" type="SpotLight3D" parent="."]
position = Vector3(1, 2, 1.5)
light_color = Color(0, 1, 0, 1)
light_cull_mask = 4
spot_range = 3.5
[node name="Shapes" type="DirectionalLight3D" parent="."]
rotation = Vector3(-0.5, 0.3, 0)
light_energy = 0.7
light_cull_mask = 16
'''
    for name, x, y, z, layer, material in (
        ('Combined', -3, 2, 0, 1, ''), ('Point', -1, 2, 0, 1, ''),
        ('Cone', 1, 2, 0, 4, ''), ('Custom', 3, 2, 0, 1, 'Custom'),
        ('Emissive', -3, 0, 0, 8, ''), ('Cutout', -1, 0, 0, 8, 'Mask'),
        ('Fog', 1, 0, -5, 8, ''), ('Clear', 3, 0, -5, 8, 'NoFog'),
    ):
        scene += f'''[node name="{name}" type="MeshInstance3D" parent="."]
position = Vector3({x}, {y}, {z})
layers = {layer}
mesh = SubResource("Plate")
'''
        if material:
            scene += f'material_override = SubResource("{material}")\n'
    for i, name in enumerate(('Cylinder', 'Capsule', 'Torus', 'Prism', 'Plane', 'Box', 'Sphere')):
        scene += f'''[node name="{name}" type="MeshInstance3D" parent="."]
position = Vector3({i*2-3}, -2, 0)
layers = 16
mesh = SubResource("{name}")
'''
        if i >= 4:
            scene += 'visible = false\n'
    (root / 'main.tscn').write_text(scene, 'utf8')


def pixels(directory, target):
    from PIL import Image
    with Image.open(directory / f'{target}-start.png') as start, Image.open(directory / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800, 600)
        assert start.tobytes() == restored.tobytes(), 'context restore changed the static scene'
        def sample(x, y, expected, image=start):
            actual = image.getpixel((x, y))[:3]
            assert max(abs(a-b) for a, b in zip(actual, expected)) <= 3, (x, y, actual, expected)
        sample(100, 100, (124, 134, 0))  # two additive and one subtractive directional light
        # The shadow-only quad's left half is clipped. Its right half blocks
        # only the red sun, unless every framebuffer format was rejected.
        sample(137, 100, (124, 134, 0))
        sample(163, 100, (0, 134, 0))
        if target == 'taptap':
            for mode in ('16', 'rgba', 'none', 'missing'):
                with Image.open(directory / f'{target}-shadow-{mode}.png') as image:
                    sample(137, 100, (124, 134, 0), image)
                    sample(163, 100, (124 if mode in ('none', 'missing') else 0, 134, 0), image)
        sample(700, 100, (124, 134, 0))  # custom light(), same result
        sample(300, 100, (171, 0, 0))
        sample(500, 100, (0, 207, 0))
        sample(570, 100, (0, 0, 0))      # outside the spot cone
        sample(375, 200, (255, 0, 0))    # MultiMesh transforms and colors
        sample(425, 200, (0, 0, 255))
        sample(100, 300, (128, 51, 26))
        sample(250, 300, (102, 128, 204)) # alpha cutout reveals the fogged solid background
        sample(350, 300, (80, 124, 243))
        sample(500, 300, (102, 128, 204))
        sample(700, 300, (204, 26, 179))
        for x in (100, 300, 500, 700):
            colors = start.crop((x-80, 410, x+80, 590)).getcolors(30000)
            assert colors and len(colors) >= 2, (x, 'missing primitive')
    print('PASS', target, 'light masks, per-light shader, fog, emission, alpha scissor and WebGL restore')


def run(root, targets):
    toolcheck()
    project = root / 'game'
    fixture(project)
    for target in ['module', *targets]:
        out = root / target
        result = project_build(project, out, target, renderer='webgl3d', compact_3d=True)
        assert result['status'] == 'built', result['issues']
        modules = result['modules']
        assert modules['dist/spatial/mesh-data.js'] and modules['dist/spatial/surface-tool.js']
        assert modules['dist/spatial/multi-mesh.js']
        if target != 'module':
            assert modules['dist/spatial/instance-gpu.js']
        if target == 'module':
            for name in ('animation', 'clips', 'tracks', 'playback', 'skeleton', 'skin-gpu', 'morph',
                         'particles', 'particle-parameters', 'ramps'):
                assert not modules.get(f'dist/spatial/{name}.js'), (name, 'unexpected optional feature')
            subprocess.run(['node', HOME / 'tests/rendering3d.mjs', out / 'payload/game.mjs'], cwd=HOME, check=True)
        else:
            extra = ['--shadow-fallbacks'] if target == 'taptap' else []
            subprocess.run(['node', HOME / 'compat/spatial.cjs', out / 'payload', target, '--restore', *extra],
                           cwd=HOME, check=True, timeout=150, env=dict(os.environ, GDMINI_CAPTURE=str(root)))
            pixels(root, target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true', help='compare WebGL pixels in headless Chrome')
    parser.add_argument('--mini', action='store_true', help='also check the three mini-game SDK shims')
    args = parser.parse_args()
    work = HOME / '.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='render-', dir=work) as temp:
        run(Path(temp), (['browser'] if args.chrome or args.mini else []) +
            (['wechat', 'douyin', 'taptap'] if args.mini else []))
