"""Compare styled paragraphs, authored and programmatic, with stock RichTextLabel."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import subprocess
from p5_shared import HOME, TESTS, build_payload, compare, compile_case, link, oracle, replay
from source import Unsupported

PROJECT="""config_version=5
[application]
run/main_scene="res://view.tscn"
[display]
window/size/viewport_width=320
window/size/viewport_height=230
[rendering]
environment/defaults/default_clear_color=Color(0,0,0,1)
"""
SCENE=r"""[gd_scene format=3]
[ext_resource type="Script" path="res://view.gd" id="1"]
[node name="Root" type="Control"]
offset_right = 320.0
offset_bottom = 230.0
script = ExtResource("1")
[node name="Words" type="RichTextLabel" parent="."]
offset_left = 10.0
offset_top = 10.0
offset_right = 310.0
offset_bottom = 220.0
bbcode_enabled = true
scroll_active = false
autowrap_mode = 0
text = "[center][b][color=red]Hello[/color][/b][/center]\n[right][font_size=30][i][color=#0f0]World[/color][/i][/font_size][/right]\n[left][u color=blue][color=#00f]Line[/color][/u][/left]\n[p align=center][s color=yellow][color=#ff0]Done[/color][/s][/p]"
[node name="Spacing" type="RichTextLabel" parent="."]
offset_left = 330.0
offset_right = 630.0
offset_bottom = 210.0
bbcode_enabled = true
theme_override_constants/line_separation = 3
theme_override_constants/paragraph_separation = 5
theme_override_font_sizes/bold_font_size = 24
text = "A\nB\n[b]Hello[/b]"
"""
SCRIPT=r"""extends Control

func change(i: int):
    var r: RichTextLabel = $Words
    if i == 1:
        r.text = "[b]Hello[/b] [i]Hello[/i] [code]Hello[/code]\n[b][i]Hello[/i][/b] [font size=24]Hello[/font]"
    elif i == 2:
        r.text = "One[br]Two[br]Three\nFour"
    elif i == 3:
        r.text = "[p align=right]A[/p][p align=left]BB[/p][center]CCC[/center]"
    elif i == 4:
        r.text = "[font_size=10]Hello[/font_size]\n[font_size=32]A[/font_size]\nZ"
    elif i == 5:
        r.text = "Base"
        r.append_text("[b]X[/b]")
    elif i == 6:
        r.push_context()
        r.push_color(Color(1,0,1))
        r.push_bold()
        r.push_underline()
        r.add_text("![b]")
        r.pop_context()
        r.newline()
        r.push_paragraph(HORIZONTAL_ALIGNMENT_CENTER)
        r.push_italics()
        r.add_text("middle")
        r.pop_all()
    elif i == 7:
        r.clear()
    elif i == 8:
        r.parse_bbcode("[font_size=20]Hi[/font_size] [lb]ok[rb]")
        r.newline()
        r.push_bgcolor(Color(0,0,1))
        r.push_strikethrough(Color(1,1,0))
        r.push_font_size(28)
        r.add_text("Large")
        r.pop()
        r.pop_all()
    elif i == 9:
        r.text = "Zero\n\nLast\n"
    elif i == 10:
        r.text = ""
        r.bbcode_enabled = false
        r.append_text("[b]Hello[/b]")
    elif i == 11:
        r.bbcode_enabled = true
        r.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
        r.size = Vector2(60,200)
        r.text = "[b]Hello[/b] [i]world[/i] new line"
    elif i == 12:
        r.clear()
        r.push_bold_italics()
        r.add_text("Hello")
        r.pop()
        r.newline()
        r.push_mono()
        r.add_text("Code")
        r.pop()
        r.push_normal()
        r.add_text("!")
        r.pop()

func make():
    var r := RichTextLabel.new()
    r.push_bold()
    r.add_text("Hello")
    r.pop()
    return r

func state():
    var r: RichTextLabel = $Words
    return [r.get_text(),r.get_parsed_text(),r.get_total_character_count(),r.get_line_count(),
        r.get_paragraph_count(),r.get_content_width(),r.get_content_height(),r.get_visible_line_count(),
        r.get_visible_paragraph_count()]

