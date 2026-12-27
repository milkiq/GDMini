"""Compare native Godot 4.8 and the compiled module on resizing and reflow."""
from copy import deepcopy
from tempfile import TemporaryDirectory
from p5_shared import HOME, Path, compare, compile_case, link, oracle, replay

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
"""
SCRIPT = """extends Node
func reflow():
    var grid: GridContainer = $Grid
    grid.columns = 2
    var aspect: AspectRatioContainer = $Aspect
    aspect.set_stretch_mode(AspectRatioContainer.STRETCH_COVER)
    aspect.alignment_horizontal = AspectRatioContainer.ALIGNMENT_END
    var center: CenterContainer = $Center
    center.use_top_left = true
    var flow: HFlowContainer = $Row
    flow.reverse_fill = true
    var vflow: VFlowContainer = $Column
    vflow.alignment = FlowContainer.ALIGNMENT_CENTER
    vflow.last_wrap_alignment = FlowContainer.LAST_WRAP_ALIGNMENT_END

func make_grid() -> GridContainer:
    var grid := GridContainer.new()
    grid.set_columns(3)
    return grid
"""
NATIVE = """extends SceneTree
func _initialize():
    run.call_deferred()
func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    var dynamic_grid = scene.make_grid()
    var rows = [dynamic_grid.get_columns()]
    dynamic_grid.free()
    for stage in range(4):
        if stage == 1:
            scene.reflow()
        for box in scene.get_children():
            if stage == 2:
                box.get_child(1).hide()
                box.size = Vector2(113.5, 91)
            if stage == 3:
                box.get_child(1).show()
                box.get_child(0).custom_minimum_size = Vector2(39,31)
                box.size = Vector2(205, 117)
        await process_frame
        await process_frame
        for box in scene.get_children():
            var m = box.get_minimum_size()
            var row = [box.name, m.x, m.y, box.size.x, box.size.y, box.get_line_count() if box is FlowContainer else null]
            for child in box.get_children():
                if child.visible:
                    row.append([child.position.x, child.position.y, child.size.x, child.size.y])
            rows.append(row)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS = """
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
const rows=[scene.make_grid().get_columns()]
for(let step=0;step<4;step++){
  if(step===1)scene.reflow()
  for(const box of scene.get_children()){
    const V=box.size.constructor
    if(step===2){box.get_child(1).hide();box.size=new V(113.5,91)}
    if(step===3){
      box.get_child(1).show()
      box.get_child(0).custom_minimum_size=new V(39,31)
      box.size=new V(205,117)
    }
  }
  game.frame(0)
  game.frame(0)
  for(const box of scene.get_children()){
    const m=box.get_minimum_size()
    const row=[box.name,m.x,m.y,box.size.x,box.size.y,box.get_line_count?.()??null]
    for(const c of box.get_children())if(c.visible)row.push([c.position.x,c.position.y,c.size.x,c.size.y])
    rows.push(row)
  }
}
console.log(JSON.stringify(rows))
"""


def scene():
    rows = [SCENE]
    gaps = 'theme_override_constants/h_separation = 5\ntheme_override_constants/v_separation = 7'
    for name, kind, settings in [
        ('Grid', 'GridContainer', 'columns = 3\n' + gaps),
        ('EmptyCols', 'GridContainer', 'columns = 10\n' + gaps),
        ('Center', 'CenterContainer', ''),
        ('Aspect', 'AspectRatioContainer', 'ratio = 1.75'),
        ('Row', 'HFlowContainer', gaps),
        ('Column', 'VFlowContainer', gaps),
        ('Flow', 'FlowContainer', 'alignment = 2\n' + gaps),
    ]:
        rows += [f'[node name="{name}" type="{kind}" parent="."]',
                 'offset_right = 142.0', 'offset_bottom = 97.0', settings]
        for idx, (x, y, h, v) in enumerate([
            (31, 11, 3, 1), (40, 25, 4, 8), (15, 19, 3, 1), (19, 20, 1, 3),
            (29, 18, 8, 1), (19, 17, 0, 4), (13, 12, 1, 1),
        ]):
            child = ('HSeparator', 'VSeparator')[idx] if idx < 2 else 'Control'
            rows += [f'[node name="Item{idx}" type="{child}" parent="{name}"]',
                     f'custom_minimum_size = Vector2({x}, {y})', 'layout_mode = 2',
                     f'size_flags_horizontal = {h}', f'size_flags_vertical = {v}']
    return '\n'.join(rows) + '\n'


def run(work):
    project = work / 'layout'
    project.mkdir()
    for name, content in [('project.godot', PROJECT), ('view.tscn', scene()), ('view.gd', SCRIPT)]:
        (project / name).write_text(content, 'utf8')
    module, ir, raw, events = compile_case(project, work / 'out')
    assert 'ui_layout' in {f['id'] for f in ir['features']}
    expected = oracle(project, NATIVE)
    actual = replay(module, JS)
    assert len(expected) == 29 and expected[0] == 3
    compare(actual, expected, tolerance=1e-5)
    bad = deepcopy(raw)
    for item in bad['scenes']['res://view.tscn']['nodes']:
        for prop in item['props']:
            if prop[0] in ('columns', 'ratio'):
                prop[1] = 0
    issues = link(project, bad, events)[2]
    assert {i['feature'] for i in issues if i['code'] == 'UI_LAYOUT'} == {'columns', 'ratio'}, issues
    print('PASS 28 native layout snapshots, scene and dynamic constructors, invalid layout diagnostics')


if __name__ == '__main__':
    base = HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='ui-layout-', dir=base) as tmp:
        run(Path(tmp))
