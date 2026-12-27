"""Compare multiline editing and signal timing against an imported Godot 4.8 project."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=400
window/size/viewport_height=240
"""
SCENE="""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 240.0
script = ExtResource("1")
[node name="Note" type="TextEdit" parent="."]
offset_left = 8.0
offset_top = 8.0
offset_right = 208.0
offset_bottom = 98.0
placeholder_text = "Write here"
highlight_current_line = true
theme_override_colors/current_line_color = Color(0.7,0.1,0.2,1)
theme_override_colors/selection_color = Color(0.1,0.1,0.9,1)
[node name="Read" type="TextEdit" parent="."]
offset_left = 220.0
offset_top = 8.0
offset_right = 360.0
offset_bottom = 98.0
text = "Read\\nOnly"
editable = false
theme_override_constants/line_spacing = 2
[node name="Next" type="LineEdit" parent="."]
offset_left = 8.0
offset_top = 118.0
offset_right = 224.0
offset_bottom = 158.0
"""
SCRIPT=r'''extends Control

func _ready():
    var edit: TextEdit = $Note
    edit.text_changed.connect(change)

func change():
    var edit: TextEdit = $Note
    print("lines ",edit.get_line_count()," caret ",edit.get_caret_line()," ",edit.get_caret_column())

func created():
    var edit := TextEdit.new()
    edit.text = "one two one\nthree ONE"
    var a := edit.search("one",0,0,1)
    var b := edit.search("ONE",TextEdit.SEARCH_MATCH_CASE,0,0)
    var c := edit.search("one",TextEdit.SEARCH_BACKWARDS,0,0)
    var result = [a.x,a.y,b.x,b.y,c.x,c.y,edit.get_line_count(),edit.get_line(1)]
    edit.free()
    return result

func action(i: int):
    var edit: TextEdit = $Note
    if i == 0:
        edit.text = "Apple\n  Blue\nCherry"
    elif i == 1:
        edit.set_caret_line(1)
        edit.set_caret_column(4)
    elif i == 2:
        edit.select(0,2,1,3)
    elif i == 3:
        edit.insert_text_at_caret("X\nY")
    elif i == 4:
        edit.backspace()
    elif i == 5:
        edit.undo()
    elif i == 6:
        edit.redo()
    elif i == 7:
        edit.set_line(0,"Fruit")
    elif i == 8:
        edit.insert_line_at(1,"Mint")
    elif i == 9:
        edit.remove_line_at(1)
    elif i == 10:
        edit.swap_lines(0,2)
    elif i == 11:
        edit.insert_text("L",0,2)
    elif i == 12:
        edit.remove_text(0,2,1,2)
    elif i == 13:
        edit.select_all()
    elif i == 14:
        edit.delete_selection()
    elif i == 15:
        edit.text = "A\nB\nC\nD\nE\nF\nG"
    elif i == 16:
        edit.set_caret_line(6)
        edit.tag_saved_version()
    elif i == 17:
        edit.scroll_vertical = 1.0
    elif i == 18:
        edit.scroll_fit_content_height = true
    elif i == 19:
        edit.scroll_fit_content_height = false
        edit.clear()
    elif i == 20:
        edit.clear_undo_history()
        edit.begin_complex_operation()
        edit.insert_text_at_caret("North\n")
        edit.insert_text_at_caret("East")
        edit.end_complex_operation()
    elif i == 21:
        edit.undo()
    elif i == 22:
        edit.redo()
    elif i == 23:
        edit.select(1,3,0,1)
    elif i == 24:
        edit.deselect()
        edit.set_caret_column(2)
        edit.select_word_under_caret()
    elif i == 25:
        edit.text = "aa bb cc dd ee ff gg hh"
        edit.size = Vector2(74,110)
        edit.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
'''
NATIVE="""extends SceneTree
func _initialize():
    run.call_deferred()

func measure(t):
    var m=t.get_minimum_size()
    return [m.x,m.y,t.size.x,t.size.y,t.get_line_height(),t.get_visible_line_count(),t.get_total_visible_line_count(),
        t.get_first_visible_line(),t.get_last_full_visible_line(),t.get_scroll_pos_for_line(0),t.scroll_vertical]

func run():
    var scene=load("res://view.tscn").instantiate()
    root.add_child(scene)
    var t=scene.get_node("Note")
    var read=scene.get_node("Read")
    await process_frame
    await process_frame
    var rows=[scene.created(),[read.text,read.editable,measure(read)],measure(t)]
    var events=[]
    t.lines_edited_from.connect(func(a,b): events.append([a,b]))
    t.text_changed.connect(func(): events.append("change"))
    t.text_set.connect(func(): events.append("set"))
    t.caret_changed.connect(func(): events.append("caret"))
    for i in range(26):
        events.clear()
        scene.action(i)
        var now=events.duplicate()
        events.clear()
        await process_frame
        await process_frame
        var data=[t.text,t.get_caret_line(),t.get_caret_column(),t.get_selection_from_line(),t.get_selection_from_column(),
            t.get_selection_to_line(),t.get_selection_to_column(),t.get_selected_text(),t.has_selection(),t.get_word_under_caret(),
            t.has_undo(),t.has_redo(),t.get_version(),t.get_saved_version(),now,events.duplicate(),measure(t)]
        if i==0:
            data.append([t.get_indent_level(1),t.get_first_non_whitespace_column(1),t.get_line_width(0)])
        if i==25:
            data.append([t.get_line_wrap_count(0),Array(t.get_line_wrapped_text(0))])
        rows.append(data)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const log=console.log
console.log=()=>{}
const game=pkg.createGame(),scene=pkg.entryNode(game.tree.root),[t,read]=scene.get_children()
const step=()=>{game.frame(1/60);game.frame(1/60)}
function measure(t){
  const m=t.get_minimum_size()
  return [m.x,m.y,t.size.x,t.size.y,t.get_line_height(),t.get_visible_line_count(),t.get_total_visible_line_count(),
    t.get_first_visible_line(),t.get_last_full_visible_line(),t.get_scroll_pos_for_line(0),t.scroll_vertical]
}
step()
const rows=[scene.created(),[read.text,read.editable,measure(read)],measure(t)],events=[]
t.lines_edited_from.connect((a,b)=>events.push([a,b]))
t.text_changed.connect(()=>events.push('change'))
t.text_set.connect(()=>events.push('set'))
t.caret_changed.connect(()=>events.push('caret'))
for(let i=0;i<26;i++){
  events.length=0
  scene.action(i)
  const now=events.slice()
  events.length=0
  step()
  const data=[t.text,t.get_caret_line(),t.get_caret_column(),t.get_selection_from_line(),t.get_selection_from_column(),
    t.get_selection_to_line(),t.get_selection_to_column(),t.get_selected_text(),t.has_selection(),t.get_word_under_caret(),
    t.has_undo(),t.has_redo(),t.get_version(),t.get_saved_version(),now,events.slice(),measure(t)]
  if(i===0)data.push([t.get_indent_level(1),t.get_first_non_whitespace_column(1),t.get_line_width(0)])
  if(i===25)data.push([t.get_line_wrap_count(0),t.get_line_wrapped_text(0)])
  rows.push(data)
}
log(JSON.stringify(rows))
"""

def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.gd',SCRIPT),('view.tscn',SCENE)]:
        (project/name).write_text(body,'utf8')


def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert {'ui_text_edit','ui_scroll','gui_focus','fonts'} <= {f['id'] for f in ir['features']}
    compare(replay(module,JS),oracle(project,NATIVE),tolerance=1e-5)
    for prop in (['wrap_mode',2],['caret_type',4],['autowrap_mode',9]):
        bad=deepcopy(raw)
        node=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='Note')
        node['props'].append(prop)
        _,_,issues=link(project,bad,events)
        assert [(x['code'],x['feature']) for x in issues]==[('UI_MODE',prop[0])],issues
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-text-edit-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS native TextEdit editing, scrolling, undo history, wrapping and immediate/deferred signals')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-text-edit-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
