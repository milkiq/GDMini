"""Path3D scene import, mutable 3D curves and moving mesh transforms."""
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
    tile=Image.new('RGB',(64,64))
    tile.putdata([(x*4,y*4,190) if min(x,y,63-x,63-y)<6 else (0,0,255)
                  for y in range(64) for x in range(64)])
    tile.save(game/'tile.png')
    (game / 'project.godot').write_text('''config_version=5
[application]
config/name="Path Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=800
window/size/viewport_height=600
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0,0,0,1)
''', 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="Texture2D" path="res://tile.png" id="2"]
[sub_resource type="StandardMaterial3D" id="Blue"]
shading_mode = 0
albedo_texture = ExtResource("2")
texture_filter = 0
[sub_resource type="QuadMesh" id="Tile"]
material = SubResource("Blue")
size = Vector2(0.64,0.64)
[sub_resource type="Curve3D" id="Track"]
bake_interval = 0.35
_data = {
"points": PackedVector3Array(-1,-1,-0.5, 1,1,0.5, -3,0,0, -0.4,-1,0.7, 0.4,1,-0.7, 0,2,-1, -0.8,0.2,1.1, 0.8,-0.2,-1.1, 3,0,0),
"tilts": PackedFloat32Array(-0.2,0.6,1.0)
}
point_count = 3
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Eye" type="Camera3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,0,6)
projection = 1
size = 6.0
current = true
[node name="Road" type="Path3D" parent="."]
curve = SubResource("Track")
[node name="Vehicle" type="PathFollow3D" parent="Road"]
progress = 2.2
h_offset = 0.1
v_offset = 0.25
[node name="Tile" type="MeshInstance3D" parent="Road/Vehicle"]
mesh = SubResource("Tile")
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D

var trace = []
var changes = 0

func record(v: Vector3):
    trace.append_array([v.x,v.y,v.z])

func pose(t: Transform3D):
    record(t.origin)
    record(t.basis.x)
    record(t.basis.y)
    record(t.basis.z)

func changed():
    changes += 1

func _ready():
    var path: Path3D = $Road
    var vehicle: PathFollow3D = $Road/Vehicle
    var curve: Curve3D = path.curve
    path.curve_changed.connect(changed)
    pose(vehicle.transform)
    trace.append_array([curve.point_count,curve.bake_interval,curve.get_baked_length(),curve.get_baked_points().size(),
        curve.get_baked_up_vectors().size(),curve.get_baked_tilts()[3],curve.tessellate().size(),curve.tessellate_even_length().size()])
    record(curve.get_point_position(2))
    record(curve.get_point_in(1))
    record(curve.get_point_out(0))
    record(curve.sample(0,0.21))
    record(curve.samplef(1.6))
    record(curve.sample_baked(3.5,true))
    record(curve.get_closest_point(Vector3(1.2,0,-0.3)))
    trace.append(curve.get_closest_offset(Vector3(1.2,0,-0.3)))
    record(curve.sample_baked_up_vector(4.5,true))
    pose(curve.sample_baked_with_rotation(4.5,true,true))
    pose(PathFollow3D.correct_posture(vehicle.transform, PathFollow3D.ROTATION_XY))
    vehicle.scale = Vector3(2,1,0.5)
    vehicle.progress_ratio = 0.43
    for mode in [PathFollow3D.ROTATION_NONE,PathFollow3D.ROTATION_Y,PathFollow3D.ROTATION_XY,
            PathFollow3D.ROTATION_XYZ,PathFollow3D.ROTATION_ORIENTED]:
        vehicle.rotation_mode = mode
        pose(vehicle.transform)
    vehicle.use_model_front = true
    vehicle.tilt_enabled = false
    vehicle.cubic_interp = false
    vehicle.progress = -1.7
    trace.append_array([vehicle.progress,vehicle.progress_ratio])
    pose(vehicle.transform)
    vehicle.progress_ratio = -2.0
    trace.append_array([vehicle.progress,vehicle.progress_ratio])
    vehicle.loop = false
    vehicle.progress_ratio = -0.4
    trace.append(vehicle.progress)
    curve.closed = true
    trace.append_array([curve.get_baked_length(),curve.get_baked_tilts().size(),curve.is_closed()])
    record(curve.samplef(2.25))
    record(curve.sample_baked_up_vector(13.2))
    curve.set_point_tilt(1,-0.9)
    curve.set_point_in(1,Vector3(-2,-1,0))
    curve.set_point_out(0,Vector3(0,1,-2))
    curve.set_point_position(1,Vector3(0,2.5,0))
    vehicle.progress = 3.4
    pose(vehicle.transform)
    var copy: Curve3D = curve.duplicate()
    copy.up_vector_enabled = false
    trace.append_array([copy.get_baked_length(),copy.get_point_tilt(1),copy.get_baked_up_vectors().size()])
    copy.remove_point(1)
    copy.clear_points()
    trace.append_array([copy.point_count,curve.point_count])
    var line = Curve3D.new()
    line.add_point(Vector3(3,0,0))
    line.add_point(Vector3(-3,0,0),Vector3.ZERO,Vector3.ZERO,0)
    path.set_curve(line)
    vehicle.scale = Vector3.ONE
    vehicle.rotation_mode = PathFollow3D.ROTATION_NONE
    vehicle.progress = 4.0
    vehicle.h_offset = 0.5
    vehicle.v_offset = 1.0
    record(vehicle.position)
    line.set_point_position(1,Vector3(3,1,0))
    record(vehicle.position)
    line.set_point_position(1,Vector3(3,0,0))
    record(vehicle.position)
    trace.append(changes)