func spacing():
    var r: RichTextLabel = $Spacing
    return [r.get_line_offset(1),r.get_line_height(2),r.get_line_width(2),r.get_paragraph_offset(2),
        r.get_character_line(4),r.get_character_paragraph(4),r.get_content_width(),r.get_content_height()]
"""
NATIVE="""extends SceneTree

func _initialize():
    go.call_deferred()

func go():
    var root_node=load("res://view.tscn").instantiate()
    root.add_child(root_node)
    var r=root_node.get_node("Words")
    var rows=[]
    for i in 13:
        root_node.change(i)
        await process_frame
        await process_frame
        var lines=[]
        var paragraphs=[]
        var chars=[]
        for j in r.get_line_count():
            lines.append([r.get_line_offset(j),r.get_line_height(j),r.get_line_width(j)])
        for j in r.get_paragraph_count():
            paragraphs.append(r.get_paragraph_offset(j))
        for j in r.get_total_character_count():
            chars.append([r.get_character_line(j),r.get_character_paragraph(j)])
        rows.append([root_node.state(),lines,paragraphs,chars])
    var created=root_node.make()
    created.size=Vector2(100,40)
    root.add_child(created)
    await process_frame
    rows.append([created.get_parsed_text(),created.get_content_width(),created.get_content_height()])
    rows.append(root_node.spacing())
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows,"",true,true))
    quit()
"""
JS="""
const game=pkg.createGame(),page=pkg.entryNode(game.tree.root)
const r=page.get_node('Words'),rows=[]
for(let i=0;i<13;i++){
  page.change(i)
  game.frame(1/60)
  const lines=[],paragraphs=[],chars=[]
  for(let j=0;j<r.get_line_count();j++)lines.push([r.get_line_offset(j),r.get_line_height(j),r.get_line_width(j)])
  for(let j=0;j<r.get_paragraph_count();j++)paragraphs.push(r.get_paragraph_offset(j))
  for(let j=0;j<r.get_total_character_count();j++)chars.push([r.get_character_line(j),r.get_character_paragraph(j)])
  rows.push([page.state(),lines,paragraphs,chars])
}
const created=page.make()
rows.push([created.get_parsed_text(),created.get_content_width(),created.get_content_height()])
rows.push(page.spacing())
console.log(JSON.stringify(rows))
"""


def write(project):
    project.mkdir(exist_ok=True)
    for name,body in [('project.godot',PROJECT),('view.tscn',SCENE),('view.gd',SCRIPT)]:
        (project/name).write_text(body,'utf8')

def run(work,chrome):
    project=work/'project'
    write(project)
    module,ir,raw,events=compile_case(project,work/'out')
    assert 'ui_rich_text' in {f['id'] for f in ir['features']}
    fonts=ir['ui']['fonts']
    assert {'bold','italics','bold_italics'}<={f.get('richRole') for f in fonts}
    assert any(f.get('richRole')=='italics' and f['size']==30 and f['pages'] for f in fonts)
    compare(replay(module,JS),oracle(project,NATIVE),tolerance=1e-6)
    for invalid,code in [('[font_size=256]X[/font_size]','FONT_SIZE'),
                         ('[table=2]X[/table]','UI_BBCODE'),
                         ('[p direction=rtl]X[/p]','UI_BBCODE')]:
        bad=deepcopy(raw)
        words=next(n for n in bad['scenes']['res://view.tscn']['nodes'] if n['name']=='Words')
        words['props'].append(['text',invalid])
        try:
            issues=link(project,bad,events)[2]
        except Unsupported as error:
            issues=[error.issue]
        assert any(issue['code']==code for issue in issues),(invalid,issues)
    if chrome:
        ir,files,issues=link(project,deepcopy(raw),events)
        assert not issues,issues
        for renderer in ('canvas2d','webgl2'):
            dest=work/renderer
            dest.mkdir()
            build_payload(dest,'browser',ir,files,renderer)
        subprocess.run(['node',TESTS/'web-rich-text-browser.cjs',work],cwd=HOME,check=True,timeout=90)
    print('PASS 13 native RichTextLabel edits, constructor, role sizes, paragraph spacing and 3 invalid styles')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chrome',action='store_true')
    base=HOME/'.work'
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='web-rich-',dir=base) as tmp:
        run(Path(tmp),parser.parse_args().chrome)
