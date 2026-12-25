"""Control-flow conformance from genuine compiler events, including register re-use."""
from copy import deepcopy
from p5_shared import TESTS, Path, sys, compile_case, oracle, replay, compare, save, link

PROJECT = TESTS/'fixtures/loops'
DRIVER = """
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://grid.tscn").instantiate()
    root.add_child(n)
    var results = []
    for i in range(7):
        results.append([n.scan(i),n.count(i),n.integer_sequence(i),n.observed_test(i),n.rebound(i)])
    for args in [[9,-6,-2],[-7,5,3],[3,2,1],[4,4,-1],[0,8,0]]:
        results.append([n.series(args[0],args[1],args[2]),n.calls])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(results))
    quit()
"""
REPLAY = """
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), results=[]
for(let i=0;i<7;i++)results.push([n.scan(i),n.count(i),n.integer_sequence(i),n.observed_test(i),n.rebound(i)])
for(const args of [[9,-6,-2],[-7,5,3],[3,2,1],[4,4,-1],[0,8,0]])
 results.push([n.series(...args),n.calls])
console.log(JSON.stringify(results))
"""


def run(dest):
    module,_,raw,events=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[6]==[8,13,15,7,42] and all(v[1]==3 for v in got[7:])
    negatives=[]
    def invalid(name,fn,operation,mutation,code='CONTROL'):
        changes=deepcopy(events)
        row=next(x['events'] for x in changes if x['events'][0]['function_name']==fn)
        mutation(next(e for e in row if e['op']==operation))
        issues=link(PROJECT,deepcopy(raw),changes)[2]
        assert any(i['code']==code and 'grid.gd:' in i['where'] for i in issues),(name,issues)
        negatives.append(name)
    invalid('type','scan','start_for',lambda e:e.update(list_type='Array'),'FOR_TYPE')
    invalid('convert','scan','write_for',lambda e:e.update(use_conversion=True),'FOR_TYPE')
    invalid('misnested','scan','write_endfor',lambda e:e.update(op='write_endwhile'))
    invalid('unknown_target','scan','write_for',lambda e:e['variable'].update(m='arg'),'FOR_TYPE')
    invalid('range_source','series','write_for_range_assignment',lambda e:e.update(op='write_for_list_assignment'))
    invalid('range_end','series','write_endfor',lambda e:e.update(is_range=False))
    invalid('unmatched_while','count','start_while_condition',lambda e:e.update(op='write_while'))
    invalid('continue_without_loop','bound','write_return',lambda e:e.update(op='write_continue'))
    invalid('break_without_loop','bound','write_return',lambda e:e.update(op='write_break'))
    invalid('partial_loop','scan','write_endfor',lambda e:e.update(op='end_block'))
    save(dest/'summary.json',dict(status='pass',cases=len(got),checks=sum(map(len,got)),rejected=negatives))
    print('PASS',len(got),'sequences',sum(map(len,got)),'results',len(negatives),'guards')


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
