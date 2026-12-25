"""Test Godot's compile-time values and run-time constructors against the stock editor."""
from copy import deepcopy
from p5_shared import TESTS, HOME, Path, sys, compile_case, oracle, replay, compare, save, link
from source import PIN

PROJECT = TESTS / 'fixtures/values'
DRIVER = """
extends SceneTree
func _initialize():
    call_deferred("run")
func state(n):
    return [n.coords.x, n.coords.y, n.bounds.end.x, n.bounds.end.y,
        n.visible_rect.end.x, n.visible_rect.end.y, n.shade.r, n.shade.g, n.shade.b,
        n.shade.a, n.position.x, n.position.y, n.exact]
func run():
    var n=load("res://grid.tscn").instantiate()
    root.add_child(n)
    var results = [state(n)]
    for args in [[-5,0.0625],[29,0.9],[9,-3.5]]:
        n.update_values(args[0],args[1])
        results.append(state(n))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(results,"",true,true))
    quit()
"""
REPLAY = """
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const state=()=>[n.coords.x,n.coords.y,n.bounds.end.x,n.bounds.end.y,
 n.visible_rect.end.x,n.visible_rect.end.y,n.shade.r,n.shade.g,n.shade.b,
 n.shade.a,n.position.x,n.position.y,n.exact]
const states=[state()]
for(const args of [[-5,0.0625],[29,0.9],[9,-3.5]]){
 n.update_values(...args);states.push(state())
}
console.log(JSON.stringify(states))
"""


def run(dest):
    module, ir, raw, events = compile_case(PROJECT,dest)
    got, expected = replay(module,REPLAY),oracle(PROJECT,DRIVER)
    save(dest/'js.json',got)
    save(dest/'official.json',expected)
    compare(got,expected,tolerance=1e-7)
    assert got[0][-1] and got[0][:4]==[1,3,5,11]
    negatives=[]
    for ty, sample in [('Color',[1]),('Vector2i',[1,0.5]),('Rect2i',[0,0,2**32,1]),('Rect2',[1,2,3])]:
        copy=deepcopy(events)
        event=next(e for row in copy for e in row['events'] if e.get('constant',{}).get('t')==ty)
        event['constant']['v']=sample
        issues=link(PROJECT,raw,copy)[2]
        assert any(s['code']=='LITERAL' for s in issues),(ty,issues)
        negatives.append(ty)
    save(dest/'summary.json',dict(status='pass',protocol=PIN['protocol'],states=len(got),rejected=negatives))
    print('PASS compiler values',len(got),'states',len(negatives),'mutations')


if __name__=='__main__':run(Path(sys.argv[1]).resolve())
