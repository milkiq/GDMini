"""One small ColorPicker / ColorPickerButton fixture, replayed on stock 4.8 and the linked module."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT = """config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=900
window/size/viewport_height=740
[gdmini]
ui_text="res://words.txt"
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 900.0
offset_bottom = 740.0
script = ExtResource("1")
[node name="Clip" type="Control" parent="."]
offset_left = 12.0
offset_top = 12.0
offset_right = 292.0
offset_bottom = 712.0
clip_contents = true
[node name="Picker" type="ColorPicker" parent="Clip"]
color = Color(1, 0, 0, 0.6)
[node name="Pick" type="ColorPickerButton" parent="."]
offset_left = 500.0
offset_top = 40.0
offset_right = 628.0
offset_bottom = 78.0
color = Color(0.125, 0.5, 0.875, 1)
edit_alpha = false
[node name="Compact" type="ColorPicker" parent="."]
offset_left = 706.0
offset_top = 240.0
color = Color(0.75, 0.25, 0.5, 0.35)
color_mode = 1
picker_shape = 2
edit_alpha = false
edit_intensity = false
deferred_mode = true
can_add_swatches = false
sampler_visible = false
color_modes_visible = false
sliders_visible = false
hex_visible = false
presets_visible = false
theme_override_constants/margin = 6
theme_override_constants/sv_width = 140
theme_override_constants/sv_height = 140
theme_override_constants/h_width = 18
[connection signal="preset_added" from="Clip/Picker" to="." method="added"]
[connection signal="preset_removed" from="Clip/Picker" to="." method="removed"]
"""
SCRIPT = """extends Control
var events: Array = []

func _ready():
    var p: ColorPicker = $Clip/Picker
    var b: ColorPickerButton = $Pick
    p.color_changed.connect(changed)
    b.picker_created.connect(created)
    b.popup_closed.connect(closed)
    b.color_changed.connect(button_color)
    b.toggled.connect(toggle)

func created():
    events.append("created")
    print("created")

func closed():
    events.append("closed")
    print("closed")

func toggle(down: bool):
    events.append(["toggle",down])

func changed(c: Color):
    events.append(["color",c.r,c.g,c.b,c.a])
    print("color ",c.to_html())

func added(c: Color):
    events.append(["add",c.to_html()])

func removed(c: Color):
    events.append(["remove",c.to_html()])

func button_color(c: Color):
    events.append(["button",c.r,c.g,c.b,c.a])
    print("button ",c.to_html())

func flags(p: ColorPicker):
    return [p.get_pick_color().to_html(),p.is_editing_alpha(),p.is_editing_intensity(),
        p.get_color_mode(),p.is_deferred_mode(),p.get_picker_shape(),p.are_swatches_enabled(),
        p.is_sampler_visible(),p.are_modes_visible(),p.are_sliders_visible(),p.is_hex_visible(),
        p.are_presets_visible(),p.get_child_count(),p.get_class(),p.is_class("VBoxContainer")]

func defaults():
    var p := ColorPicker.new()
    var b := ColorPickerButton.new()
    var data = [flags(p),b.get_pick_color().to_html(),b.is_editing_alpha(),b.is_editing_intensity(),
        b.toggle_mode,b.button_pressed,b.get_child_count(true)]
    p.set_color_mode(ColorPicker.MODE_OKHSL)
    p.set_picker_shape(ColorPicker.SHAPE_OK_HL_RECTANGLE)
    p.set_pick_color(Color(0.25,0.5,0.75,0.125))
    p.set_deferred_mode(true)
    p.set_edit_alpha(false)
    p.set_edit_intensity(false)
    p.set_can_add_swatches(false)
    p.set_sampler_visible(false)
    p.set_modes_visible(false)
    p.set_sliders_visible(false)
    p.set_hex_visible(false)
    p.set_presets_visible(false)
    data.append(flags(p))
    p.free()
    b.free()
    return data

