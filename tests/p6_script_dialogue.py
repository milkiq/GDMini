"""Local optional comparison against an unchanged dialogue plugin data class."""
import argparse
from p5_shared import Path,TESTS,oracle,replay,compare,save,link,build_payload
from source import extract,sha,PIN

FILES={
    'addons/dialogue_manager/dialogue_response.gd':'2c6a1ea5c8fa8bc3df09c9ff7222de0e51461bef02af83b47e0e0f6fac869cea',
    'addons/dialogue_manager/constants.gd':'bdefd83e81ba2a225cbadb730023a62016ef6fc3739e3c3f600e2bc69d60ca97',
}
ENTRY="""extends Node
var empty: DialogueResponse
var reply: DialogueResponse
func _ready():
    var replacements: Array[Dictionary] = [{"label": "原文"}]
    var tags: PackedStringArray = ["other=unused", "hint=  示例 ", "target=level_2"]
    var data := {
        "id":"r1","type":"response","next_id":"n3","is_allowed":false,"character":"Guide",
        "character_replacements":replacements,"text":"Hello $&","text_replacements":replacements,
        "tags":tags,"translation_key":"key","condition_as_text":"locked"
    }
    empty = DialogueResponse.new()
    reply = DialogueResponse.new(data)
"""
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://root.tscn").instantiate()
    root.add_child(n)
    var rows=[]
    for d in [n.empty,n.reply]:
        rows.append(["fields",d.id,d.type,d.next_id,d.is_allowed,d.character,d.text,d.translation_key,d.condition_as_text])
        rows.append(["tags",d.get_tag_value("hint"),d.get_tag_value("target"),d.get_tag_value("absent")])
        rows.append(["string",d._to_string()])
        rows.append(["replace",d.character_replacements.size(),d.text_replacements.size()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), rows=[]
for(const d of [n.empty,n.reply]){
  rows.push(["fields",d.id,d.type,d.next_id,d.is_allowed,d.character,d.text,d.translation_key,d.condition_as_text])
  rows.push(["tags",d.get_tag_value("hint"),d.get_tag_value("target"),d.get_tag_value("absent")])
  rows.push(["string",d._to_string()])
  rows.push(["replace",d.character_replacements.length,d.text_replacements.length])
}
console.log(JSON.stringify(rows))
"""

def prepare(project,dest):
    if dest.is_relative_to(project):raise ValueError('Output must be outside the source project')
    dest.mkdir(parents=True,exist_ok=False)
    src=dest/'fixture'
    for key,digest in FILES.items():
        data=(project/key).read_bytes()
        if sha(data)!=digest:raise ValueError('Unreviewed runtime source '+key)
        path=src/key
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    for key in ('root.tscn','project.godot'):
        (src/key).write_bytes((TESTS/'p6_script_resources'/key).read_bytes())
    (src/'root.gd').write_text(ENTRY,encoding='utf8')
    return src

def verify(module,ir,raw,records,dest,src):
    expected=oracle(src,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[5]==['tags','示例','level_2',''] and got[-1]==['replace',1,1]
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),
        source_hashes=FILES,scripts=sorted(ir['scripts']),
        scope='Original DialogueResponse data class. No editor plugin, compiler or dialogue playback.'))
    print('PASS',len(got),'dialogue response slices')

def run(project,dest):
    src=prepare(project,dest)
    raw,records,issues=extract(src)
    save(dest/'trace.json',[raw,records])
    assert not issues,issues
    ir,files,issues=link(src,raw,records)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    verify(dest/'payload/game.mjs',ir,raw,records,dest,src)

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('project',type=Path)
    args.add_argument('dest',type=Path)
    cfg=args.parse_args()
    run(cfg.project.resolve(),cfg.dest.resolve())
