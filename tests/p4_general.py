"""Build fresh trusted projects. No fixture identifiers or answers enter the SDK."""
import sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,sha,save,read
from cli import project_build,tree_hash
from dual import dual,oracle
from package_contract import check,digest


def make(path,label,speed,half_width,enabled):
    slug=sha(label.encode())[:9]
    receiver='N'+slug
    courier='R'+slug
    action='arrive_'+slug
    depart='leave_'+slug
    stage='level_'+slug+'.tscn'
    logic='rules '+slug+'/travel.gd'
    def put(name,body):
        target=path/name
        target.parent.mkdir(exist_ok=True,parents=True)
        target.write_text(body.strip()+'\n','utf8',newline='\n')
    put('project.godot',f"""
config_version=5
[application]
config/name="Threshold {slug}"
run/main_scene="res://{stage}"
[display]
window/size/viewport_width=256
window/size/viewport_height=144
window/stretch/mode="canvas_items"
window/stretch/aspect="keep"
[rendering]
renderer/rendering_method="gl_compatibility"
""")
    put(logic,f"""
extends Node2D
@onready var courier: Area2D = ${courier}
@onready var station: Area2D = ${receiver}
var ticks := 0
var begin := -1
var finish := -1
var first := -1.0
var last := -1.0
func _ready():
    station.area_entered.connect({action})
    station.area_exited.connect({depart})

func _physics_process(_elapsed: float):
    ticks += 1
    courier.translate(Vector2({speed}, 0))

func {action}(peer: Area2D):
    if peer.name == "{courier}":
        begin = ticks
        first = peer.position.x

func {depart}(peer: Area2D):
    if peer.name == "{courier}":
        finish = ticks
        last = peer.position.x
""")
    put(stage,f"""
[gd_scene format=3]
[ext_resource type="Script" path="res://{logic}" id="1"]
[sub_resource type="RectangleShape2D" id="bar"]
size = Vector2({half_width*2},16)
[sub_resource type="RectangleShape2D" id="body"]
size = Vector2(8,8)
[node name="Room{slug}" type="Node2D"]
script = ExtResource("1")
[node name="{receiver}" type="Area2D" parent="."]
position = Vector2(52,72)
collision_mask = {8 if enabled else 4}
[node name="Pane{slug}" type="CollisionShape2D" parent="{receiver}"]
shape = SubResource("bar")
[node name="{courier}" type="Area2D" parent="."]
position = Vector2(12,72)
collision_layer = 8
collision_mask = 0
[node name="Part{slug}" type="CollisionShape2D" parent="{courier}"]
shape = SubResource("body")
""")
    return courier


def run():
    pin=tree_hash()[0]
    check(pin==read(HOME/'records/p4/sdk.json')['frozen'],'unexpected SDK')
    items={}
    # No call to the JS or C++ geometry routines for the expected response.
    with tempfile.TemporaryDirectory(prefix='gdmini-independent-',dir=HOME.parent) as t:
        for label,speed,w,enabled in [('a',4,4,True),('b',4,4,True),('fast',8,4,True),
                                      ('wide',4,12,True),('mute',4,4,False)]:
            root=Path(t)/label
            src=root/'小游戏 draft'
            peer=make(src,label,speed,w,enabled)
            untouched=digest(src)
            dest=root/'dist'
            receipt=project_build(src,dest,'module')
            check(receipt['status']=='built' and receipt['toolchain']==pin,receipt.get('issues'))
            check('dist/area.js' in receipt['modules'] and 'dist/overlap.js' in receipt['modules'] and
                  'dist/random.js' not in receipt['modules'],'unexpected modules')
            inside=[k for k in range(1,25) if enabled and abs(12+k*speed-52)<=w+4]
            begin,end=(inside[0],inside[-1]+1) if inside else (-1,-1)
            x=lambda k:12+k*speed if k>=0 else -1
            values=oracle(24,('.','begin',begin),('.','finish',end),('.','first',x(begin)),
                          ('.','last',x(end)),(peer,'position.x',x(24)))
            evidence=dual(src,dest/'payload/game.mjs',values)
            check(untouched==digest(src) and evidence['match'],'unexpected source or runtime changes')
            items[label]=dict(archive=receipt['archive'],generated_js_sha256=sha((dest/'report/generated.mjs').read_bytes()),
                              speed=speed,half_width=w,enabled=enabled,**evidence)
            print('MATCH',label,evidence['generated'],flush=True)
    check(items['a']['generated_js_sha256']!=items['b']['generated_js_sha256'] and
          len({tuple(v['generated']) for v in items.values()})==4,'variants did not change the observed behavior')
    check(tree_hash()[0]==pin and len({v['archive'] for v in items.values()})==len(items),'different project exports')
    return dict(passed=True,sdk=pin,cases=items)


if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    report=run()
    if len(sys.argv)>1:save(Path(sys.argv[1]),report)