func prepare():
    var p: ColorPicker = $Clip/Picker
    var c: ColorPicker = $Compact
    var b: ColorPickerButton = $Pick
    var result = [flags(p),flags(c),b.get_class(),b.get_child_count(),b.get_child_count(true)]
    p.add_preset(Color.RED)
    p.add_preset(Color.GREEN)
    p.add_preset(Color.BLUE)
    p.add_preset(Color.RED)
    p.erase_preset(Color.BLUE)
    p.erase_preset(Color.MAGENTA)
    var palette := p.get_presets()
    palette[0] = Color.BLACK
    var snapshot := p.get_presets()
    result.append([typeof(snapshot),snapshot.size(),snapshot[0].to_html(),snapshot[1].to_html()])
    c.color_changed.connect(changed)
    c.add_recent_preset(Color.BLUE)
    c.add_recent_preset(Color.GREEN)
    c.add_recent_preset(Color.BLUE)
    c.add_recent_preset(Color.BLUE)
    result.append([c.color.to_html(),c.get_recent_presets()[0].to_html()])
    for i in range(11):
        c.add_recent_preset(Color(float(i)/12.0,0.5,0.1))
    var recent := c.get_recent_presets()
    result.append([typeof(recent),recent.size(),recent[0].to_html(),recent[8].to_html()])
    c.erase_recent_preset(recent[0])
    result.append(c.get_recent_presets().size())
    var copy := c.duplicate() as ColorPicker
    var copy_button := b.duplicate() as ColorPickerButton
    result.append([flags(copy),copy.get_recent_presets().size(),copy_button.color.to_html(),
        copy_button.edit_alpha,copy_button.edit_intensity,copy_button.toggle_mode])
    copy.free()
    copy_button.free()
    return result

func popup_info():
    var b: ColorPickerButton = $Pick
    var p := b.get_picker()
    var panel := b.get_popup()
    return [p == b.get_picker(),panel == b.get_popup(),panel.get_class(),panel.is_visible(),
        b.button_pressed,b.get_child_count(),b.get_child_count(true),p.is_inside_tree(),
        p.get_parent() == panel,p.edit_alpha,p.edit_intensity,p.color.to_html(),b.color.to_html()]

func change_popup():
    var b: ColorPickerButton = $Pick
    var p := b.get_picker()
    b.set_pick_color(Color(0.2,0.4,0.6,0.8))
    b.set_edit_intensity(false)
    b.set_edit_alpha(true)
    var result = popup_info()
    p.set_pick_color(Color(0.6,0.5,0.4))
    result.append(popup_info())
    p.color_changed.emit(p.color)
    result.append(popup_info())
    b.get_popup().hide()
    b.get_popup().hide()
    result.append(popup_info())
    return result
"""

# Local picker coordinates. down / move / up are separate samples so the
# deferred case checks both live color updates and the absence of early signals.
OPS = [
    [285, 70, 1], [132, 68, 1, 196, 132], [272, 68, 1, 272, 132],
    [115, 342, 1], [115, 482, 1], [120, 307, 1], [17, 550, 1],
    [17, 613, 1], [42, 613, 1], [42, 613, 2], [42, 613, 2], [17, 613, 1],
    [115, 342, 1, 170, 342], [144, 447, 1], [17, 645, 1], [48, 680, 1],
]
NATIVE = """extends SceneTree
func _initialize():
    run.call_deferred()
func mouse(view,at,button,down):
    var e = InputEventMouseButton.new()
    e.position = at
    e.button_index = button
    e.pressed = down
    view.push_input(e,true)
func sizes(p):
    var m=p.get_minimum_size()
    return [m.x,m.y]
func state(p,events):
    var c=p.color
    return [[c.r,c.g,c.b,c.a],p.color_mode,p.get_presets().size(),p.get_recent_presets().size(),events.duplicate()]
