"""Compare a small interactive CSG scene in stock Godot and a real export."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from csg_bindings import csg_plan
from source import HOME, STOCK, import_assets, invoke, toolcheck


def check_linking():
    def linked(*events, node=True, collision=False, constructor=False, animation=False):
        config = {}
        scripts = {'CSGBox3D'} if constructor else set()
        compiler = SimpleNamespace(natives=scripts, rows=[('lab.gd', 'test', events)])
        nodes = [dict(type='CSGBox3D', name='Wall', props=[['use_collision', collision]])] if node else []
        assets = {}
        if animation:
            tracks = dict(k='Array', v=[dict(k='Array', v=[0, 'Wall:use_collision'])])
            assets['clip'] = dict(kind='Animation', props=[['gdmini_tracks', tracks]])
        natives = scripts | {n['type'] for n in nodes} | {item['kind'] for item in assets.values()}
        csg_plan(config, {'scene': dict(nodes=nodes)}, compiler, natives, assets)
        assert ('ConcavePolygonShape3D' in natives) == bool(config.get('csg_collision'))
        return set(config)

    assert linked(node=False) == set()
    assert linked(dict(op='write_call', function_name='size')) == {'csg3d'}
    assert linked(node=False, constructor=True) == {'csg3d', 'csg_runtime'}
    assert linked(dict(op='write_set_named', name='size')) == {'csg3d', 'csg_runtime'}
    assert linked(collision=True) == {'csg3d', 'csg_collision'}
    assert linked(dict(op='write_get_named', name='bake_collision_shape')) == {'csg3d', 'csg_collision'}
    assert 'csg_collision' in linked(animation=True)
    print('PASS independent CSG geometry and collision linking')


def fixture(game):
    game.mkdir()
    (game/'project.godot').write_text('''config_version=5
[application]
config/name="CSG Runtime"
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
''','utf8')
    (game/'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[sub_resource type="StandardMaterial3D" id="Red"]
shading_mode = 0
albedo_color = Color(1,0,0,1)
[sub_resource type="Curve3D" id="Rail"]
_data = {
"points": PackedVector3Array(0,0,0, 0,0,0, 0,0,0, 0,0,0, 0,0,0, 0,0,-2),
"tilts": PackedFloat32Array(0,0)
}
point_count = 2
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Eye" type="Camera3D" parent="."]
position = Vector3(0,0,6)
projection = 1
size = 6.0
current = true
[node name="Sun" type="DirectionalLight3D" parent="."]
[node name="Guide" type="Path3D" parent="."]
curve = SubResource("Rail")
[node name="Baked" type="CSGBox3D" parent="."]
position = Vector3(3,1,0)
material = SubResource("Red")
use_collision = true
collision_layer = 8
[node name="Half" type="CSGBox3D" parent="Baked"]
operation = 1
position = Vector3(0.25,0,0)
size = Vector3(0.5,2,2)
''','utf8')
    (game/'lab.gd').write_text('''extends Node3D
var gate: CSGCombiner3D
var wall: CSGBox3D
var hole: CSGBox3D
var ball: CSGSphere3D
var pin: CSGCylinder3D
var ring: CSGTorus3D
var poly: CSGPolygon3D
var tile: CSGMesh3D
var beam: CSGPolygon3D
var original: ArrayMesh
var early: bool

func _ready():
    gate = CSGCombiner3D.new()
    gate.use_collision = true
    gate.collision_layer = 2
    gate.set_collision_mask_value(7, true)
    gate.set_collision_priority(2.5)
    add_child(gate)
    wall = CSGBox3D.new()
    wall.size = Vector3(4,2,1)
    wall.material = $Baked.material
    gate.add_child(wall)
    hole = CSGBox3D.new()
    hole.set_operation(CSGShape3D.OPERATION_SUBTRACTION)
    hole.set_size(Vector3(1,1,3))
    hole.material = StandardMaterial3D.new()
    gate.add_child(hole)
    early = gate.bake_static_mesh() == null and gate.get_meshes().is_empty()
    ball = CSGSphere3D.new()
    ball.position = Vector3(-3,1,0)
    ball.radius = 0.75
    ball.set_radial_segments(16)
    ball.rings = 8
    add_child(ball)
    pin = CSGCylinder3D.new()
    pin.position = Vector3(-3,-1,0)
    pin.sides = 12
    pin.height = 1.25
    pin.cone = true
    add_child(pin)
    ring = CSGTorus3D.new()
    ring.position = Vector3(3,-1,0)
    ring.rotation_degrees.x = 90.0
    ring.inner_radius = 0.3
    ring.outer_radius = 0.7
    ring.sides = 12
    ring.ring_sides = 8
    add_child(ring)
    poly = CSGPolygon3D.new()
    poly.position = Vector3(-2,-2.5,0)
    poly.polygon = PackedVector2Array([Vector2(0,0), Vector2(0,1), Vector2(1,0)])
    poly.depth = 0.4
    add_child(poly)
    tile = CSGMesh3D.new()
    tile.position = Vector3(1.75,-2,0)
    tile.mesh = BoxMesh.new()
    add_child(tile)
    beam = CSGPolygon3D.new()
    beam.position = Vector3(-0.5,-2.5,0)
    beam.mode = CSGPolygon3D.MODE_PATH
    beam.path_node = NodePath("../Guide")
    beam.path_local = true
    beam.path_interval = 0.5
    add_child(beam)

func volume(mesh: ArrayMesh):
    var p := mesh.get_faces()
    var total := 0.0
    for i in range(0,p.size(),3):
        total -= p[i].dot(p[i+1].cross(p[i+2]))
    return total / 6.0

func hit(x: float, y: float, mask: int):
    var query := PhysicsRayQueryParameters3D.create(Vector3(x,y,4),Vector3(x,y,-4),mask)
    var result := get_world_3d().direct_space_state.intersect_ray(query)
    if result.is_empty():
        return [false]
    return [true,result.collider == gate, result.collider == $Baked, result.position.z,
        result.normal.z, result.shape, result.face_index >= 0]

func sample():
    var mesh := gate.bake_static_mesh()
    var collision := gate.bake_collision_shape()
    var trace := [early,gate.is_root_shape(),hole.is_root_shape(),hole.get_operation(),
        gate.get_meshes().size(),gate.get_meshes()[1] == mesh,hole.get_meshes().size(),
        hole.bake_static_mesh() == null,hole.bake_collision_shape() == null,
        gate.is_using_collision(),gate.get_collision_layer_value(2),gate.get_collision_mask(),
        gate.get_collision_priority(),collision is ConcavePolygonShape3D,
        collision.get_faces().size() == mesh.get_faces().size(),collision.is_backface_collision_enabled(),
        wall.get_aabb().size.x,hole.get_aabb().size.z,mesh.get_surface_count(),volume(mesh),
        mesh.get_aabb().size.x,gate.get_aabb().size.z,gate.is_calculating_tangents(),
        ball.get_radial_segments(),ball.get_rings(),pin.is_cone(),ring.get_ring_sides(),
        poly.get_mode(),beam.get_path_interval(),volume($Baked.bake_static_mesh())]
    for shape in [ball,pin,ring,poly,tile,beam]:
        var part: ArrayMesh = shape.bake_static_mesh()
        var box := part.get_aabb()
        trace.append_array([part.get_surface_count(), part.surface_get_array_len(0),
            part.surface_get_array_index_len(0), box.position.z, box.size.x, box.size.y,
            box.size.z, volume(part), shape.bake_collision_shape().get_faces().size()])
    trace.append_array(hit(0,0,2))
    trace.append_array(hit(1.5,0,2))
    trace.append_array(hit(1.5,0,1))
    trace.append_array(hit(3.3,1,8))
    return trace

func edit():
    original = gate.bake_static_mesh()
    wall.size.x = 5.0
    hole.position.x = 1.5
    gate.calculate_tangents = false
    gate.autosmooth = true
    ball.radius = 0.4
    pin.cone = false
    ring.sides = 16
    poly.mode = CSGPolygon3D.MODE_SPIN
    poly.spin_degrees = 180.0
    poly.spin_sides = 8
    tile.mesh.size = Vector3(1.5,0.5,0.25)
    beam.path_interval = 1.0
    $Guide.curve.set_point_position(1,Vector3(0,0,-3))
    var baked: CSGBox3D = $Baked
    baked.size = Vector3(2,1,1)
    $Baked/Half.operation = CSGShape3D.OPERATION_UNION
    return [gate.bake_static_mesh() == original, original.get_aabb().size.x]

func intersect():
    hole.operation = CSGShape3D.OPERATION_INTERSECTION
    gate.set_collision_layer_value(2,false)
    gate.set_collision_layer_value(4,true)

func finish():
    var out := [gate.bake_static_mesh() != original,volume(gate.bake_static_mesh()),
        gate.get_aabb().position.x,gate.get_aabb().size.x,gate.get_collision_layer()]
    out.append_array(hit(1.5,0,2))
    out.append_array(hit(1.5,0,8))
    return out
''','utf8')


def oracle(root):
    game=root/'game'
    import_assets(game,root/'profile',None)
    script=root/'oracle.gd'
    script.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var lab = load("res://main.tscn").instantiate()
    root.add_child(lab)
    for i in 3: await physics_frame
    var trace = [lab.sample(),lab.edit()]
    for i in 3: await physics_frame
    trace.append(lab.sample())
    lab.intersect()
    for i in 3: await physics_frame
    trace.append(lab.finish())
    print("CSG_RUNTIME=",JSON.stringify(trace))
    quit()
''','utf8')
    log=invoke(STOCK,game,root/'profile',['--script',str(script),'--fixed-fps','60','--quit-after','16'])
    trace=json.loads(next(line.split('=',1)[1] for line in log.splitlines() if line.startswith('CSG_RUNTIME=')))
    assert len(trace)==4 and len(trace[0])>90 and trace[1]==[True,4],trace
    (root/'oracle.json').write_text(json.dumps(trace),'utf8')


def run(root,targets=()):
    check_linking()
    toolcheck()
    fixture(root/'game')
    oracle(root)
    for target in ('module',*targets):
        out=root/target
        result=project_build(root/'game',out,target,renderer='webgl3d')
        assert result['status']=='built',result['issues']
        assert {'csg3d','csg_runtime','csg_collision','physics3d'}.issubset(result['features']),result['features']
        assert {'dist/spatial/csg-boolean.js','dist/spatial/physics-concave.js'}.issubset(result['modules'])
        if target=='module':
            subprocess.run(['node',HOME/'tests/spatial_csg_runtime.mjs',out/'payload/game.mjs',
                            root/'oracle.json'],cwd=HOME,check=True,timeout=20)
        else:
            from PIL import Image
            subprocess.run(['node',HOME/'compat/spatial.cjs',out/'payload',target,'--restore'],
                           cwd=HOME,check=True,timeout=90,env=dict(os.environ,GDMINI_CAPTURE=str(root)))
            with Image.open(root/f'{target}-start.png') as a, Image.open(root/f'{target}-restored.png') as b:
                assert a.tobytes()==b.tobytes() and a.size==(800,600)
                assert a.getpixel((400,300))[:3]==(0,0,0)
                assert a.getpixel((550,300))[:3]==(255,0,0)
            print('PASS',target,'runtime hole, wall material and context restoration')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    args=parser.parse_args()
    work=HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='csg-runtime-',dir=work) as temp:
        run(Path(temp),(['browser'] if args.chrome or args.mini else [])+
            (['wechat','douyin','taptap'] if args.mini else []))
