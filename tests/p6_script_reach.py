"""Closed-game liveness with editor-only loads, autoloads and external roots."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,Unsupported,extract
from registry import Registry
from p6_script_profile import profile_program
from dependencies import references

PROJECT=TESTS/'p6_script_reach'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["choose B",n.snapshot(true)],["choose A",n.snapshot(false)]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
if(n.open_reflection||n.unreferenced)throw Error("unexpected public method")
console.log(JSON.stringify([["choose B",n.snapshot(true)],["choose A",n.snapshot(false)]]))
"""

def verify(dest):
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,trusted_plugins=True,script_roots=('snapshot',))
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    report=raw['scriptProfile']
    assert report['release_assertions']==1
    assert not any(e['op']=='write_assert' for r in records for e in r['events'])
    assert report['open_reflection'] is None and set(report['omitted'])=={
        'res://store.gd::unreferenced','res://entry.gd::open_reflection'},report
    assert {(key,use) for _,_,key,use in references(records)}=={('res://store.gd','script_ref')}
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    compare(got,expected)
    assert got==[['choose B',[15,1,31,True,False]],['choose A',[15,1,31,False,False]]]
    save(dest/'official.json',expected);save(dest/'js.json',got)
    rejected={}
    for label,roots in [('live-load',('unreferenced',)),('open-reflection',('open_reflection',))]:
        try:extract(PROJECT,trusted_plugins=True,script_roots=roots)
        except Unsupported as error:
            assert error.issue['code']=='RESOURCE_LITERAL' and error.issue['where'].startswith('res://store.gd:'),error
            rejected[label]=error.issue['code']
        else:raise AssertionError(label)
    damaged=deepcopy(records)
    damaged=[r for r in damaged if r['events'][0]['function_name']!='sink']
    try:profile_program(raw,damaged,Registry())
    except Unsupported as error:
        assert error.issue['code']=='SCRIPT_COVERAGE',error
        rejected['coverage']=error.issue['code']
    else:raise AssertionError('missing callback accepted')
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                 profile=report))
    print('PASS',len(got),'lifecycle and callback slices',len(rejected),'closed-world guards')

if __name__=='__main__':verify(Path(sys.argv[1]).resolve())