func hide_sampler_notice(node):
    # macOS adds a desktop permission row that changes the entire field's geometry.
    if node is LinkButton and node.text == "Screen Recording permission missing!":
        var row = node.get_parent()
        row.visibility_changed.connect(row.hide)
        row.hide()
        return
    for child in node.get_children(true):
        hide_sampler_notice(child)
func run():
    root.size=Vector2i(900,740)
    root.gui_embed_subwindows=true
    var scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    var p=scene.get_node("Clip/Picker")
    var b=scene.get_node("Pick")
    if OS.has_feature("macos"):
        hide_sampler_notice(p)
        b.picker_created.connect(func(): hide_sampler_notice(b.get_picker()))
    for frame in 3:await process_frame
    var rows=[scene.defaults(),scene.prepare(),sizes(p),sizes(scene.get_node("Compact")),scene.events.duplicate()]
    var ops=OPS
    for i in ops.size():
        scene.events.clear()
        p.deferred_mode=i==2 or i==12
        p.can_add_swatches=i<10
        var op=ops[i]
        var at=Vector2(op[0]+12,op[1]+12)
        mouse(root,at,op[2],true)
        rows.append(state(p,scene.events))
        if op.size()>3:
            var motion=InputEventMouseMotion.new()
            motion.button_mask=MOUSE_BUTTON_MASK_LEFT
            motion.position=Vector2(op[3]+12,op[4]+12)
            motion.relative=motion.position-at
            root.push_input(motion,true)
            at=motion.position
            rows.append(state(p,scene.events))
        mouse(root,at,op[2],false)
        await process_frame
        await process_frame
        rows.append([state(p,scene.events),sizes(p)])
    scene.events.clear()
    mouse(root,Vector2(545,55),1,true)
    mouse(root,Vector2(545,55),1,false)
    for frame in 3:await process_frame
    var panel=b.get_popup()
    rows.append([scene.popup_info(),scene.events.duplicate(),panel.position.x,panel.position.y,panel.size.x,panel.size.y])
    mouse(panel,Vector2(136,72),1,true)
    mouse(panel,Vector2(136,72),1,false)
    rows.append([scene.popup_info(),scene.events.duplicate()])
    rows.append([scene.change_popup(),scene.events.duplicate()])
    for shape in [1,2,3,5,6,0]:
        p.picker_shape=shape
        p.color=Color(0.25,0.5,0.75,0.375)
        for frame in 2:await process_frame
        scene.events.clear()
        for down in [true,false]:mouse(root,Vector2(185,92),1,down)
        rows.append(scene.events.duplicate())
    for mode in [0,1,2,3]:
        p.color_mode=mode
        p.color=Color(0.25,0.5,0.75,0.375)
        for frame in 2:await process_frame
        scene.events.clear()
        for down in [true,false]:mouse(root,Vector2(127,354),1,down)
        rows.append(scene.events.duplicate())
    p.color_mode=1
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
""".replace('OPS', json.dumps(OPS))

JS = """
import assert from 'node:assert/strict'
const output=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root),[clip,b,compact]=scene.get_children(),p=clip.get_child(0)
const frame=()=>game.frame(1/60)
const point=(x,y)=>new pkg.Vector2(x,y)
const mouse=(at,button,down)=>game.tree.inputEvent(new pkg.InputEventMouseButton(at,button,down))
const tap=(x,y)=>{for(const down of [true,false])mouse(point(x,y),1,down)}
const sizes=p=>{const m=p.get_minimum_size();return [m.x,m.y]}
const state=()=>[[p.color.r,p.color.g,p.color.b,p.color.a],p.color_mode,p.get_presets().length,
  p.get_recent_presets().length,scene.events.slice()]
