"""Legacy Camera2D, ParallaxBackground and ParallaxLayer in Compatibility."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, build_payload, compare, extract, link, replay
from source import Unsupported
from web_parallax import PROJECT, check_frame, observe


SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Sky" type="ParallaxBackground" parent="."]
[node name="Clouds" type="ParallaxLayer" parent="Sky"]
position = Vector2(-2, -3)
scale = Vector2(1.5, 1)
motion_scale = Vector2(0.5, 0.25)
motion_mirroring = Vector2(24, 22)
[node name="Cloud" type="ColorRect" parent="Sky/Clouds"]
offset_left = 4.0
offset_top = 4.0
offset_right = 10.0
offset_bottom = 12.0
color = Color(0, 1, 1, 1)
[node name="Camera" type="Camera2D" parent="."]
position = Vector2(80, 45)
zoom = Vector2(2, 2)
"""

SCRIPT = """extends Node2D

func sample():
    var bg: ParallaxBackground = $Sky
    var p: ParallaxLayer = $Sky/Clouds
    return [bg.layer, bg.get_scroll_offset().x, bg.scroll_offset.y, bg.get_scroll_base_offset().x,
        bg.get_scroll_base_scale().y, bg.get_limit_begin().x, bg.get_limit_end().y, bg.is_ignore_camera_zoom(),
        p.position.x, p.position.y, p.scale.x, p.scale.y, p.get_mirroring().x, p.motion_mirroring.y,
        p.get_motion_offset().x, p.get_motion_scale().y]

func exercise():
    var bg: ParallaxBackground = $Sky
    var p: ParallaxLayer = $Sky/Clouds
    var cam: Camera2D = $Camera
    cam.force_update_scroll()
    var rows := [sample()]
    bg.set_scroll_base_offset(Vector2(11, -20))
    bg.set_scroll_base_scale(Vector2(-0.5, 0.75))
    bg.set_scroll_offset(Vector2(256, -200))
    rows.append(sample())
    bg.set_limit_begin(Vector2(-30, -10))
    bg.set_limit_end(Vector2(360, 275))
    rows.append(sample())
    p.set_mirroring(Vector2(-6, 0))
    rows.append(sample())
    p.set_motion_offset(Vector2(3, 7))
    p.set_motion_scale(Vector2(0.75, -0.375))
    rows.append(sample())
    bg.scroll_offset = Vector2(380, 10)
    rows.append(sample())
    bg.set_ignore_camera_zoom(true)
    rows.append(sample())
    cam.zoom = Vector2(1, 2)
    cam.position = Vector2(58, 104)
    cam.force_update_scroll()
    rows.append(sample())
    p.motion_offset = Vector2(3, 5)
    rows.append(sample())
    cam.anchor_mode = Camera2D.ANCHOR_MODE_FIXED_TOP_LEFT
    cam.force_update_scroll()
    rows.append(sample())
    bg.remove_child(p)
    rows.append([p.position.x, p.position.y, p.scale.x, p.scale.y])
    bg.add_child(p)
    p.motion_mirroring = Vector2(46, 31)
    bg.scroll_ignore_camera_zoom = false
    cam.force_update_scroll()
    rows.append(sample())
    var other := ParallaxBackground.new()
    var far := ParallaxLayer.new()
    far.position = Vector2(3, 2)
    other.add_child(far)
    add_child(other)
    other.scroll_offset = Vector2(-35, 18)
    rows.append([other.layer, far.position.x, far.position.y, far.scale.x])
    other.queue_free()
    return rows

func step(i: int):
    var cam: Camera2D = $Camera
    cam.position = Vector2(i * 30, i * 21)
    cam.force_update_scroll()
    return sample()
"""

REPLAY = """
import assert from 'node:assert/strict'
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
scene.get_node('Camera').force_update_scroll()
game.frame(1/60)
const frame=game.frame(1/60)
assert.deepEqual(frame.map(c=>c.transform.slice(-2)),[[8,2],[116,2],[8,46],[116,46]])
const rows=scene.exercise()
for(let i=0;i<5;i++){
  game.frame(1/60)
  rows.push(scene.step(i))
}
console.log(JSON.stringify(rows))
"""


def fixture(project):
    project.mkdir()
    for name,data in [('project.godot',PROJECT),('main.tscn',SCENE),('main.gd',SCRIPT)]:
        (project/name).write_text(data,'utf8')


def expected_frame():
    # Mirror spacing uses the original layer scale and the current zoomed basis.
    data=bytearray(b'\0\0\0\xff'*320*180)
    for x in (8,116):
        for y in (2,46):
            for row in range(y,y+16):
                index=(row*320+x)*4
                data[index:index+18*4]=b'\0\xff\xff\xff'*18
    return bytes(data)


def run(work,args):
    project=work/'source'
    fixture(project)
    expected=observe(work,project,args.native_window)
    frame=expected_frame()
    if args.native_window:check_frame('Godot legacy',(work/'native/.godot/frame.rgba').read_bytes(),frame)
    raw,events,issues=extract(project)
    assert not issues,issues
    invalid=deepcopy(raw)
    child=next(n for n in invalid['scenes']['res://main.tscn']['nodes'] if n['name']=='Cloud')
    child['props'].append(['clip_children',1])
    try:
        _,_,issues=link(project,invalid,events)
    except Unsupported as error:
        issues=[error.issue]
    assert [issue['code'] for issue in issues]==['MASK_PARALLAX'],issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    dest=work/'module'
    dest.mkdir()
    build_payload(dest,'module',ir,files)
    modules=json.loads((dest/'report/modules.json').read_text('utf8'))
    assert 'dist/legacy-parallax.js' in modules and 'dist/parallax.js' not in modules,modules
    compare(replay(dest/'payload/game.mjs',REPLAY),expected,tolerance=1e-4)
    print('PASS',len(expected),'legacy parallax rows, camera, clamps, mirrors, reentry and layer filtering')
    if args.chrome:
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-parallax-browser.cjs',work],cwd=HOME,check=True,timeout=50)
        for renderer in ('canvas2d','webgl2'):
            check_frame(renderer+' legacy',(work/renderer/'frame.rgba').read_bytes(),frame)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--native-window',action='store_true')
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=base,prefix='legacy-parallax-') as tmp:
        run(Path(tmp),parser.parse_args())
