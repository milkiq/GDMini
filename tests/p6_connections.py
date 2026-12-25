"""Persisted 4.8 signal connections may outlive their GDScript method."""
from p5_shared import TESTS,Path,sys,save,read,link,build_payload,replay,extract,invoke,stage,STOCK
from copy import deepcopy

PROJECT=TESTS/'p6_connections'
DRIVER="""extends SceneTree
func _initialize():
    go.call_deferred()
func go():
    var n=load("res://test.tscn").instantiate()
    root.add_child(n)
    var rows=[n.ring(),n.ring()]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
JS="""
const issues=[]
const view={width:320,height:180,onScriptError:e=>issues.push(e)}
const node=pkg.entryNode(pkg.createGame(undefined,undefined,view).tree.root)
if(issues.length)throw Error('emitted too soon')
const rows=[node.ring(),node.ring()]
if(issues.length)throw Error(JSON.stringify(issues))
console.log(JSON.stringify(rows))
"""

def run(out):
    out=Path(out).resolve()
    out.mkdir(parents=True)
    raw,events,problems=extract(PROJECT,True,('ring',))
    assert not problems,problems
    ir,files,problems=link(PROJECT,raw,events)
    assert not problems,problems
    assert len(ir['warnings'])==1 and ir['warnings'][0]['code']=='STALE_CONNECTION'
    save(out/'warnings.json',ir['warnings'])
    build_payload(out,'module',ir,files)
    fixture=out/'fixture'
    stage(PROJECT,fixture)
    invoke(STOCK,fixture,out/'editor',['--editor','--import'])
    (fixture/'__watch.gd').write_text(DRIVER,'utf8')
    invoke(STOCK,fixture,out/'reference',['--script','res://__watch.gd','--quit-after','600'])
    stock=read(fixture/'.godot/probe.json')
    js=replay(out/'payload/game.mjs',JS)
    assert stock==js==[11,22],(stock,js)
    for name in ('strict','wrong-arity','native'):
        copy=deepcopy(raw)
        connection=copy['scenes']['res://test.tscn']['connections'][0]
        if name=='strict':copy.pop('scriptProfile')
        elif name=='wrong-arity':copy['scripts']['res://subject.gd']['signal_arity']['pulse']=1
        else:connection['method']='queue_free'
        problems=link(PROJECT,copy,events)[2]
        assert any(p['code']=='CONNECTION_METHOD' for p in problems),(name,problems)
    print('connections',stock,'one build warning, three strict controls')

if __name__=='__main__':run(sys.argv[1])