frame();frame()
const commands=frame(),field=commands.find(c=>c.texture?.runtimePixels&&c.transform[4]===16)
const Color=p.color.constructor
assert.ok(field&&field.size.x===256)
assert.deepEqual(field.clip,[12,12,280,607])
const pixels=field.texture.runtimePixels(),data=pixels.data
assert.deepEqual([...data.slice(0,4)],[255,255,255,255])
assert.deepEqual([...data.slice(4*pixels.width-4,4*pixels.width)],[255,0,0,255])
assert.deepEqual([...data.slice(-4)],[0,0,0,255])
assert.equal(frame().find(c=>c.texture?.asset===field.texture.asset).texture.runtimePixels(),pixels)
const rows=[scene.defaults(),scene.prepare(),sizes(p),sizes(compact),scene.events.slice()]
for(const [i,op] of OPS.entries()){
  scene.events.length=0
  p.deferred_mode=i===2||i===12
  p.can_add_swatches=i<10
  let at=point(op[0]+12,op[1]+12)
  mouse(at,op[2],true)
  rows.push(state())
  if(op.length>3){
    const dest=point(op[3]+12,op[4]+12)
    game.tree.inputEvent(new pkg.InputEventMouseMotion(dest,dest.minus(at),1))
    at=dest
    rows.push(state())
  }
  mouse(at,op[2],false)
  frame();frame()
  rows.push([state(),sizes(p)])
}
scene.events.length=0
tap(545,55)
frame();frame()
const shown=frame(),panel=b.get_popup()
rows.push([scene.popup_info(),scene.events.slice(),panel.position.x,panel.position.y,panel.size.x,panel.size.y])
assert.ok(shown.some(c=>c.texture?.runtimePixels&&c.transform[4]===panel.position.x+8))
tap(panel.position.x+136,panel.position.y+72)
rows.push([scene.popup_info(),scene.events.slice()])
rows.push([scene.change_popup(),scene.events.slice()])
assert.ok(!frame().some(c=>c.texture?.runtimePixels&&c.transform[4]===panel.position.x+8))
for(const shape of [1,2,3,5,6,0]){
  p.picker_shape=shape
  p.color=new Color(.25,.5,.75,.375)
  frame();frame()
  scene.events.length=0
  tap(185,92)
  rows.push(scene.events.slice())
}
for(const mode of [0,1,2,3]){
  p.color_mode=mode
  p.color=new Color(.25,.5,.75,.375)
  frame();frame()
  scene.events.length=0
  tap(127,354)
  rows.push(scene.events.slice())
}
p.color_mode=1

