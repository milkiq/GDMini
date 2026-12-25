"""Compare shared scripts with and without an authored child, including errors."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,save,read,link,build_payload,replay,extract,invoke,stage,STOCK
from source import Unsupported

PROJECT=TESTS/'p6_paths'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var rack=load("res://rack.tscn").instantiate()
    root.add_child(rack)
    var result=[]
    for lamp in rack.get_children():
        lamp.light()
        result.append([lamp.ran,lamp.starts,lamp.ends,lamp.bulb.position.x if lamp.bulb else null,
            lamp.present("Beacon"),lamp.present("../Left"),lamp.present("Missing")])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(result))
    quit()
"""
JS="""
const issues=[]
const display={width:320,height:180,onScriptError:issue=>issues.push(issue)}
const rack=pkg.entryNode(pkg.createGame(undefined,undefined,display).tree.root)
const rows=rack.get_children().map(lamp=>{
  lamp.light()
  for(const bad of ['/root/Private','Beacon:visible','%']){
    let rejected=false
    try{lamp.present(bad)}catch(e){rejected=/relative node path/.test(e.message)}
    if(!rejected)throw Error('unexpected lookup '+bad)
  }
  return [lamp.ran,lamp.starts,lamp.ends,lamp.bulb?.position.x??null,
          lamp.present('Beacon'),lamp.present('../Left'),lamp.present('Missing')]
})
console.log(JSON.stringify({rows,issues}))
"""

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    raw,events,problems=extract(PROJECT,True,('light','present'))
    assert not problems,problems
    ir,files,problems=link(PROJECT,raw,events)
    assert not problems,problems
    assert len(ir['warnings'])==2 and all(w['code']=='PARTIAL_NODE_PATH' for w in ir['warnings'])
    build_payload(dest,'module',ir,files)
    fixture=dest/'fixture'
    stage(PROJECT,fixture)
    invoke(STOCK,fixture,dest/'editor',['--editor','--import'])
    (fixture/'__watch.gd').write_text(DRIVER,'utf8')
    try:invoke(STOCK,fixture,dest/'native',['--script','res://__watch.gd','--quit-after','600'])
    except Unsupported as error:
        assert error.issue['code']=='FRONTEND',error.issue
        detail=error.issue['detail']
        save(dest/'diagnostics.json',detail)
        assert detail.count('Node not found: "Beacon"')==2 and detail.count('SCRIPT ERROR:')==1,detail
        assert 'position' in detail and 'null instance' in detail,detail
    else:raise AssertionError('expected stock engine errors')
    expected=read(fixture/'.godot/probe.json')
    actual=replay(dest/'payload/game.mjs',JS)
    save(dest/'actual.json',actual)
    assert actual['rows']==expected==[[True,1,1,9,True,True,False],[True,1,0,None,False,True,False]],(expected,actual)
    assert [e['code'] for e in actual['issues']]==['NODE_NOT_FOUND','NODE_NOT_FOUND','NULL_RECEIVER'],actual
    for mode in ('strict','no-target'):
        source=deepcopy(raw)
        if mode=='strict':source.pop('scriptProfile')
        else:
            scene=source['scenes']['res://rack.tscn']
            scene['nodes']=[n for n in scene['nodes'] if n['name']!='Beacon']
        problems=link(PROJECT,source,events)[2]
        assert any(e['code']=='UNRESOLVED_PATH' for e in problems),(mode,problems)
    print('paths',expected,'3 matching diagnostics and 2 strict controls')

if __name__=='__main__':run(sys.argv[1])
