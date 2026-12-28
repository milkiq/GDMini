"""Compare Camera2D tracking, smoothing and viewport changes against stock 4.8."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from p5_shared import HOME, STOCK, compare, compile_case, invoke, replay, stage


PROJECT="""config_version=5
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
"""

SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Near" type="Parallax2D" parent="."]
scroll_scale = Vector2(0.5, 0.25)
[node name="Rig" type="Node2D" parent="."]
[node name="Follow" type="Camera2D" parent="Rig"]
position = Vector2(160, 90)
drag_horizontal_enabled = true
drag_vertical_enabled = true
drag_horizontal_offset = -0.5
drag_vertical_offset = 0.75
drag_left_margin = 0.1
drag_top_margin = 0.3
drag_right_margin = 0.4
drag_bottom_margin = 0.5
[node name="Mini" type="SubViewport" parent="."]
size = Vector2i(100, 60)
render_target_update_mode = 4
[node name="Far" type="Parallax2D" parent="Mini"]
scroll_scale = Vector2(0.25, 0.5)
"""

SCRIPT="""extends Node2D
func settings(c: Camera2D):
    return [c.is_drag_horizontal_enabled(), c.is_drag_vertical_enabled(),
        c.get_drag_horizontal_offset(), c.get_drag_vertical_offset(),
        c.get_drag_margin(SIDE_LEFT), c.get_drag_margin(SIDE_TOP),
        c.get_drag_margin(SIDE_RIGHT), c.get_drag_margin(SIDE_BOTTOM)]

func sample():
    var c: Camera2D = $Rig/Follow
    var p: Parallax2D = $Near
    var center := c.get_screen_center_position()
    var target := c.get_target_position()
    var origin := get_viewport().get_canvas_transform().origin
    return [target.x,target.y,center.x,center.y,origin.x,origin.y,p.screen_offset.x,
        p.screen_offset.y,p.position.x,p.position.y,c.get_screen_rotation()]

func views():
    var c: Camera2D = $Rig/Follow
    var mini: SubViewport = $Mini
    var far: Parallax2D = $Mini/Far
    var origin := mini.get_canvas_transform().origin
    return [sample(),c.is_current(),get_viewport().get_camera_2d()==c,mini.get_camera_2d()==c,
        c.get_custom_viewport()==mini,origin.x,origin.y,far.screen_offset.x,
        far.screen_offset.y,far.position.x,far.position.y]

func tracking():
    var c: Camera2D = $Rig/Follow
    var rig: Node2D = $Rig
    var rows := [settings(c),sample()]
    c.force_update_scroll()
    rows.append(sample())
    rig.position = Vector2(32,-12)
    c.force_update_scroll()
    rows.append(sample())
    rig.position = Vector2(95,76)
    c.force_update_scroll()
    rows.append(sample())
    rig.position = Vector2(-70,-56)
    c.force_update_scroll()
    rows.append(sample())
    c.set_drag_horizontal_enabled(false)
    c.set_drag_vertical_enabled(false)
    c.force_update_scroll()
    rows.append(sample())
    c.zoom = Vector2(2,0.5)
    rows.append(sample())
    c.set_drag_horizontal_enabled(true)
    c.set_drag_vertical_enabled(true)
    c.set_drag_horizontal_offset(-0.9)
    rows.append(sample())
    c.set_drag_vertical_offset(0.8)
    rows.append(sample())
    c.set_drag_margin(SIDE_RIGHT,0.125)
    c.drag_left_margin = 0.375
    rows.append(sample())
    c.align()
    rows.append(sample())
    c.set_anchor_mode(Camera2D.ANCHOR_MODE_FIXED_TOP_LEFT)
    c.drag_horizontal_offset = 1.2
    c.drag_vertical_offset = -1.25
    rows.append([settings(c),sample()])
    c.anchor_mode = Camera2D.ANCHOR_MODE_DRAG_CENTER
    rows.append(sample())
    c.force_update_scroll()
    rows.append(sample())
    c.ignore_rotation = false
    c.rotation = 0.25
    c.force_update_scroll()
    rows.append(sample())
    c.ignore_rotation = true
    c.zoom = Vector2.ONE
    c.drag_horizontal_offset = 0.0
    c.drag_vertical_offset = 0.0
    rig.position = Vector2.ZERO
    c.align()
    rows.append(sample())
    return rows

func smooth_limits():
    var c: Camera2D = $Rig/Follow
    c.process_callback = Camera2D.CAMERA2D_PROCESS_PHYSICS
    c.set_limit(SIDE_LEFT,-120)
    c.set_limit(SIDE_TOP,-60)
    c.set_limit(SIDE_RIGHT,520)
    c.set_limit(SIDE_BOTTOM,300)
    c.limit_smoothed = true
    c.position_smoothing_enabled = true
    c.position_smoothing_speed = 15
    c.position = Vector2(840,600)
    var rows := []
    for i in 3:
        c.force_update_scroll()
        rows.append(sample())
    c.offset = Vector2(4,-3)
    rows.append(sample())
    c.force_update_scroll()
    rows.append(sample())
    c.reset_smoothing()
    rows.append(sample())
    c.force_update_scroll()
    rows.append(sample())
    c.limit_smoothed = false
    c.position = Vector2(-500,-240)
    for i in 3:
        c.force_update_scroll()
        rows.append(sample())
    c.position_smoothing_enabled = false
    c.limit_enabled = false
    c.offset = Vector2.ZERO
    c.position = Vector2(190,105)
    c.align()
    rows.append(sample())
    return rows

func switch_views():
    var c: Camera2D = $Rig/Follow
    var mini: SubViewport = $Mini
    var rows := [views()]
    c.set_custom_viewport(mini)
    rows.append(views())
    c.make_current()
    rows.append(views())
    c.position = Vector2(280,160)
    c.force_update_scroll()
    rows.append(views())
    mini.size = Vector2i(160,100)
    c.force_update_scroll()
    rows.append(views())
    var copy := c.duplicate() as Camera2D
    rows.append([settings(copy),copy.custom_viewport==null,copy.position.x,copy.position.y])
    copy.free()
    c.custom_viewport = get_viewport()
    c.make_current()
    c.position = Vector2(150,70)
    c.force_update_scroll()
    rows.append(views())
    var second := Camera2D.new()
    rows.append(settings(second))
    second.position = Vector2(39,47)
    second.custom_viewport = mini
    add_child(second)
    second.make_current()
    rows.append([views(),second.is_current(),mini.get_camera_2d()==second])
    second.enabled = false
    rows.append([views(),second.is_current(),mini.get_camera_2d()==null])
    second.free()
    c.set_custom_viewport(self)
    c.position = Vector2(160,90)
    c.align()
    rows.append([views(),c.custom_viewport==null])
    var backup := Camera2D.new()
    backup.position = Vector2(28,49)
    add_child(backup)
    c.enabled = false
    rows.append([backup.is_current(),backup.get_target_position().x,views()])
    backup.force_update_scroll()
    rows.append([backup.is_current(),backup.get_target_position().x,views()])
    c.enabled = true
    c.make_current()
    backup.free()
    c.process_callback = Camera2D.CAMERA2D_PROCESS_IDLE
    c.position_smoothing_enabled = true
    c.position_smoothing_speed = 12
    return rows

func move(i: int):
    var rig: Node2D = $Rig
    rig.position = Vector2(44*i,23*i)
"""