// Extra input / rendering assertions independent of editor internals.
const key=(k,u=0,mods={})=>game.tree.inputEvent(new pkg.InputEventKey(k,k,true,mods,false,u))
const type=(x,y,value)=>{
  tap(x,y)
  key(65,0,{ctrl:true})
  for(const ch of value)key(ch.charCodeAt(0),ch.charCodeAt(0))
  key(4194309)
}
type(145,529,'33669980')
assert.equal(p.color.r,Math.fround(.2))
assert.equal(p.color.a,Math.fround(128/255))
p.edit_alpha=false;p.color_mode=0;frame()
type(145,494,'red')
assert.equal(p.color.r,1)
assert.equal(p.color.a,Math.fround(128/255))
const prior=p.color
type(145,494,'invalid')
assert.ok(prior.equals(p.color))
type(243,354,'128')
assert.equal(p.color.r,Math.fround(128/255))
assert.ok(p.get_recent_presets().at(-1).equals(p.color))
p.edit_alpha=true;frame()
scene.events.length=0
for(const down of [true,false])game.tree.inputEvent(new pkg.InputEventScreenTouch(point(144,80),3,down))
assert.equal(scene.events.length,2)
for(const n of [1,2,3,5,6,4,0]){
  p.picker_shape=n
  const list=frame().filter(c=>c.texture?.runtimePixels&&c.transform[4]<295&&c.transform[5]===16)
  assert.equal(list.length,n===4?0:n===1?1:2)
  if(!list.length)continue
  const field=list[0],at=field.transform
  tap(at[4]+field.size.x*.55,at[5]+field.size.y*.25)
  assert.ok([p.color.r,p.color.g,p.color.b,p.color.a].every(Number.isFinite))
}
const before=b.color
tap(545,55);frame()
tap(panel.position.x+104,panel.position.y+86)
assert.ok(!before.equals(b.color))
key(4194305)
assert.ok(before.equals(b.color)&&!panel.visible&&!b.button_pressed)
tap(545,55);frame()
for(const ch of 'abc123')key(ch.charCodeAt(0),ch.charCodeAt(0))
key(4194309)
assert.equal(b.color.r,Math.fround(171/255))
assert.equal(b.color.b,Math.fround(35/255))
panel.hide()
tap(545,55);frame();tap(845,58)
assert.ok(!panel.visible&&!b.button_pressed)
b.disabled=true;tap(545,55)
assert.equal(panel.visible,false)
output(JSON.stringify(rows))
""".replace('OPS', json.dumps(OPS))


PRUNE = """
import assert from 'node:assert/strict'
import {build} from 'esbuild'
for(const name of ['Button','ColorPicker']){
  const result=await build({
    stdin:{contents:'export {'+name+'} from "./dist/index.js"',resolveDir:process.cwd()},
    bundle:true,write:false,format:'esm',platform:'neutral',metafile:true,treeShaking:true,
  })
  const inputs=Object.values(result.metafile.outputs)[0].inputs
  const kept=Object.keys(inputs).filter(k=>inputs[k].bytesInOutput>0&&/ui-(color|menu|popup)/.test(k)).sort()
  assert.deepEqual(kept,name==='Button'?[]:['dist/ui-color-field.js','dist/ui-color-picker.js'])
}
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name, body in [('project.godot', PROJECT), ('view.tscn', SCENE), ('view.gd', SCRIPT), ('words.txt', 'Color\n')]:
        (project / name).write_text(body, 'utf8')


def run(work, chrome=False):
    project = work / 'project'
    write(project)
    module, ir, raw, events = compile_case(project, work / 'out')
    assert {'ui_color_picker', 'ui_color_picker_button', 'ui_line_edit', 'gui_focus', 'color_ok_hsl'} <= {f['id'] for f in ir['features']}
    modules = json.loads((work / 'out/report/modules.json').read_text('utf8'))
    assert {'dist/ui-color-picker.js', 'dist/ui-color-field.js', 'dist/ui-color-picker-button.js'} <= modules.keys()
    assert not {'dist/ui-popup-menu.js', 'dist/ui-menu.js', 'dist/ui-tree.js'} & modules.keys()
    compare(replay(module, JS), oracle(project, NATIVE), tolerance=1e-5)
    subprocess.run(['node', '--input-type=module', '-e', PRUNE], cwd=HOME, check=True, timeout=12)
    for key, value in [('picker_shape', 7), ('color_mode', 4), ('edit_alpha', 1), ('color', 0)]:
        bad = deepcopy(raw)
        picker = next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name'] == 'Picker')
        picker['props'] = [[k, v] for k, v in picker['props'] if k != key] + [[key, value]]
        try:
            _, _, issues = link(project, bad, events)
        except Unsupported as error:
            issues = [error.issue]
        assert any(e['code'] in ('UI_MODE', 'UI_COLOR') and e['feature'] == key for e in issues), issues
    if chrome:
        ir, files, issues = link(project, deepcopy(raw), events)
        assert not issues, issues
        for renderer in ('canvas2d', 'webgl2'):
            dest = work / renderer
            dest.mkdir()
            build_payload(dest, 'browser', ir, files, renderer)
        subprocess.run(['node', TESTS / 'web-color-picker-browser.cjs', work], cwd=HOME, check=True, timeout=75)
    print('PASS ColorPicker / ColorPickerButton stock 4.8 API, presets, deferred input, clipping and popup')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    base = HOME / '.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-color-picker-', dir=base) as tmp:
        run(Path(tmp), parser.parse_args().chrome)
