"""Script static state is shared only among instances in the same game."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,compile_case
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_static'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://root.tscn").instantiate()
    root.add_child(n)
    var rows=[["first",n.probe(2)],["again",n.probe(-3)]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const n=pkg.entryNode(pkg.createGame().tree.root), rows=[["first",n.probe(2)]]
const m=pkg.entryNode(pkg.createGame().tree.root)
if(JSON.stringify(m.probe(2))!==JSON.stringify(rows[0][1]))throw Error("shared across games")
rows.push(["again",n.probe(-3)])
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected);save(dest/'js.json',got)
    compare(got,expected)
    assert got==[['first',[3,True,4,6,6]],['again',[3,False,7,4,4]]]
    rejected={}
    for label,code in [('slot','STATIC_SLOT'),('flags','STATIC_METHOD'),('instance','STATIC_METHOD')]:
        changed=deepcopy(records)
        row=next(r for r in changed if r['events'][0]['function_name']=='amount')
        if label=='slot':next(e for e in row['events'] if e['op']=='write_get_static_variable')['index']=41
        elif label=='flags':row['events'][0]['static']=False
        else:next(e for e in row['events'] if e['op']=='write_return')['return_value']['m']='self'
        try:issues=link(PROJECT,raw,changed)[2]
        except Unsupported as error:issues=[error.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                 isolated_games=2))
    print('PASS',len(got),'static slices',len(rejected),'guards and isolated games')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
