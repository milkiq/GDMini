"""Parallax2D scene, camera, copy, autoscroll and optional Compatibility pixels."""
import argparse
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from p5_shared import HOME, STOCK, TESTS, build_payload, compare, extract, invoke, link, replay, stage
from source import PIN, Unsupported


PROJECT = """config_version=5
[application]
run/main_scene="res://main.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=180
window/stretch/mode="canvas_items"
[physics]
common/physics_ticks_per_second=60
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0,0,0,1)
"""

SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Clip" type="Control" parent="."]
offset_right = 302.0
offset_bottom = 170.0
clip_contents = true
[node name="Backdrop" type="Parallax2D" parent="Clip"]
scale = Vector2(2, 1)
scroll_scale = Vector2(0.5, 0.25)
scroll_offset = Vector2(-4, -1)
repeat_size = Vector2(32, 36)
repeat_times = 5
limit_begin = Vector2(-10, 1)
limit_end = Vector2(370, 200)
[node name="Cloud" type="ColorRect" parent="Clip/Backdrop"]
offset_left = 76.0
offset_top = 82.0
offset_right = 85.0
offset_bottom = 94.0
color = Color(0, 1, 1, 1)
[node name="Sun" type="ColorRect" parent="Clip/Backdrop"]
offset_left = 80.0
offset_top = 86.0
offset_right = 86.0
offset_bottom = 96.0
color = Color(1, 0, 0, 1)
[node name="Camera" type="Camera2D" parent="."]
position = Vector2(184, 102)
"""

SCRIPT = """extends Node2D
func inspect_layer(p: Parallax2D):
    return [p.position.x, p.position.y, p.screen_offset.x, p.screen_offset.y,
        p.scroll_offset.x, p.scroll_offset.y, p.repeat_size.x, p.repeat_size.y,
        p.repeat_times, p.follow_viewport, p.ignore_camera_scroll]

func sample():
    var p: Parallax2D = $Clip/Backdrop
    var child: ColorRect = $Clip/Backdrop/Cloud
    var origin := child.get_global_transform_with_canvas().origin
    return [inspect_layer(p), origin.x, origin.y]

func exercise():
    var p: Parallax2D = $Clip/Backdrop
    var cam: Camera2D = $Camera
    var result := [sample(), p.get_class(), p.get_child_count(), p.physics_interpolation_mode]
    var copy := p.duplicate() as Parallax2D
    result.append([inspect_layer(copy),copy.get_child_count(),copy.scale.x,copy.get_limit_begin().y,copy.get_limit_end().x])
    add_child(copy)
    result.append(inspect_layer(copy))
    copy.free()
    var extra := Parallax2D.new()
    extra.set_repeat_times(0)
    extra.set_repeat_size(Vector2(-4,0))
    extra.set_screen_offset(Vector2(80,-22))
    extra.set_scroll_offset(Vector2(-10,7))
    extra.set_scroll_scale(Vector2(0.5,1.5))
    extra.set_ignore_camera_scroll(true)
    add_child(extra)
    result.append(inspect_layer(extra))
    extra.set_limit_begin(Vector2(0,30))
    extra.set_limit_end(Vector2(360,170))
    extra.set_scroll_scale(Vector2(0.25,-0.5))
    result.append(inspect_layer(extra))
    extra.screen_offset = Vector2(81,-21)
    extra.set_follow_viewport(false)
    result.append(inspect_layer(extra))
    extra.scroll_offset = Vector2(-11,7)
    result.append([inspect_layer(extra),extra.get_scroll_scale().x,extra.get_screen_offset().y,
        extra.get_scroll_offset().x,extra.get_repeat_size().x,extra.get_repeat_times(),
        extra.get_follow_viewport(),extra.is_ignore_camera_scroll(),extra.get_autoscroll().y])
    extra.free()
    cam.position = Vector2(280.25,102.75)
    cam.offset = Vector2(6,-8)
    cam.zoom = Vector2(2,0.5)
    cam.force_update_scroll()
    result.append(sample())
    cam.anchor_mode = Camera2D.ANCHOR_MODE_FIXED_TOP_LEFT
    cam.force_update_scroll()
    result.append(sample())
    cam.ignore_rotation = false
    cam.rotation = PI/2
    cam.force_update_scroll()
    result.append(sample())
    p.ignore_camera_scroll = true
    p.screen_offset = Vector2(4,7)
    cam.rotation = 0
    cam.zoom = Vector2.ONE
    cam.anchor_mode = Camera2D.ANCHOR_MODE_DRAG_CENTER
    cam.offset = Vector2.ZERO
    cam.position = Vector2(160,90)
    cam.force_update_scroll()
    p.repeat_size = Vector2.ZERO
    p.scroll_offset = Vector2(-8,15)
    p.set_autoscroll(Vector2(-360,300))
    result.append(sample())
    return result

func step(i: int):
    var p: Parallax2D = $Clip/Backdrop
    var row = sample()
    if i == 0:
        p.repeat_size = Vector2(16,0)
    if i == 2:
        p.repeat_size = Vector2(16,12)
        p.scale = Vector2(2,1.5)
    if i == 3:
        p.autoscroll = Vector2.ZERO
    return row
"""

DRIVER = """extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    scene.get_node("Camera").force_update_scroll()
    await process_frame
    await process_frame
    if DisplayServer.get_name() != "headless":
        await RenderingServer.frame_post_draw
        var image = root.get_texture().get_image()
        image.convert(Image.FORMAT_RGBA8)
        FileAccess.open("res://.godot/frame.rgba",FileAccess.WRITE).store_buffer(image.get_data())
    await process_frame
    var result = scene.exercise()
    for i in 5:
        await process_frame
        result.append(scene.step(i))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result,"",true,true))
    quit()
