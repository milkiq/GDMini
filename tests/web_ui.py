"""Exercise native 4.8 and exported controls, then optionally launch real Chrome."""
from copy import deepcopy
from tempfile import TemporaryDirectory
import argparse
import subprocess

from p5_shared import HOME, TESTS, Path, build_payload, compare, compile_case, link, oracle, replay

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=240
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 320.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="Name" type="LineEdit" parent="."]
offset_left = 8.0
offset_top = 8.0
offset_right = 208.0
offset_bottom = 48.0
placeholder_text = "Name"
max_length = 8
clear_button_enabled = true
[node name="Level" type="HSlider" parent="."]
offset_left = 8.0
offset_top = 56.0
offset_right = 224.0
offset_bottom = 88.0
step = 5.0
tick_count = 5
value = 15.0
[node name="Meter" type="ProgressBar" parent="."]
offset_left = 8.0
offset_top = 96.0
offset_right = 224.0
offset_bottom = 128.0
value = 25.0
[node name="Height" type="VSlider" parent="."]
offset_left = 240.0
offset_top = 8.0
offset_right = 272.0
offset_bottom = 224.0
value = 55.0
[node name="Fx" type="CheckBox" parent="."]
offset_left = 8.0
offset_top = 136.0
offset_right = 128.0
offset_bottom = 168.0
text = "FX"
[node name="Music" type="CheckButton" parent="."]
offset_left = 8.0
offset_top = 176.0
offset_right = 160.0
offset_bottom = 208.0
text = "Music"
"""
SCRIPT = """extends Control
func _ready():
    var line: LineEdit = $Name
    line.text_submitted.connect(_on_submit)
    var sound: CheckBox = $Fx
    sound.toggled.connect(_on_toggle)
    var slider: HSlider = $Level
    slider.value_changed.connect(_on_level)

func _on_submit(value: String):
    print("submit ", value)

func _on_toggle(state: bool):
    print("toggle ", state)

func _on_level(value: float):
    print("level ", value)

func make_line() -> LineEdit:
    var line := LineEdit.new()
    line.set_placeholder("Player")
    line.text = "slot"
    line.select(1, 3)
    return line

func make_widgets() -> String:
    var bar := ProgressBar.new()
    bar.set_fill_mode(ProgressBar.FILL_BOTTOM_TO_TOP)
    var check := CheckButton.new()
    check.text = "New"
    check.set_pressed_no_signal(true)
    var label := Label.new()
    label.text = check.get_text()
    var slider := VSlider.new()
    slider.set_ticks(5)
    var result := label.get_text()
    bar.free()
    check.free()
    slider.free()
    label.free()
    return result

func edit(stage: int):
    var line: LineEdit = $Name
    if stage == 0:
        line.text = "abcd"
        line.caret_column = 2
        line.insert_text_at_caret("XY")
        line.select(1, 4)
    elif stage == 1:
        line.deselect()
        line.delete_char_at_caret()
        line.delete_text(1, 3)
    elif stage == 2:
        line.set_max_length(4)
        line.set_text("123456")
        line.select_all()
    elif stage == 3:
        line.clear()
        line.grab_focus()
    elif stage == 4:
        line.unedit()
        line.release_focus()
    elif stage == 5:
        var slider: HSlider = $Level
        var meter: ProgressBar = $Meter
        slider.share(meter)
        slider.value = 63.0
        meter.page = 45.0
    elif stage == 6:
        var meter: ProgressBar = $Meter
        meter.unshare()
        meter.set_value_no_signal(16.0)
        meter.page = 0.0
        meter.ratio = 0.3
"""
NATIVE = """extends SceneTree
func _initialize():
    run.call_deferred()

