"""Unmodified 2D Phantom Camera plugin. No editor plugin, game code or assets bundled."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

TESTS=Path(__file__).resolve().parent
sys.path.insert(0,str(TESTS.parent/'build'))
import source
from source import HOME, STOCK, PIN, invoke, stage, read, save, sha
from link import link
from cli import build_payload

FILES={
    "icons/phantom_camera_2d.svg": "b102678393872faf668ac83b9bd66d0b3e07373ae319deb2331c7e999d77a7df",
    "icons/phantom_camera_host.svg": "06226797a38b503367f65de1d7b16ec9946e57f25a69fdd41428c15a5a4b0ce4",
    "icons/phantom_camera_noise_resource.svg": "e74524ffd5939ae9352410dee68ef3fa35670d44d1539845a575a06ff9402c7a",
    "icons/phantom_camera_tween.svg": "92140ea47f48be25f49c5b5a3d977f32f2b726204d618fad663b0a300f2f7056",
    "scripts/managers/phantom_camera_manager.gd": "468bc98863c3648f0f8fd5da222c4e1031846fc88fe04fbef4c99aee8d4d03db",
    "scripts/phantom_camera/phantom_camera_2d.gd": "6031df993fc625ee83fe01f6d834d437621f0caf285af537132679355ffebf94",
    "scripts/phantom_camera/phantom_camera_constants.gd": "a00cf0c1df493acd5d3340a51ea4ce3a578c3008297dfa8ccf8a4f480bf82e45",
    "scripts/phantom_camera_host/phantom_camera_host.gd": "cf4f59631582db1d2f6eb9adb94cdb886e8a99467fa7f9a10ec57f2d8ea981a2",
    "scripts/resources/phantom_camera_noise_2d.gd": "26398cdcd46b825a83627dbd6ca094f4448fb3dc90c856978dd3e0e3239fdf53",
    "scripts/resources/tween_resource.gd": "79690d35585e656a8777977c80e0667f67fa9e58d3dec6dba3d47570b78852f0"
}
SCOPE=dict(version=1,resources=['res://entry.tscn','res://next.tscn'],dynamicMethods=[])


def check(ok,*detail):
    if not ok:raise AssertionError(detail)


def prepare(p,original):
    for name,digest in FILES.items():
        dest=p/'addons/phantom_camera'/name
        data=(original/name).read_bytes()
        check(sha(data)==digest,'unreviewed plugin revision',name)
        dest.parent.mkdir(exist_ok=True,parents=True)
        dest.write_bytes(data)
    for name in ('atlas.png','tiles.tres'):
        shutil.copyfile(TESTS/'fixtures/tiles'/name,p/name)
    (p/'project.godot').write_text("""config_version=5

[application]
config/name="Original camera integration"
run/main_scene="res://entry.tscn"
[display]
window/size/viewport_width=360
window/size/viewport_height=240
[autoload]
Observer="*res://observe.gd"
PhantomCameraManager="*res://addons/phantom_camera/scripts/managers/phantom_camera_manager.gd"
[physics]
common/physics_interpolation=true
[rendering]
renderer/rendering_method="gl_compatibility"
""",'utf8')
    (p/'entry.gd').write_text("""extends Node2D

const NEXT = preload("res://next.tscn")

func replace_stage() -> void:
    get_tree().change_scene_to_node(NEXT.instantiate())

func use_tiles() -> void:
    var actor := $Follower as PhantomCamera2D
    actor.limit_target = $Bounds.get_path()

func use_shape() -> void:
    var actor := $Follower as PhantomCamera2D
    actor.limit_target = $Fence/Shape.get_path()

func clear_limit() -> void:
    var actor := $Follower as PhantomCamera2D
    actor.limit_target = NodePath("")
""",'utf8')
    for fn,name,x,y in [('entry','First',48,72),('next','Second',-38,116)]:
        hdr='[ext_resource type="Script" path="res://entry.gd" id="4"]' if fn=='entry' else ''
        ext='script = ExtResource("4")' if fn=='entry' else ''
        (p/(fn+'.tscn')).write_text(f"""[gd_scene format=3]
[ext_resource type="Script" path="res://addons/phantom_camera/scripts/phantom_camera_host/phantom_camera_host.gd" id="1"]
[ext_resource type="Script" path="res://addons/phantom_camera/scripts/phantom_camera/phantom_camera_2d.gd" id="2"]
[ext_resource type="Script" path="res://addons/phantom_camera/scripts/resources/tween_resource.gd" id="3"]
[ext_resource type="TileSet" path="res://tiles.tres" id="5"]
{hdr}

[sub_resource type="RectangleShape2D" id="Box"]
size = Vector2(800, 620)

[sub_resource type="Resource" id="Motion"]
script = ExtResource("3")
duration = 0.25

[node name="{name}" type="Node2D"]
{ext}

[node name="Rig" type="Camera2D" parent="."]
process_callback = 0

[node name="Mount" type="Node" parent="Rig"]
process_priority = 300
process_physics_priority = 300
script = ExtResource("1")

