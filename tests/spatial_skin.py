"""A glTF 2.0 skin through stock Godot 4.8, Recorder, package delivery and WebGL2."""
import argparse
import os
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from io import BytesIO
import json
from pathlib import Path
import struct
from PIL import Image


def model(game, binary=True, textured=True):
    # Two independently bound plates. The left moves through a shape key
    # and the right moves through a joint, on the same mesh and animation.
    data = bytearray()
    views, accessors = [], []
    def view(payload):
        while len(data) % 4:
            data.append(0)
        views.append(dict(buffer=0, byteOffset=len(data), byteLength=len(payload)))
        data.extend(payload)
        return len(views)-1

    def field(rows, fmt='f', **fields):
        kinds = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}
        stride = len(rows[0])
        raw = b''.join(struct.pack('<'+fmt*stride, *row) for row in rows)
        accessors.append(dict(bufferView=view(raw), componentType={'f': 5126, 'H': 5123}[fmt],
                              type=kinds[stride], count=len(rows), **fields))
        return len(accessors)-1

    vertices = [(x+dx,y,0) for x in (-1,1) for dx,y in [(-.4,-.4),(.4,-.4),(.4,.4),(-.4,.4)]]
    attrs = {
        'POSITION': field(vertices, min=[-1.4,-.4,0], max=[1.4,.4,0]),
        'NORMAL': field([(0,0,1)]*8),
        'TEXCOORD_0': field([(0,1),(1,1),(1,0),(0,0)]*2),
        'JOINTS_0': field([(0,0,0,0)]*4+[(1,0,0,0)]*4,'H'),
        'WEIGHTS_0': field([(1,0,0,0)]*8),
    }
    if not binary:
        # Force the second group of four influences to contribute. The
        # anchor plate still follows Pivot, the moving plate mixes both.
        attrs['JOINTS_0'] = field([(0,0,0,0)]*8,'H')
        attrs['WEIGHTS_0'] = field([(.0625,.0625,.0625,.0625)]*8)
        attrs['JOINTS_1'] = field([(0,0,0,0)]*4+[(1,1,1,1)]*4,'H')
        attrs['WEIGHTS_1'] = field([(.1875,.1875,.1875,.1875)]*8)
    indices = field([(i,) for i in [0,1,2,0,2,3,4,5,6,4,6,7]],'H')
    inverse = field([(1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1) for x in (0,-1)])
    times = field([(0,), (1,), (2,)],min=[0],max=[2])
    offsets = field([(1,0,0), (1,1,0), (1,0,0)])
    surface = dict(metallicFactor=0,roughnessFactor=1)
    doc = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(name='Rig',nodes=[0,2])],
               nodes=[dict(name='Pivot',children=[1]),dict(name='Hand',translation=[1,0,0]),
                      dict(name='Plates',mesh=0,skin=0)],
               meshes=[dict(name='Panels',primitives=[dict(attributes=attrs,indices=indices,material=0)])],
               materials=[dict(name='Enamel',pbrMetallicRoughness=surface)],
               skins=[dict(name='Binding',inverseBindMatrices=inverse,joints=[0,1],skeleton=0)],
               animations=[dict(name='Lift',samplers=[dict(input=times,output=offsets,interpolation='LINEAR')],
                                channels=[dict(sampler=0,target=dict(node=1,path='translation'))])],
               bufferViews=views,accessors=accessors)
    target = [(0,0.5,0)]*4+[(0,0,0)]*4
    doc['meshes'][0]['primitives'][0]['targets'] = [dict(POSITION=field(target,min=[0,0,0],max=[0,.5,0]))]
    doc['meshes'][0]['extras'] = dict(targetNames=['Rise'])
    doc['meshes'][0]['weights'] = [0.0]
    animation = doc['animations'][0]
    animation['samplers'].append(dict(input=times,output=field([(0,),(1,),(0,)]),interpolation='LINEAR'))
    animation['channels'].append(dict(sampler=1,target=dict(node=2,path='weights')))
    if textured:
        image = Image.new('RGB',(16,16))
        image.putdata([(64+x*12,60+y*10,190) for y in range(16) for x in range(16)])
        encoded = BytesIO()
        image.save(encoded,format='PNG')
        doc['images'] = [dict(name='Enamel',bufferView=view(encoded.getvalue()),mimeType='image/png')]
        doc['textures'] = [dict(source=0)]
        surface['baseColorTexture'] = dict(index=0)
    doc['buffers'] = [dict(byteLength=len(data))]
    if not binary:
        doc['buffers'][0]['uri'] = 'rig.bin'
        (game/'rig.bin').write_bytes(data)
        (game/'rig.gltf').write_text(json.dumps(doc),'utf8')
        return 'rig.gltf'
    header = json.dumps(doc,separators=(',',':')).encode()
    header += b' '*(-len(header)%4)
    data += b'\0'*(-len(data)%4)
    glb = struct.pack('<4sII',b'glTF',2,28+len(header)+len(data))
    glb += struct.pack('<I4s',len(header),b'JSON') + header
    glb += struct.pack('<I4s',len(data),b'BIN\0') + data
    (game/'rig.glb').write_bytes(glb)
    return 'rig.glb'