func run():
    var scene = load("res://view.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    await process_frame
    var e = scene.make_line()
    var rows = [[e.text, e.placeholder_text, e.get_selected_text(), scene.make_widgets()]]
    e.free()
    for c in scene.get_children():
        var m = c.get_minimum_size()
        rows.append([c.name, m.x, m.y])
    var line = scene.get_node("Name")
    var slider = scene.get_node("Level")
    var height = scene.get_node("Height")
    var meter = scene.get_node("Meter")
    var events = []
    line.text_changed.connect(func(v): events.append(["changed", v]))
    line.text_change_rejected.connect(func(v): events.append(["rejected", v]))
    line.editing_toggled.connect(func(v): events.append(["edit", v]))
    meter.value_changed.connect(func(v): events.append(["meter", v]))
    meter.changed.connect(func(): events.append(["range"]))
    slider.drag_started.connect(func(): events.append(["begin"]))
    slider.drag_ended.connect(func(v): events.append(["end", v]))
    slider.value_changed.connect(func(v): events.append(["value", v]))
    for step in range(7):
        events.clear()
        scene.edit(step)
        await process_frame
        await process_frame
        rows.append([line.text, line.caret_column, line.get_selection_from_column() if line.has_selection() else -1,
            line.get_selection_to_column() if line.has_selection() else -1,
            line.get_selected_text(), line.is_editing(), slider.value, meter.value, meter.ratio, events.duplicate()])
    for op in [[66, 70, 1], [116, 70, 2], [116, 70, 0], [255, 66, 1], [255, 66, 0],
               [20, 150, 1], [20, 150, 0], [25, 190, 1], [25, 190, 0]]:
        events.clear()
        var ev
        if op[1] > 128:
            scene.get_node("Fx" if op[1] == 150 else "Music").grab_focus()
            ev = InputEventKey.new()
            ev.keycode = KEY_SPACE
            ev.pressed = op[2] == 1
        elif op[2] == 2:
            ev = InputEventMouseMotion.new()
            ev.relative = Vector2(50, 0)
            ev.button_mask = MOUSE_BUTTON_MASK_LEFT
        else:
            ev = InputEventMouseButton.new()
            ev.button_index = MOUSE_BUTTON_LEFT
            ev.pressed = op[2] == 1
        if op[1] <= 128:
            ev.position = Vector2(op[0], op[1])
        root.push_input(ev, true)
        await process_frame
        rows.append([slider.value, height.value, scene.get_node("Fx").button_pressed,
            scene.get_node("Music").button_pressed, events.duplicate()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS = """
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
game.frame(0);game.frame(0)
const e=scene.make_line()
const rows=[[e.text,e.placeholder_text,e.get_selected_text(),scene.make_widgets()]]
for(const c of scene.get_children()){
  const m=c.get_minimum_size()
  rows.push([c.name,m.x,m.y])
}
const [line,slider,meter,height,fx,music]=scene.get_children(),events=[]
line.text_changed.connect(v=>events.push(['changed',v]))
line.text_change_rejected.connect(v=>events.push(['rejected',v]))
line.editing_toggled.connect(v=>events.push(['edit',v]))
meter.value_changed.connect(v=>events.push(['meter',v]))
meter.changed.connect(()=>events.push(['range']))
slider.drag_started.connect(()=>events.push(['begin']))
slider.drag_ended.connect(v=>events.push(['end',v]))
slider.value_changed.connect(v=>events.push(['value',v]))
for(let step=0;step<7;step++){
  events.length=0
  scene.edit(step)
  game.frame(1/60);game.frame(1/60)
  rows.push([line.text,line.caret_column,line.get_selection_from_column(),line.get_selection_to_column(),
    line.get_selected_text(),line.is_editing(),slider.value,meter.value,meter.ratio,[...events]])
}
for(const [x,y,op] of [[66,70,1],[116,70,2],[116,70,0],[255,66,1],[255,66,0],
                        [20,150,1],[20,150,0],[25,190,1],[25,190,0]]){
  events.length=0
  const pos=new pkg.Vector2(x,y)
  if(y>128)(y===150?fx:music).grab_focus()
  game.tree.inputEvent(y>128?new pkg.InputEventKey(32,32,op===1):
    op===2?new pkg.InputEventMouseMotion(pos,new pkg.Vector2(50,0),1):
    new pkg.InputEventMouseButton(pos,1,op===1))
  game.frame(0)
  rows.push([slider.value,height.value,fx.button_pressed,music.button_pressed,[...events]])
}
log(JSON.stringify(rows))
"""


def run(work, chrome):
    project = work / 'project'
    project.mkdir()
    for name, body in [('project.godot', PROJECT), ('view.tscn', SCENE), ('view.gd', SCRIPT)]:
        (project / name).write_text(body, 'utf8')
    module, ir, raw, records = compile_case(project, work / 'out')
    assert {'ui_slider', 'ui_check', 'ui_line_edit', 'event_actions', 'mouse_input'} <= {
        f['id'] for f in ir['features']}
    expected = oracle(project, NATIVE)
    actual = replay(module, JS)
    assert expected[-1][2:4] == [True, True] and expected[-1][0:2] == [50, 75], expected[-1]
    try:
        compare(actual, expected, tolerance=1e-5)
    except AssertionError:
        for a, b in zip(actual, expected):
            if a != b:
                print('export', a, 'native', b)
        raise
    if chrome:
        linked, files, issues = link(project, deepcopy(raw), records)
        assert not issues, issues
        dest = work / 'browser'
        dest.mkdir()
        build_payload(dest, 'browser', linked, files, 'webgl2')
        subprocess.run(['node', TESTS / 'web-ui-browser.cjs', dest], check=True, cwd=HOME, timeout=60)
    print('PASS native LineEdit, shared Range, slider drag, toggles, compiled constructors')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    base = HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='ui-input-', dir=base) as tmp:
        run(Path(tmp), parser.parse_args().chrome)