[node name="Anchor" type="Node2D" parent="."]
position = Vector2({x}, {y})

[node name="Bounds" type="TileMapLayer" parent="."]
position = Vector2(16, 22)
tile_map_data = PackedByteArray("AADs//D/BwAAAAAAAAAXABAABwAAAAAAAAA=")
tile_set = ExtResource("5")
collision_enabled = false

[node name="Fence" type="StaticBody2D" parent="."]
position = Vector2(-26, 30)

[node name="Shape" type="CollisionShape2D" parent="Fence"]
shape = SubResource("Box")

[node name="Follower" type="Node2D" parent="." node_paths=PackedStringArray("follow_target")]
top_level = true
script = ExtResource("2")
priority = 1
follow_mode = 2
follow_target = NodePath("../Anchor")
follow_offset = Vector2(3, -5)
zoom = Vector2(0.8, 0.8)
tween_resource = SubResource("Motion")
tween_on_load = false
""",'utf8')
    (p/'observe.gd').write_text("""extends Node

signal phase

func _ready():
    get_tree().process_frame.connect(_begin)

func _begin():
    phase.emit()

func valid(node: Node) -> bool:
    return is_instance_valid(node)
""",'utf8')


def exercise(p,dest,fps):
    result=p/'.godot/results.json'
    if result.exists():result.unlink()
    invoke(STOCK,p,dest/'runtime',['--script','res://oracle.gd','--fixed-fps',str(fps),'--quit-after','40'])
    doc=read(result)
    gold=doc['rows']
    save(dest/f'native-{fps}.json',gold)
    steps=dest/f'steps-{fps}.json'
    save(steps,doc['steps'])
    out=dest/f'js-{fps}.json'
    subprocess.run(['node',TESTS/'p6_space_camera_replay.mjs',dest/'module/payload/game.mjs',steps,out],
                   cwd=HOME,check=True,timeout=45)
    actual=read(out)
    check(len(actual)==len(gold)==14,len(gold),len(actual))
    largest=0
    for expected,got in zip(gold,actual):
        check(expected[:15]==got[:15] and expected[17:]==got[17:],expected,got)
        largest=max(largest,*[abs(expected[k]-got[k]) for k in (15,16)])
        check(largest<1e-4,expected,got)
    check(gold[3][11:13]==[139.5,85.25] and gold[-1][11:13]==[-9.5,-46.0],gold)
    check(gold[5][20:]==[-224,-170,304,226] and gold[7][20:]==[-426,-280,374,340],gold)
    check(gold[10][0]=='replaced' and gold[10][5:7]==[False,True] and
          all(r[17:20]==[False,False,True] for r in gold[10:]),'incorrect handover')
    return dict(slices=len(gold),observations=len(gold)*len(gold[0]),steps=doc['steps'],maxCenterError=largest)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('plugin',type=Path,help='Reviewed original addons/phantom_camera directory')
    args=parser.parse_args()
    dest=args.out.resolve()
    dest.mkdir(parents=True)
    source.CACHE=dest
    with tempfile.TemporaryDirectory(dir=dest,prefix='original-') as tmp:
        cwd=Path(tmp)
        fixture=cwd/'src'
        prepare(fixture,args.plugin.resolve())
        raw,records,issues=source.extract(fixture,trusted_plugins=True,resource_scope=SCOPE,
                                          script_roots=('replace_stage','valid','use_tiles','use_shape','clear_limit'))
        check(not issues,issues)
        save(dest/'profile.json',raw['scriptProfile'])
        check({'set_priority','set_follow_target','set_follow_offset'}<=set(raw['scriptProfile']['property_roots'])
              and any(e.get('function_name')=='set_limit_target' for r in records for e in r['events']),
              'serialized and scripted property edges')
        ir,files,issues=link(fixture,raw,records)
        check(not issues,issues)
        hashes=[]
        for target in ('module','browser','douyin'):
            folder=dest/target
            folder.mkdir()
            build_payload(folder,target,ir,files)
            code=(folder/'report/generated.mjs').read_bytes()
            check(b'PROFILE_GUARD' in code and b'set priority(value)' in code and b'Object.defineProperty' in code,
                  target,'missing guarded code')
            hashes.append(sha(code))
        check(len(set(hashes))==1,'host-specific script output')
        oracle=cwd/'oracle'
        stage(fixture,oracle,True)
        shutil.copyfile(TESTS/'p6_space_camera_oracle.gd',oracle/'oracle.gd')
        invoke(STOCK,oracle,cwd/'import',['--editor','--import'])
        observations={}
        for fps in (8,60,120):
            observations[fps]=exercise(oracle,dest,fps)
            print('PASS',fps,'Hz',observations[fps]['slices'],'event slices',flush=True)
    save(dest/'summary.json',dict(status='passed',godot=PIN['editor_version'],inputs=FILES,
        generated=hashes[0],scripts=sorted(ir['scripts']),presentations=observations))


if __name__=='__main__':main()