def fixture(game,binary=True):
    game.mkdir()
    file = model(game,binary)
    (game/'project.godot').write_text('''config_version=5
[application]
config/name="Joint Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=640
window/size/viewport_height=480
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"
[rendering]
renderer/rendering_method="gl_compatibility"
''','utf8')
    (game/'main.tscn').write_text(f'''[gd_scene format=3]
[ext_resource type="Script" path="res://lab.gd" id="2"]
[ext_resource type="PackedScene" path="res://{file}" id="1"]
[sub_resource type="Environment" id="Env"]
background_mode = 1
background_color = Color(0.05,0.05,0.05,1)
ambient_light_source = 2
ambient_light_color = Color(1,1,1,1)
ambient_light_energy = 1.0
[node name="Lab" type="Node3D"]
script = ExtResource("2")
[node name="Rig" parent="." instance=ExtResource("1")]
[node name="World" type="WorldEnvironment" parent="."]
environment = SubResource("Env")
[node name="Camera" type="Camera3D" parent="."]
projection = 1
size = 3.0
position = Vector3(0,0,4)
current = true
''','utf8')
    (game/'lab.gd').write_text('''extends Node3D

var trace: Array = []
var tick := 0
var hand := -1
var attachment := BoneAttachment3D.new()
@onready var rig: Skeleton3D = $Rig/Skeleton3D
@onready var player: AnimationPlayer = $Rig/AnimationPlayer
@onready var mesh: MeshInstance3D = $Rig/Skeleton3D/Plates

func record(tag):
    var pose := rig.get_bone_global_pose(hand)
    var bind := mesh.skin.get_bind_pose(1)
    var matrix := pose * bind
    var point := matrix * Vector3(1.4,0.4,0)
    attachment.on_skeleton_update()
    trace.append([tag, pose.origin.x, pose.origin.y, pose.basis.x.x, pose.basis.x.y,
        point.x, point.y, attachment.position.x, attachment.position.y, rig.is_bone_enabled(hand),
        mesh.get_blend_shape_value(mesh.find_blend_shape_by_name("Rise"))])

func _ready():
    player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
    hand = rig.find_bone("Hand")
    rig.add_child(attachment)
    attachment.bone_name = "Hand"
    var skin := rig.create_skin_from_rest_transforms()
    var arrays := mesh.mesh.surface_get_arrays(0)
    trace.append([rig.get_bone_count(), rig.get_bone_name(0), hand, rig.get_bone_parent(hand),
        rig.get_bone_children(0)[0], rig.get_bone_global_rest(hand).origin.x, mesh.skin.get_bind_count(),
        mesh.skin.get_bind_name(1), mesh.skin.get_bind_pose(1).origin.x, skin.get_bind_bone(1),
        skin.get_bind_pose(hand).origin.x, arrays[Mesh.ARRAY_BONES].size(), arrays[Mesh.ARRAY_WEIGHTS].size(),
        mesh.get_skin_reference().get_skin() == mesh.skin, attachment.bone_idx, mesh.get_blend_shape_count(),
        mesh.mesh.get_blend_shape_name(0), mesh.mesh.blend_shape_mode])
    player.play("Lift")
    player.advance(0.5)
    record("half")
    player.seek(1.0,true)
    record("high")
    rig.set_bone_pose_position(0, Vector3(0.25, 0.2, 0))
    rig.set_bone_pose_rotation(0, Quaternion(Vector3.BACK, 0.6))
    record("parent")
    rig.set_bone_enabled(hand, false)
    record("disabled")
    rig.set_bone_enabled(hand, true)
    rig.reset_bone_poses()
    record("rest")
    player.seek(0.0,true)
    record("start")

func _process(_delta):
    if tick < 30:
        tick += 1
        player.seek(float(tick)/30.0, true)
''','utf8')


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from cli import project_build
from source import HOME, STOCK, import_assets, invoke, toolcheck