''', 'utf8')


def pixels(root,target,native=False):
    from PIL import Image,ImageChops
    with Image.open(root / f'{target}-start.png') as start, Image.open(root / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800,600)
        assert start.tobytes() == restored.tobytes()
        def check(x,y,rgb):
            actual=start.getpixel((x,y))[:3]
            assert max(abs(a-b) for a,b in zip(actual,rgb))<=3,(target,x,y,actual,rgb)
        check(550,200,(0,0,255))
        check(521,200,(12,128,190))
        for xy in ((500,200),(550,250),(400,300),(150,200),(650,300)):
            check(*xy,(0,0,0))
        if native:
            with Image.open(root/'stock/start.png') as stock:
                a,b=stock.convert('RGB'),start.convert('RGB')
                assert a.getbbox()==b.getbbox()
                peak=max(hi for lo,hi in ImageChops.difference(a,b).getextrema())
                assert peak<=8,(target,peak)
                print('PASS native vs packaged PathFollow3D silhouette, max RGB difference',peak)
    print('PASS',target,'path transforms and WebGL restoration')


def oracle(root):
    game=root/'game'
    import_assets(game,root/'profile',None)
    source=root/'oracle.gd'
    source.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    print("PATH_LAB=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log=invoke(STOCK,game,root/'profile',['--script',str(source),'--quit-after','5'])
    trace=json.loads(next(line[9:] for line in log.splitlines() if line.startswith('PATH_LAB=')))
    assert len(trace)>140,trace
    (root/'oracle.json').write_text(json.dumps(trace),'utf8')


def run(root,targets=(),native=False):
    toolcheck()
    game=root/'game'
    fixture(game)
    oracle(root)
    for target in ['module',*targets]:
        out=root/target
        result=project_build(game,out,target,renderer='webgl3d')
        assert result['status']=='built',result['issues']
        assert 'path3d' in result['features'] and 'physics3d' not in result['features'],result['features']
        assert not set(result['modules']).intersection({'dist/spatial/physics-bodies.js',
            'dist/spatial/physics-geometry.js','dist/spatial/physics-objects.js','dist/spatial/particles.js',
            'dist/spatial/grid-map.js','dist/spatial/csg.js'})
        if target=='module':
            subprocess.run(['node',HOME/'tests/spatial_path.mjs',out/'payload/game.mjs',
                            root/'oracle.json'],cwd=HOME,check=True)
        else:
            subprocess.run(['node',HOME/'compat/spatial.cjs',out/'payload',target,'--restore'],
                           cwd=HOME,check=True,timeout=150,env=dict(os.environ,GDMINI_CAPTURE=str(root)))
            if native and target=='browser':
                sys.path.insert(0,str(HOME/'compat/p6'))
                import canvas
                canvas.native(game,root/'stock',[800,600],[dict(name='start')])
            pixels(root,target,native)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    parser.add_argument('--native-window',action='store_true')
    args=parser.parse_args()
    work=HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='path3d-',dir=work) as temp:
        run(Path(temp),(['browser'] if args.chrome or args.mini or args.native_window else [])+
            (['wechat','douyin','taptap'] if args.mini else []),args.native_window)
