"""Imported menu groups, shared masks and user input on stock Godot and both browser renderers."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import shutil
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=400
window/size/viewport_height=240
[rendering]
textures/canvas_textures/default_texture_filter=0
"""
MENU="""[gd_scene format=3]
[sub_resource type="ButtonGroup" id="Group"]
[sub_resource type="ButtonGroup" id="Shared"]
resource_local_to_scene = false
[node name="Menu" type="Control"]
offset_right = 400.0
offset_bottom = 46.0
[node name="A" type="CheckBox" parent="."]
offset_left = 4.0
offset_top = 2.0
offset_right = 108.0
offset_bottom = 44.0
text = "Small"
button_group = SubResource("Group")
[node name="B" type="CheckBox" parent="."]
offset_left = 116.0
offset_top = 2.0
offset_right = 240.0
offset_bottom = 44.0
text = "Large"
button_group = SubResource("Group")
[node name="C" type="CheckBox" parent="."]
offset_left = 252.0
offset_top = 2.0
offset_right = 364.0
offset_bottom = 44.0
text = "Music"
button_group = SubResource("Shared")
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[ext_resource type="PackedScene" path="res://menu.tscn" id="2"]
[ext_resource type="Texture2D" path="res://contrast.png" id="3"]
[ext_resource type="Texture2D" path="res://solid.png" id="4"]
[sub_resource type="BitMap" id="Mask"]
data = {"data": PackedByteArray(63,240,3,63,240,3,63,240,3,63,240,3,63,240,3,63,240,3),"size":Vector2i(12,12)}
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="First" parent="." instance=ExtResource("2")]
[node name="Second" parent="." instance=ExtResource("2")]
offset_top = 52.0
offset_bottom = 98.0
[node name="Under" type="Button" parent="."]
offset_left = 20.0
offset_top = 120.0
offset_right = 116.0
offset_bottom = 216.0
text = "Under"
[node name="Texture" type="TextureButton" parent="."]
offset_left = 20.0
offset_top = 120.0
offset_right = 116.0
offset_bottom = 216.0
texture_normal = ExtResource("3")
texture_focused = ExtResource("4")
texture_click_mask = SubResource("Mask")
stretch_mode = 0
ignore_texture_size = true
[node name="Right" type="Button" parent="."]
offset_left = 140.0
offset_top = 120.0
offset_right = 252.0
offset_bottom = 176.0
text = "Right"
button_mask = 2
keep_pressed_outside = true
"""
SCRIPT="""extends Control
func _ready():
    var a: CheckBox = $First/A
    var d: CheckBox = $Second/A
    a.button_group.pressed.connect(picked)
    d.button_group.pressed.connect(second)
    var t: TextureButton = $Texture
    var u: Button = $Under
    var r: Button = $Right
    t.pressed.connect(hit)
    u.pressed.connect(under)
    r.pressed.connect(right)

func picked(button: BaseButton):
    print("first ",button.name)

func second(button: BaseButton):
    print("second ",button.name)

func hit():
    print("masked")

func under():
    var t: TextureButton = $Texture
    t.get_click_mask().set_bit(9,6,true)
    print("under")

func right():
    var t: TextureButton = $Texture
    t.grab_focus()
    print("right")

func clone_button():
    var a: CheckBox = $First/A
    return a.duplicate()

func created():
    var group := ButtonGroup.new()
    group.set_allow_unpress(true)
    var a := CheckBox.new()
    var b := CheckBox.new()
    a.set_button_group(group)
    b.button_group = group
    a.press()
    b.press()
    var result = [a.button_pressed,b.is_pressed(),group.get_pressed_button()==b,group.is_allow_unpress(),group.get_buttons().size()]
    a.free()
    b.free()
    return result

func exercise(i: int):
    var a: CheckBox = $First/A
    var b: CheckBox = $First/B
    var c: CheckBox = $First/C
    var d: CheckBox = $Second/A
    var e: CheckBox = $Second/C
    if i == 1 or i == 2:
        a.press()
    elif i == 3:
        b.press()
    elif i == 4:
        b.button_pressed = false
    elif i == 5:
        a.button_pressed = true
    elif i == 6:
        b.button_pressed = true
    elif i == 7:
        a.set_pressed_no_signal(true)
    elif i == 8:
        b.disabled = true
        b.button_pressed = false
        b.button_pressed = true
    elif i == 9:
        b.disabled = false
        a.press()
    elif i == 10:
        a.button_group.allow_unpress = true
        a.press()
    elif i == 11:
        d.press()
        c.press()
        e.press()
    elif i == 12:
        b.set_button_group(d.button_group)
    elif i == 13:
        b.press()
    elif i == 14:
        b.button_group = a.button_group
        b.set_pressed_no_signal(false)
        a.button_group.allow_unpress = false
    return [a.get_button_group()==b.button_group,a.button_group!=d.button_group,c.button_group==e.button_group,
        a.button_group.get_buttons().size(),d.button_group.get_buttons().size(),a.button_pressed,b.button_pressed,
        d.button_pressed,c.button_pressed,e.button_pressed]
"""
ACTIONS=[[32,24,1],[154,24,1],[30,78,1],[36,165,1],[96,172,1],[96,172,1],[165,144,1],[165,144,2]]
NATIVE="""extends SceneTree
func _initialize(): run.call_deferred()
func run():
    var scene=load("res://view.tscn").instantiate()
    root.size=Vector2i(400,240)
    root.add_child(scene)
    await process_frame
    var a=scene.get_node("First/A")
    var b=scene.get_node("First/B")
    var t=scene.get_node("Texture")
    var r=scene.get_node("Right")
    var rows=[scene.created()]
    var events=[]
    a.button_group.pressed.connect(func(btn): events.append("group "+str(btn.name)))
    a.toggled.connect(func(v): events.append(["A",v]))
    b.toggled.connect(func(v): events.append(["B",v]))
    a.pressed.connect(func(): events.append("A pressed"))
    b.pressed.connect(func(): events.append("B pressed"))
    t.pressed.connect(func(): events.append("masked"))
    r.pressed.connect(func(): events.append("right"))
    scene.get_node("Under").pressed.connect(func(): events.append("under"))
    for i in range(15):
        events.clear()
        rows.append([scene.exercise(i),events.duplicate()])
    var clone=scene.clone_button()
    rows.append([clone.button_group==a.button_group,a.button_group.get_buttons().size()])
    clone.free()
    rows.append(a.button_group.get_buttons().size())
    for step in ACTIONS:
        events.clear()
        var states=[]
        var motion=InputEventMouseMotion.new()
        motion.position=Vector2(step[0],step[1])
        motion.global_position=motion.position
        root.push_input(motion,true)
        for down in [true,false]:
            var ev=InputEventMouseButton.new()
            ev.position=Vector2(step[0],step[1])
            ev.global_position=ev.position
            ev.button_index=step[2]
            ev.pressed=down
            root.push_input(ev,true)
            states.append([a.get_draw_mode(),b.get_draw_mode(),r.get_draw_mode(),r.is_hovered()])
        await process_frame
        rows.append([states,events.duplicate(),t.texture_click_mask.get_true_bit_count(),t.has_focus(true)])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
""".replace('ACTIONS',str(ACTIONS))
JS="""
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root)
game.frame(1/60)
const a=scene.get_node('First/A'),b=scene.get_node('First/B'),t=scene.get_node('Texture'),r=scene.get_node('Right')
const rows=[scene.created()],events=[]
a.button_group.pressed.connect(btn=>events.push('group '+btn.name))
a.toggled.connect(v=>events.push(['A',v]))
b.toggled.connect(v=>events.push(['B',v]))
a.pressed.connect(()=>events.push('A pressed'))
b.pressed.connect(()=>events.push('B pressed'))
t.pressed.connect(()=>events.push('masked'))
r.pressed.connect(()=>events.push('right'))
scene.get_node('Under').pressed.connect(()=>events.push('under'))
for(let i=0;i<15;i++){
  events.length=0
  rows.push([scene.exercise(i),events.slice()])
}
const clone=scene.clone_button()
rows.push([clone.button_group===a.button_group,a.button_group.get_buttons().length])
clone.free()
rows.push(a.button_group.get_buttons().length)
for(const [x,y,k] of ACTIONS){
  events.length=0
  const states=[]
  for(const down of [true,false]){
    game.tree.inputEvent(new pkg.InputEventMouseButton(new pkg.Vector2(x,y),k,down))
    states.push([a.get_draw_mode(),b.get_draw_mode(),r.get_draw_mode(),r.is_hovered()])
  }
  game.frame(1/60)
  rows.push([states,events.slice(),t.texture_click_mask.get_true_bit_count(),t.has_focus(true)])
}
log(JSON.stringify(rows))
""".replace('ACTIONS',str(ACTIONS))


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('menu.tscn',MENU),('view.gd',SCRIPT),('view.tscn',SCENE)]:
        (project/name).write_text(body,'utf8')
    shutil.copyfile(TESTS/'fixtures/filter/contrast.png',project/'contrast.png')
    shutil.copyfile(TESTS/'fixtures/particles/solid.png',project/'solid.png')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_button_group','ui_texture_button','bitmap','mouse_input','gui_focus'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE))
    for kind,field,diagnostic in [('ButtonGroup','allow_unpress','BUTTON_GROUP'),('BitMap','bits','BITMAP_DATA')]:
        bad=deepcopy(raw)
        spec=next(s for s in bad['catalog'].values() if s['kind']==kind)
        spec[field]=42
        try:
            link(project,bad,events)
        except Unsupported as error:
            assert error.issue['code']==diagnostic,error.issue
        else:
            raise AssertionError('invalid resource accepted '+kind)
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-button-group-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native ButtonGroup local and shared identity, activation signals, mask edits and hover states')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-button-group-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