"""

REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
scene.get_node('Camera').force_update_scroll()
game.frame(1/60)
const frame=game.frame(1/60)
assert.equal(frame.length,50)
assert.deepEqual(frame[0].transform.slice(-2),[8,6])
assert.deepEqual(frame[25].transform.slice(-2),[16,10])
const rows=scene.exercise()
for(let i=0;i<5;i++){
  game.frame(1/60)
  rows.push(scene.step(i))
}
console.log(JSON.stringify(rows))
"""


def expected_frame():
    # Five visible copies per axis. The Control cuts the last row and column.
    data=bytearray()
    for y in range(180):
        for x in range(320):
            color=(0,0,0,255)
            if x<278 and y<158:
                if (x-8)%64<18 and (y-6)%36<12:color=(0,255,255,255)
                if (x-16)%64<12 and (y-10)%36<10:color=(255,0,0,255)
            data.extend(color)
    return bytes(data)


def observe(work,project,window,driver_source=DRIVER):
    src,user=work/'native',work/'profile'
    stage(project,src)
    invoke(STOCK,src,user,['--editor','--import'])
    driver=work/'driver.gd'
    driver.write_text(driver_source,'utf8')
    args=['--script',str(driver),'--fixed-fps','60','--quit-after','20']
    if window:
        cmd=[STOCK,'--path',src,'--position','-12000,-12000','--resolution','320x180',
             '--rendering-method','gl_compatibility','--disable-vsync','--audio-driver','Dummy',
             '--log-file',work/'stock.log',*args]
        proc=subprocess.run(cmd,cwd=src,capture_output=True,timeout=30,
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),
                            env=dict(os.environ,APPDATA=str(user),LOCALAPPDATA=str(user)))
        log=(proc.stdout+proc.stderr).decode('utf8','replace')
        assert not proc.returncode and 'ERROR:' not in log and PIN['editor_version'] in log,log[-1600:]
    else:
        invoke(STOCK,src,user,args)
    return json.loads((src/'.godot/probe.json').read_text('utf8'))


def check_frame(name,frame,expected,kind='Parallax2D'):
    assert len(frame)==len(expected),(name,len(frame))
    if frame!=expected:
        first=next(i for i,c in enumerate(frame) if c!=expected[i])//4
        span=slice(4*first,4*first+4)
        raise AssertionError((name,first%320,first//320,frame[span].hex(),expected[span].hex()))
    print('PASS',name,'320x180',kind,'pixels')


def fixture(work):
    project=work/'source'
    project.mkdir()
    for name,data in [('project.godot',PROJECT),('main.tscn',SCENE),('main.gd',SCRIPT)]:
        (project/name).write_text(data,'utf8')
    return project


def link_checks(project,raw,events):
    invalid=deepcopy(raw)
    cloud=next(n for n in invalid['scenes']['res://main.tscn']['nodes'] if n['name']=='Cloud')
    cloud['props'].append(['clip_children',1])
    try:
        _,_,issues=link(project,invalid,events)
    except Unsupported as error:
        issues=[error.issue]
    assert [issue['code'] for issue in issues]==['MASK_PARALLAX'],issues
    minimal=deepcopy(raw)
    minimal['scripts']={}
    scene=minimal['scenes']['res://main.tscn']
    scene['nodes']=[n for n in scene['nodes'] if n['name'] in ('Root','Camera')]
    scene['nodes'][0].pop('script')
    ir,files,issues=link(project,minimal,[])
    assert not issues,issues
    assert 'parallax' not in {f['id'] for f in ir['features']}
    return ir,files


def run(work,args):
    project=fixture(work)
    expected=observe(work,project,args.native_window)
    frame=expected_frame()
    if args.native_window:check_frame('Godot Compatibility',(work/'native/.godot/frame.rgba').read_bytes(),frame)
    raw,events,issues=extract(project)
    assert not issues,issues
    mini,assets=link_checks(project,raw,events)
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'parallax','camera','node_duplicate'}<={f['id'] for f in ir['features']}
    modules={'dist/parallax.js','dist/parallax-scroll.js','dist/parallax-repeat.js'}
    for name,plan,resources in [('minimal',mini,assets),('module',ir,files)]:
        dest=work/name
        dest.mkdir()
        build_payload(dest,'module',plan,resources)
        used=json.loads((dest/'report/modules.json').read_text('utf8'))
        assert (modules&used.keys())==(modules if name=='module' else set()),used.keys()
        assert 'dist/camera-follow.js' not in used
        assert not {'dist/legacy-parallax.js','dist/mesh-2d.js','dist/multimesh-2d.js'} & used.keys()
    compare(replay(work/'module/payload/game.mjs',REPLAY),expected,tolerance=1e-4)
    print('PASS Parallax2D scene, copy, camera, repetition, limits, autoscroll and feature stripping')
    if args.chrome:
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-parallax-browser.cjs',work],cwd=HOME,check=True,timeout=50)
        for renderer in ('canvas2d','webgl2'):
            check_frame(renderer,(work/renderer/'frame.rgba').read_bytes(),frame)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-window',action='store_true')
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=base,prefix='web-parallax-') as tmp:
        run(Path(tmp),parser.parse_args())
