"""Build a script-free CSG operand tree through Godot and exercise its baked mesh."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from cli import project_build
from source import HOME, STOCK, import_assets, invoke, toolcheck


def fixture(game):
    game.mkdir()
    (game/'project.godot').write_text('''config_version=5
[application]
config/name="Static CSG"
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
[sub_resource type="StandardMaterial3D" id="Green"]
shading_mode = 0
albedo_color = Color(0,1,0,1)
[sub_resource type="StandardMaterial3D" id="Blue"]
shading_mode = 0
albedo_color = Color(0,0,1,1)
[sub_resource type="BoxMesh" id="Block"]
size = Vector3(1.1,0.6,0.4)
material = SubResource("Blue")
[sub_resource type="Curve3D" id="Rail"]
_data = {
"points": PackedVector3Array(0,0,0, 0,0,0, -1,0,0, 0,0,0, 0,0,0, 1,0,0),
"tilts": PackedFloat32Array(0,0)
}
point_count = 2
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Eye" type="Camera3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,0,6)
projection = 1
size = 6.0
current = true
[node name="Sun" type="DirectionalLight3D" parent="."]
[node name="Defaults" type="Node3D" parent="."]
position = Vector3(20, 0, 0)
[node name="Cube" type="CSGBox3D" parent="Defaults"]
[node name="Ball" type="CSGSphere3D" parent="Defaults"]
[node name="Pin" type="CSGCylinder3D" parent="Defaults"]
[node name="Ring" type="CSGTorus3D" parent="Defaults"]
[node name="Rim" type="CSGTorus3D" parent="Defaults"]
sides = 24
[node name="Wedge" type="CSGPolygon3D" parent="Defaults"]
[node name="Group" type="CSGCombiner3D" parent="Defaults"]
[node name="Child" type="CSGBox3D" parent="Defaults/Group"]
[node name="Gate" type="CSGCombiner3D" parent="."]
position = Vector3(-2.5,1,0)
[node name="Panel" type="CSGBox3D" parent="Gate"]
size = Vector3(2,2,0.5)
material = SubResource("Red")
[node name="Window" type="CSGBox3D" parent="Gate"]
operation = 2
size = Vector3(1,1,2)
material = SubResource("Red")
[node name="Hidden" type="CSGBox3D" parent="Gate"]
visible = false
material = SubResource("Green")
[node name="Ball" type="CSGSphere3D" parent="."]
position = Vector3(0,1,0)
radius = 0.85
radial_segments = 16
rings = 8
[node name="Cut" type="CSGBox3D" parent="."]
position = Vector3(2.5,1,0)
size = Vector3(2,2,1)
material = SubResource("Green")
[node name="Half" type="CSGBox3D" parent="Cut"]
operation = 1
position = Vector3(0.5,0,0)
size = Vector3(1,3,2)
material = SubResource("Green")
[node name="Tile" type="CSGMesh3D" parent="."]
position = Vector3(-2.5,-1.5,0)
mesh = SubResource("Block")
[node name="Ring" type="CSGTorus3D" parent="."]
position = Vector3(0,-1.5,0)
rotation_degrees = Vector3(90,0,0)
outer_radius = 0.8
inner_radius = 0.45
sides = 12
ring_sides = 8
material = SubResource("Green")
[node name="Wedge" type="CSGPolygon3D" parent="."]
position = Vector3(2.5,-1.5,0)
polygon = PackedVector2Array(-0.75,-0.5,0,0.5,0.75,-0.5)
depth = 0.4
material = SubResource("Red")
[node name="Pin" type="CSGCylinder3D" parent="."]
position = Vector3(1.25,-1.5,0)
radius = 0.2
height = 0.7
sides = 8
material = SubResource("Blue")
[node name="Beam" type="CSGPolygon3D" parent="."]
mode = 2
path_node = NodePath("../Track/Guide")
path_rotation = 2
path_rotation_accurate = true
path_interval = 0.25
polygon = PackedVector2Array(-0.2,-0.1,-0.2,0.1,0.2,0.1,0.2,-0.1)
material = SubResource("Blue")
[node name="Bar" type="CSGPolygon3D" parent="."]
position = Vector3(2.4,-2.6,0)
mode = 2
path_node = NodePath("%Guide")
path_local = true
path_interval = 0.5
polygon = PackedVector2Array(-0.2,-0.1,-0.2,0.1,0.2,0.1,0.2,-0.1)
material = SubResource("Green")
[node name="Track" type="Node3D" parent="."]
position = Vector3(0,-2.25,0)
[node name="Guide" type="Path3D" parent="Track"]
unique_name_in_owner = true
position = Vector3(0,-0.35,0)
curve = SubResource("Rail")
''','utf8')
    (game/'lab.gd').write_text('''extends Node3D
func _ready():
    $Gate.position.x += 0.25

func inspect_lab():
    var gate: CSGCombiner3D = $Gate
    var opening: CSGBox3D = $Gate/Window
    var ball: CSGSphere3D = $Ball
    var ring: CSGTorus3D = $Ring
    var wedge: CSGPolygon3D = $Wedge
    var pin: CSGCylinder3D = $Pin
    var tile: CSGMesh3D = $Tile
    var beam: CSGPolygon3D = $Beam
    var bar: CSGPolygon3D = $Bar
    var cube: CSGBox3D = $Defaults/Cube
    var torus: CSGTorus3D = $Defaults/Ring
    var group: CSGCombiner3D = $Defaults/Group
    var mesh := gate.bake_static_mesh()
    var cross_section := beam.bake_static_mesh().get_aabb()
    return [gate.is_root_shape(),opening.is_root_shape(),gate.get_meshes().size(),
        gate.position.x, opening.get_operation(), opening.get_size().z, mesh.get_surface_count(),
        ball.get_radius(), ball.get_radial_segments(), ring.get_ring_sides(), wedge.get_depth(),
        pin.get_sides(), tile.get_mesh().get_surface_count(), gate.get_meshes()[1] == mesh,
        opening.bake_static_mesh() == null, mesh.get_aabb().size.x,
        beam.get_mode(),beam.get_path_interval(),beam.get_path_rotation_accurate(),beam.is_path_local(),
        cross_section.position.y,cross_section.size.x,bar.is_path_local(),bar.bake_static_mesh().get_aabb().position.y,
        cube.bake_static_mesh().get_aabb().size.x, torus.bake_static_mesh().get_aabb().size.z,
        group.bake_static_mesh().get_aabb().size.y]
''','utf8')


def oracle(root):
    game=root/'game'
    import_assets(game,root/'profile',None)
    script=root/'oracle.gd'
    script.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    await process_frame
    print("CSG_LAB=",JSON.stringify(scene.inspect_lab()))
    quit()
''','utf8')
    log=invoke(STOCK,game,root/'profile',['--script',str(script),'--quit-after','8'])
    trace=json.loads(next(line[8:] for line in log.splitlines() if line.startswith('CSG_LAB=')))
    assert len(trace)==27 and min(trace[-3:])>0,trace
    (root/'oracle.json').write_text(json.dumps(trace),'utf8')


def pixels(root,target,native):
    from PIL import Image
    with Image.open(root/f'{target}-start.png') as start,Image.open(root/f'{target}-restored.png') as restored:
        assert start.size==restored.size==(800,600)
        assert start.tobytes()==restored.tobytes()
        probes={(175,200):(0,0,0),(105,200):(255,0,0),(240,200):(255,0,0),
                (600,200):(0,0,0),(700,200):(0,255,0),(150,450):(0,0,255),
                (400,450):(0,0,0),(460,450):(0,255,0),(650,450):(255,0,0),(525,450):(0,0,255),
                (400,560):(0,0,255),(640,560):(0,255,0),(520,560):(0,0,0),(400,300):(0,0,0)}
        for xy,rgb in probes.items():
            actual=start.getpixel(xy)[:3]
            assert max(abs(a-b) for a,b in zip(actual,rgb))<=3,(target,xy,actual,rgb)
        assert sum(start.getpixel((400,200))[:3])>90
        if native:
            with Image.open(root/'stock/start.png') as stock:
                for xy in probes:
                    a,b=stock.getpixel(xy)[:3],start.getpixel(xy)[:3]
                    assert max(abs(x-y) for x,y in zip(a,b))<=3,(target,xy,a,b)
                # Lighting differs across renderers. Compare coverage separately from color.
                a,b=stock.convert('RGB').tobytes(),start.convert('RGB').tobytes()
                diff=sum((max(a[i:i+3])>6)!=(max(b[i:i+3])>6) for i in range(0,len(a),3))
                assert diff<800,(target,diff)
                print('PASS original and exported CSG coverage, pixel mismatch',diff)
    print('PASS',target,'static CSG operations, shape material, hidden operand, motion and context recovery')


def check_tangents():
    from spatial import reconcile_generated_vertices
    def mesh(values, generated=True):
        return {'catalog':{'mesh':{'kind':'ArrayMesh','generated_csg':generated,'surfaces':[{'2':values}]}}}
    original=[1,0,0,1]
    for values,generated,equal in [
            ([1,.00005,0,1],True,True),([1,.00005,0,1],False,False),
            ([1,.00005,0,-1],True,False),([1,.0002,0,1],True,False),
            ([.99995,0,0,1],True,False),([1,0,0],True,False)]:
        other=mesh(values,generated)
        reconcile_generated_vertices(mesh(original),other)
        assert other['catalog']['mesh']['surfaces'][0]['2']==(original if equal else values)
    # A stock torus can land on different corners of the octahedral seam.
    from spatial import same_csg_directions
    edge=9.156111627817154e-05
    assert same_csg_directions([-edge,0,-1,-1],[edge,0,-1,-1],4)
    assert not same_csg_directions([-edge,0,-1,-1],[edge,0,-1,1],4)
    assert not same_csg_directions([-edge,0,-1],[edge,0,1],3)
    assert not same_csg_directions([-edge,0,-1],[.00012,0,-1],3)
    assert not same_csg_directions([1,0,0],[.99,0,0],3)
    assert not same_csg_directions([1,0,0],[1,float('nan'),0],3)
    def normal(x, generated):
        return {'catalog':{'mesh':{'kind':'ArrayMesh','generated_csg':generated,'surfaces':[{'1':[x,0,-1]}]}}}
    for generated in (False, True):
        edited,recorded=normal(0,generated),normal(-3.0518509447574615e-05,generated)
        reconcile_generated_vertices(edited,recorded)
        assert (edited==recorded)==generated
    print('PASS generated CSG normal and tangent precision, direction and handedness checks')


def run(root,targets=(),native=False):
    check_tangents()
    toolcheck()
    game=root/'game'
    fixture(game)
    oracle(root)
    for target in ['module',*targets]:
        out=root/target
        result=project_build(game,out,target,renderer='webgl3d')
        assert result['status']=='built',result['issues']
        assert 'csg3d' in result['features']
        assert not {'csg_runtime','csg_collision','physics3d'}.intersection(result['features'])
        assert not {'dist/spatial/'+name+'.js' for name in (
            'csg-runtime','csg-primitives','csg-boolean','csg-mesh','csg-collision','physics-concave'
        )}.intersection(result['modules']),result['modules']
        assert 'dist/spatial/grid-map.js' not in result['modules']
        if target=='module':
            subprocess.run(['node',HOME/'tests/spatial_csg.mjs',out/'payload/game.mjs',
                            root/'oracle.json'],cwd=HOME,check=True)
        else:
            subprocess.run(['node',HOME/'compat/spatial.cjs',out/'payload',target,'--restore'],
                           cwd=HOME,check=True,timeout=150,env=dict(os.environ,GDMINI_CAPTURE=str(root)))
            if native and target=='browser':
                sys.path.insert(0,str(HOME/'compat/p6'))
                import canvas
                canvas.native(game,root/'stock',[800,600],[dict(name='start')])
            pixels(root,target,native)
    scene=(game/'main.tscn').read_text('utf8')
    (game/'main.tscn').write_text(scene.replace('../Track/Guide','../Unavailable'),'utf8')
    rejected=project_build(game,root/'missing-path','module',renderer='webgl3d')
    assert any(i['code']=='SCENE_FEATURE' and 'path_node' in i['feature'] for i in rejected['issues']),rejected['issues']
    # The editor may generate a preview before the custom reader runs. Never
    # send invalid path intervals to the native tessellator during import.
    from unittest.mock import patch
    from csg_bindings import invalid_path_intervals
    files={'res://main.tscn':game/'main.tscn'}
    with patch('source.import_assets', side_effect=AssertionError('invalid CSG reached Godot import')):
        for index,step in enumerate(('0.0','-1.0','nan','inf')):
            (game/'main.tscn').write_text(scene.replace('path_interval = 0.25','path_interval = '+step),'utf8')
            rejected=project_build(game,root/f'bad-interval-{index}','module',renderer='webgl3d')
            assert any(i['code']=='SCENE_FEATURE' and 'path_interval' in i['feature'] and
                       i['where']=='res://main.tscn#Beam' for i in rejected['issues']),rejected['issues']
    (game/'main.tscn').write_text(scene.replace('path_interval = 0.25','path_interval = 0.0').replace(
        'mode = 2','mode = 0')+'\n; path_interval = 0\n','utf8')
    assert not invalid_path_intervals(files)
    (game/'main.tscn').write_text(scene,'utf8')
    print('PASS invalid CSG path and interval rejected at export')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    parser.add_argument('--native-window',action='store_true')
    args=parser.parse_args()
    work=HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='csg3d-',dir=work) as temp:
        run(Path(temp),(['browser'] if args.chrome or args.mini or args.native_window else [])+
            (['wechat','douyin','taptap'] if args.mini else []),args.native_window)
