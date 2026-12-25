"""Verify inherited calls across scripts without allowing idle or deferred movement."""
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,save,link,stage,extract
from copy import deepcopy
from domains import verify_phases
from registry import Registry

PROJECT=TESTS/'p6_domains'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var node=load("res://floor.tscn").instantiate()
    root.add_child(node)
    while node.ticks<5:await physics_frame
    var row=[node.ticks,node.position.x,node.position.y]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(row))
    quit()
"""
JS="""
const game=pkg.createGame(),n=pkg.entryNode(game.tree.root)
for(let i=0;i<10;i++)game.frame(1/60)
console.log(JSON.stringify([n.ticks,n.position.x,n.position.y]))
"""

def run(out):
    dest=Path(out).resolve()
    module,ir,raw,events=compile_case(PROJECT,dest)
    official=oracle(PROJECT,DRIVER)
    actual=replay(module,JS)
    save(dest/'official.json',official)
    save(dest/'actual.json',actual)
    compare(actual,official,tolerance=1e-5)
    assert actual==[5,10,-5],actual
    # Compile a real second caller, then exercise graph-only edges independently.
    bad=dest/'invalid'
    stage(PROJECT,bad)
    with (bad/'controller.gd').open('a') as f:
        f.write('\nfunc _process(_delta: float):\n    track.update_route()\n')
    raw_bad,events_bad,issues=extract(bad)
    assert not issues,issues
    issues=link(bad,raw_bad,events_bad)[2]
    assert len(issues)==1 and issues[0]['code']=='PHASE' and '_process' in issues[0]['detail'],issues
    reg=Registry()
    reg.bind_project(raw,events)
    reg.feature('character','phase control')
    for mode in ('signal','deferred','continuation','unknown','unrelated'):
        scenes=deepcopy(ir['templates'] or {'floor':ir['scene']})
        scripts=deepcopy(ir['scripts'])
        control=scripts['res://controller.gd']['functions']
        step=next(f for f in control if f['name']=='_physics_process')
        if mode=='signal':
            scene=next(iter(scenes.values()))
            scene['connections']=[dict(to='./Route',method='update_route')]
        if mode=='deferred':
            step['body'].append(dict(op='do',line=1,expr=dict(kind='call',link='Callable.call_deferred',deferred_target='_physics_process')))
        if mode=='continuation':step['coroutine']=True
        if mode=='unknown':step['name']='unused'
        if mode=='unrelated':control.append(dict(name='update_route',body=[],coroutine=True))
        issues=[]
        verify_phases(scripts,scenes,reg,issues)
        if mode=='unrelated':assert not issues,issues
        else:assert len(issues)==1 and issues[0]['code']=='PHASE',(mode,issues)
    print('physics script phases',actual,'5 rejections + same-name isolation')

if __name__=='__main__':run(sys.argv[1])
