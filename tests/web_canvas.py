"""CanvasItem methods, layer masks, viewport transforms and local pointer coordinates."""
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from web_values import PROBE, DRIVER
from cli import project_build
from source import toolcheck

MAIN = '''extends Node2D

func attributes() -> Array:
    var cv: Node2D = $Mask
    var other: Node2D = $Other
    var layer: CanvasLayer = $Overlay
    var panel: Node2D = $Overlay/Panel
    var win := get_viewport()
    var row := [cv.is_visible(),cv.get_visibility_layer(),cv.get_visibility_layer_bit(2),
        cv.get_z_index(),cv.is_z_relative(),cv.is_draw_behind_parent_enabled(),cv.get_texture_filter(),
        win.get_canvas_cull_mask(),win.get_canvas_cull_mask_bit(0),win.get_canvas_cull_mask_bit(31),
        cv.get_canvas_layer_node()==null,panel.get_canvas_layer_node()==layer]
    cv.set_visible(false)
    row.append([cv.is_visible(), cv.is_visible_in_tree()])
    cv.set_visible(true)
    cv.set_modulate(Color(0.5,0.25,1,0.75))
    cv.set_self_modulate(Color(0.2,0.4,0.6,0.8))
    cv.set_draw_behind_parent(true)
    cv.set_z_index(-3)
    cv.set_z_as_relative(false)
    cv.set_texture_filter(CanvasItem.TEXTURE_FILTER_NEAREST)
    row.append([cv.is_visible(),cv.get_modulate(),cv.get_self_modulate(),cv.is_draw_behind_parent_enabled(),
        cv.get_z_index(),cv.is_z_relative(),cv.get_texture_filter()])
    cv.visibility_layer = 0
    cv.set_visibility_layer_bit(31,true)
    cv.set_visibility_layer_bit(1,true)
    win.set_canvas_cull_mask(1)
    row.append([cv.visibility_layer,cv.get_visibility_layer_bit(31),cv.get_visibility_layer_bit(0),
        win.canvas_cull_mask,win.get_canvas_cull_mask_bit(31),cv.is_visible_in_tree()])
    win.set_canvas_cull_mask_bit(31,true)
    win.set_canvas_cull_mask_bit(0,false)
    row.append([win.canvas_cull_mask,win.get_canvas_cull_mask_bit(31)])
    cv.set_visibility_layer(1)
    win.canvas_cull_mask = -1
    row.append([cv.visibility_layer,win.canvas_cull_mask])
    row.append([cv.get_index(),other.get_index()])
    cv.move_to_front()
    row.append([cv.get_index(),other.get_index()])
    return row

func transforms() -> Array:
    var cv: Node2D = $Mask
    cv.position = Vector2(10,5)
    cv.scale = Vector2(2,3)
    var local := InputEventMouseButton.new()
    local.position = Vector2(30,20)
    var mapped := cv.make_input_local(local) as InputEventMouseButton
    return [mapped.position,local.position,mapped == local,cv.get_viewport_transform(),
        cv.get_screen_transform(),cv.get_global_transform_with_canvas()]
'''
SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Root" type="Node2D"]
script = ExtResource("1")
[node name="Mask" type="Node2D" parent="."]
visibility_layer = 4
[node name="Other" type="Node2D" parent="."]
[node name="Overlay" type="CanvasLayer" parent="."]
[node name="Panel" type="Node2D" parent="Overlay"]
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text(SCENE,'utf8')
    (project / 'main.gd').write_text(MAIN,'utf8')
    calls='[["attributes",[]],["transforms",[]]]'
    probe=PROBE.replace('func _initialize():','func _initialize():\n    call_deferred("_probe")\nfunc _probe():')
    probe=probe.replace('    var rows = []','    root.add_child(n)\n    var rows = []')
    expected=oracle(project,probe.replace('CALLS',calls))
    for renderer in ('webgl2','webgl3d'):
        dest=work/renderer
        result=project_build(project,dest,'module',renderer=renderer,single_package=True)
        assert result['status']=='built', result.get('issues',result)
        rows=replay(dest/'payload/game.mjs',DRIVER.replace('CALLS',calls))
        compare(rows[0],expected[0],renderer+' attributes')
        compare(rows[1],expected[1],renderer+' transforms',tolerance=1e-6)
        print('PASS',renderer,'canvas methods, masks, transforms and input localization')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-canvas-',dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP']=folder
        run(Path(folder))
