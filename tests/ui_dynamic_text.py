"""Compare case conversion with stock 4.8, then drive the exported UI externally."""
from tempfile import TemporaryDirectory
from p5_shared import HOME, STOCK, Path, build_payload, compare, extract, invoke, link, oracle, replay


SEED = """extends SceneTree
func _initialize():
    var label = Label.new()
    FileAccess.open("res://local.woff2", FileAccess.WRITE).store_buffer(label.get_theme_font("font").data)
    label.free()
    quit()
"""
SCENE = """[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="FontFile" path="res://local.woff2" id="2"]
[node name="Root" type="Control"]
script = ExtResource("1")
[node name="Title" type="Label" parent="."]
text = "Go"
[node name="Action" type="Button" parent="."]
text = "Go"
[node name="Styled" type="Button" parent="."]
theme_override_fonts/font = ExtResource("2")
theme_override_font_sizes/font_size = 24
text = "Start"
"""
SCRIPT = """extends Control
func change():
    var title := $Title as Label
    var action := $Action as Button
    title.text = "Other".to_upper()
    action.text = "Other".to_upper()
    var upper = [title.text, title.get_minimum_size().x, action.text, action.get_minimum_size().x]
    title.text = "Other".to_lower()
    action.text = "Other".to_lower()
    return [upper, [title.text, title.get_minimum_size().x, action.text, action.get_minimum_size().x]]

func copy_button() -> Button:
    return $Styled.duplicate(7) as Button

func new_button() -> Button:
    return Button.new()
"""
DRIVER = """extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(n.change()))
    quit()
"""
REPLAY = r"""
import assert from 'node:assert/strict'
const game=pkg.createGame(),root=pkg.entryNode(game.tree.root)
const rows=root.change(),strict=process.argv[1]==='strict'
const copy=root.copy_button(),fresh=root.new_button()
for(const node of [root.get_node('Title'),root.get_node('Action'),copy,fresh]){
  const set=()=>{node.text='NOW 文';return node.get_minimum_size().x}
  if(strict){
    assert.throws(set,/Unbaked UI text NOW 文 .*gdmini\/ui_text/)
    node.text='Listed'
    assert.ok(node.get_minimum_size().x>0)
  }else assert.ok(set()>0)
}
copy.name='Mounted'
root.add_child(copy)
fresh.name='Fresh'
root.add_child(fresh)
assert.equal(root.get_node('Styled').text,'Start')
const images=game.frame(0).filter(c=>c.kind==='image')
assert.ok(images.some(c=>c.texture.source),'authored text lost its atlas')
const glyphs=images.filter(c=>c.texture.asset.startsWith('\0g:'))
if(strict)assert.equal(glyphs.length,0)
else {
  assert.equal(glyphs.length,16)
  assert.equal(glyphs.filter(c=>c.texture.asset.startsWith('\0g:24:')).length,4)
}
console.log(JSON.stringify(rows))
"""


def verify(work):
    project = work / 'source'
    project.mkdir()
    cfg = project / 'project.godot'
    # Exercise an explicit FontFile without relying on an installed system font.
    cfg.write_text('config_version=5\n', 'utf8')
    (project / 'seed.gd').write_text(SEED, 'utf8')
    invoke(STOCK, project, work / 'profile', ['--script', 'res://seed.gd', '--quit-after', '5'])
    (project / 'seed.gd').unlink()
    cfg.write_text('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n', 'utf8')
    (project / 'main.gd').write_text(SCRIPT, 'utf8')
    (project / 'main.tscn').write_text(SCENE, 'utf8')
    expected = oracle(project, DRIVER)
    assert expected[0] == ['OTHER', 53, 'OTHER', 61], expected
    raw, events, issues = extract(project)
    assert not issues, issues
    for mode in ('dynamic', 'strict'):
        if mode == 'strict':
            (project / 'words.txt').write_text('OTHER\nother\nListed\n', 'utf8')
            with cfg.open('a', encoding='utf8') as file:
                file.write('[gdmini]\nui_text="res://words.txt"\n')
        ir, files, issues = link(project, raw, events)
        assert not issues, issues
        out = work / mode
        out.mkdir()
        build_payload(out, 'module', ir, files)
        compare(replay(out / 'payload/game.mjs', REPLAY, [mode]), expected)
    print('PASS stock text widths', expected, 'dynamic and strict text, Button.new and styled duplicate')


if __name__ == '__main__':
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='ui-text-', dir=HOME / '.work') as folder:
        verify(Path(folder))