def pixels(root,target,binary,rise):
    with Image.open(root/f'{target}-start.png') as start, Image.open(root/f'{target}-restored.png') as restored:
        assert start.size == restored.size == (800,600)
        assert start.tobytes() == restored.tobytes()
        bg = start.getpixel((400,300))[:3]
        def visible(x,y):
            return max(abs(a-b) for a,b in zip(start.getpixel((x,y))[:3],bg)) > 40
        center = 113 if binary else 160
        left_center = round(300-100*rise)
        assert visible(200,left_center) and not visible(200,300), 'animated blend shape did not move'
        assert visible(600,center) and not visible(600,300), 'animated bone did not move'
        for x in (155,200,245):
            left = start.getpixel((x,left_center))[:3]
            right = start.getpixel((x+400,center))[:3]
            assert max(abs(a-b) for a,b in zip(left,right)) <= 3, (left,right)
        assert start.getpixel((245,left_center))[0]-start.getpixel((155,left_center))[0] > 90, 'missing gradient texture'
    print('PASS',target,'imported texture, animated morph, GPU skinning and context restoration')


def run(root, targets=(), binary=True):
    toolcheck()
    root.mkdir(exist_ok=True)
    game = root/'game'
    fixture(game,binary)
    # Import a separate copy to exercise extracted textures in the exporter.
    native = root/'native'
    shutil.copytree(game,native)
    import_assets(native,root/'profile',None)
    oracle = root/'oracle.gd'
    oracle.write_text('''extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    print("SKIN_LAB=",JSON.stringify(scene.trace))
    quit()
''','utf8')
    log = invoke(STOCK,native,root/'profile',['--script',str(oracle),'--quit-after','5'])
    trace = json.loads(next(line[9:] for line in log.splitlines() if line.startswith('SKIN_LAB=')))
    assert trace[0][11] == (32 if binary else 64), trace[0]
    (root/'oracle.json').write_text(json.dumps(trace),'utf8')
    for target in ['module',*targets]:
        out = root/target
        result = project_build(game,out,target,renderer='webgl3d')
        assert result['status'] == 'built',result.get('issues')
        assert {'animation3d','skin3d','morph3d'}.issubset(result['features'])
        assert not list(game.glob('*.png')), 'importer wrote an image into the source game'
        if target == 'module':
            subprocess.run(['node',HOME/'tests/spatial_skin.mjs',out/'payload/game.mjs',root/'oracle.json'],
                           cwd=HOME,check=True)
        else:
            subprocess.run(['node',HOME/'compat/spatial.cjs',out/'payload',target,'--restore'],
                           cwd=HOME,check=True,timeout=150,env=dict(os.environ,GDMINI_CAPTURE=str(root)))
            pixels(root,target,binary,trace[2][-1])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    parser.add_argument('--mini',action='store_true')
    args = parser.parse_args()
    work=HOME/'.work'
    work.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='skin3d-',dir=work) as temp:
        run(Path(temp)/'binary',(['browser'] if args.chrome or args.mini else [])+
            (['wechat','douyin','taptap'] if args.mini else []))
        run(Path(temp)/'json',['browser'] if args.chrome or args.mini else [],binary=False)
