"""Stock scene arrays, scripted .tres factories, identity and instance overrides."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link
from source import Unsupported
from packages import plan_packages

PROJECT=TESTS/'p6_catalog'
OFFICIAL="""extends SceneTree
func _initialize():call_deferred("sample")
func sample():
    var handle=load("res://root.tscn")
    var n=handle.instantiate()
    root.add_child(n)
    var second=handle.instantiate()
    root.add_child(second)
    var row=n.selected.routes["east"]
    var samples=[
        ["ready",n.amount,n.spawned.name,n.spawned.get_node("Flag").process_priority],
        ["inherited",n.get_node("GateInstance/Flag").process_priority],
        ["identity",n.cards[0]==n.selected,n.cards[1]==n.spare,n.spare!=n.selected,
         n.selected==second.selected,n.spare==second.spare,n.spawned!=second.spawned],
        ["nested",n.stages[0]==n.selected.next,row[0]==n.stages[1],row[1],row[2].x,row[2].y],
        ["paths",n.selected.resource_path,n.spare.resource_path,n.stages[0].resource_path]]
    n.cards[0].amount+=4
    samples.append(["shared",second.selected.amount,second.spare.amount])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(samples))
    quit()
"""
REPLAY="""
const game=pkg.createGame(),t=game.tree,n=t.current_scene
const second=t.resources.scene('res://root.tscn').instantiate()
second.name='Another'
t.root.add_child(second)
const row=n.selected.routes.get("east")
const samples=[
 ['ready',n.amount,n.spawned.name,n.spawned.get_node('Flag').process_priority],
 ['inherited',n.get_node('GateInstance/Flag').process_priority],
 ['identity',n.cards[0]===n.selected,n.cards[1]===n.spare,n.spare!==n.selected,
    n.selected===second.selected,n.spare===second.spare,n.spawned!==second.spawned],
 ['nested',n.stages[0]===n.selected.next,row[0]===n.stages[1],row[1],row[2].x,row[2].y],
 ['paths',n.selected.resource_path,n.spare.resource_path,n.stages[0].resource_path]]
n.cards[0].amount+=4
samples.push(['shared',second.selected.amount,second.spare.amount])
console.log(JSON.stringify(samples))
"""

def check(out):
    module,ir,raw,events=compile_case(PROJECT,out)
    stock=oracle(PROJECT,OFFICIAL)
    js=replay(module,REPLAY)
    save(out/'official.json',stock)
    save(out/'js.json',js)
    compare(js,stock)
    assert ir['graph']['res://gate.tscn']['startup']
    assert 'res://gate.tscn' in ir['graph']['res://card.tres']['dependencies']
    try:
        plan_packages(ir,{},dict(version=1,packages=[dict(name='late',roots=['res://gate.tscn'])]),'douyin')
    except Unsupported as error:
        assert error.issue['code']=='PACKAGE_CONFLICT',error.issue
    else:raise AssertionError('a serialized reference was made lazy')
    for field in ['__proto__','constructor','unknown']:
        broken=deepcopy(raw)
        broken['catalog']['res://card.tres']['props'].append([field,9])
        try:link(PROJECT,broken,events)
        except Unsupported as error:assert error.issue['code'] in ['RESOURCE_FIELD','SYMBOL']
        else:raise AssertionError('script storage validation is missing')
    print('scripted resources',len(js),'events, 4 rejection checks')


if __name__=='__main__':check(Path(sys.argv[1]).resolve())