DRIVER="""extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://main.tscn").instantiate()
    root.add_child(scene)
    var result = [scene.tracking()]
    await process_frame
    result.append(scene.smooth_limits())
    result.append(scene.switch_views())
    for i in 6:
        scene.move(i)
        await process_frame
        result.append(scene.sample())
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result,"",true,true))
    quit()
"""

REPLAY="""
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const rows=[scene.tracking()]
game.frame(1/60)
rows.push(scene.smooth_limits(),scene.switch_views())
for(let i=0;i<6;i++){
  scene.move(i)
  game.frame(1/60)
  rows.push(scene.sample())
}
console.log(JSON.stringify(rows))
"""


def fixture(work):
    project=work/'source'
    project.mkdir()
    for name,body in [('main.gd',SCRIPT),('main.tscn',SCENE),('project.godot',PROJECT)]:
        (project/name).write_text(body,'utf8')
    return project


def observe(work,project):
    src,user=work/'native',work/'profile'
    stage(project,src)
    invoke(STOCK,src,user,['--editor','--import'])
    driver=work/'driver.gd'
    driver.write_text(DRIVER,'utf8')
    invoke(STOCK,src,user,['--script',str(driver),'--fixed-fps','60','--quit-after','20'])
    return json.loads((src/'.godot/probe.json').read_text('utf8'))


def run(work):
    project=fixture(work)
    expected=observe(work,project)
    module,ir,_,_=compile_case(project,work/'out')
    assert {'camera','camera_follow','camera_viewport','subviewports','parallax','node_duplicate'}<={
        f['id'] for f in ir['features']}
    compare(replay(module,REPLAY),expected,tolerance=1e-4)
    print('PASS Camera2D drag, offsets, zoom, limits, smoothing, custom viewport, copying and Parallax2D')


if __name__=='__main__':
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-camera-follow-',dir=base) as tmp:
        run(Path(tmp))
