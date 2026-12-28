"""GridMap reading, dynamic MeshLibrary operations and WebGL instanced drawing."""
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
config/name="Grid Lab"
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
    (game / 'palette.tres').write_text('''[gd_resource type="MeshLibrary" format=3]
[ext_resource type="Texture2D" path="res://tile.png" id="1"]
[sub_resource type="StandardMaterial3D" id="Red"]
shading_mode = 0
albedo_color = Color(1,0,0,1)
[sub_resource type="BoxMesh" id="Bar"]
material = SubResource("Red")
size = Vector3(1.4,0.6,0.5)
[sub_resource type="StandardMaterial3D" id="Blue"]
shading_mode = 0
albedo_texture = ExtResource("1")
texture_filter = 0
[sub_resource type="BoxMesh" id="Tile"]
material = SubResource("Blue")
size = Vector3(0.7,0.7,0.5)
[resource]
item/2/name = "Bar"
item/2/category = "Obstacles"
item/2/mesh = SubResource("Bar")
item/2/mesh_cast_shadow = 0
item/5/name = "Tile"
item/5/mesh = SubResource("Tile")
item/5/mesh_transform = Transform3D(1,0,0,0,1,0,0,0,1,0.25,0,0)
''', 'utf8')
    (game / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="1"]
[ext_resource type="MeshLibrary" path="res://palette.tres" id="2"]
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Eye" type="Camera3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,0,6)
projection = 1
size = 6.0
current = true
[node name="Board" type="GridMap" parent="."]
mesh_library = ExtResource("2")
cell_center_z = false
data = {
"cells": PackedInt32Array(65535,0,2,0,0,65538,-1,0,5,1,0,2)
}
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D
var trace: Array = []
func _ready():
    var board: GridMap = $Board
    var tiles := board.get_mesh_library()
    var empty := MeshLibrary.new()
    empty.create_item(12)
    empty.set_item_name(12, "Bridge")
    var sample := GridMap.new()
    sample.cell_size = Vector3(1.5,1,2)
    sample.cell_center_y = false
    sample.set_octant_size(4)
    sample.set_cell_item(Vector3i(-5,2,3),12,17)
    sample.set_cell_item(Vector3i(1,0,0),12)
    sample.set_collision_layer_value(7,true)
    var zone := AABB(Vector3(-6,-1,-1),Vector3(12,4,3))
    var location := Vector3i(-5,2,3)
    trace = [tiles.get_item_count(), tiles.get_item_list()[0], tiles.get_item_list()[1],
        tiles.find_item_by_name("Bar"), tiles.get_item_name(5), tiles.get_item_category(2),
        tiles.get_item_mesh_cast_shadow(2), tiles.get_last_unused_item_id(),
        board.get_used_cells().size(), board.get_used_cells_by_item(2).size(),
        board.get_cell_item(Vector3i(-1,-1,0)), board.get_cell_item_orientation(Vector3i.ZERO),
        board.get_cell_item_basis(Vector3i.ZERO).x.y, board.map_to_local(Vector3i.ZERO).z,
        board.get_meshes().size(), tiles.get_item_mesh_transform(5).origin.x,
        empty.find_item_by_name("Bridge"), sample.local_to_map(Vector3(-0.1,1.2,2.1)).x,
        sample.map_to_local(location).x, sample.map_to_local(location).y,
        sample.get_octant_coords_from_cell_coords(location).x,
        sample.get_used_octants_by_item(12).size(), sample.get_used_cells_in_octant(location).size(),
        sample.get_octants_in_bounds(zone).size(), sample.get_used_octants_in_bounds(zone).size(),
        sample.get_collision_layer(), sample.get_collision_layer_value(7)]
    for i in range(24):
        var basis := board.get_basis_with_orthogonal_index(i)
        trace.append(board.get_orthogonal_index_from_basis(basis))
        trace.append(basis.x.x + basis.x.y*2 + basis.x.z*3 + basis.y.x*5 + basis.y.y*10 + basis.y.z*15)
    sample.clear()
    trace.append(sample.get_used_cells().size())
    sample.free()
    tiles.create_item(10)
    tiles.set_item_mesh(10,tiles.get_item_mesh(5))
    tiles.set_item_mesh_transform(10,tiles.get_item_mesh_transform(5))
    board.set_cell_item(Vector3i(1,0,0),GridMap.INVALID_CELL_ITEM)
    board.set_cell_item(Vector3i(0,-1,0),10,3)
    trace.append(board.get_cell_item(Vector3i(1,0,0)))
    trace.append(board.get_cell_item(Vector3i(0,-1,0)))
    trace.append(board.get_meshes().size())
''', 'utf8')


def pixels(root,target,native=False):
    from PIL import Image,ImageChops
    with Image.open(root / f'{target}-start.png') as start, Image.open(root / f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800,600)
        assert start.tobytes() == restored.tobytes()
        def check(x,y,rgb):
            actual=start.getpixel((x,y))[:3]
            assert max(abs(a-b) for a,b in zip(actual,rgb))<=3,(target,x,y,actual,rgb)
        for xy in ((300,200),(245,200),(500,200),(500,145)):
            check(*xy,(255,0,0))
        check(300,400,(12,64,190))
        for xy in ((350,400),(500,450)):
            check(*xy,(0,0,255))
        for xy in ((300,145),(445,200),(700,200),(280,400),(500,380)):
            check(*xy,(0,0,0))
        if native:
            with Image.open(root/'stock/start.png') as stock:
                a,b=stock.convert('RGB'),start.convert('RGB')
                assert a.getbbox()==b.getbbox()
                peak=max(hi for lo,hi in ImageChops.difference(a,b).getextrema())
                assert peak<=8,(target,peak)
                print('PASS native vs packaged GridMap coverage, max RGB difference',peak)
    print('PASS',target,'instanced grid positions, orientations, per-item offsets, removal and WebGL restoration')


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
    print("GRID_LAB=",JSON.stringify(scene.trace))
    quit()
''', 'utf8')
    log=invoke(STOCK,game,root/'profile',['--script',str(source),'--quit-after','5'])
    trace=json.loads(next(line[9:] for line in log.splitlines() if line.startswith('GRID_LAB=')))
    assert len(trace)==79,trace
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
        assert 'grid3d' in result['features'] and 'physics3d' not in result['features'],result['features']
        assert 'navigation3d' not in result['features']
        assert not any(k.startswith('dist/spatial/navigation') for k in result['modules'])
        assert not set(result['modules']).intersection({'dist/spatial/physics-bodies.js',
            'dist/spatial/physics-geometry.js','dist/spatial/physics-objects.js','dist/spatial/particles.js'})
        if target=='module':
            subprocess.run(['node',HOME/'tests/spatial_grid.mjs',out/'payload/game.mjs',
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
    with TemporaryDirectory(prefix='grid3d-',dir=work) as temp:
        run(Path(temp),(['browser'] if args.chrome or args.mini or args.native_window else [])+
            (['wechat','douyin','taptap'] if args.mini else []),args.native_window)
