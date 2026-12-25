"""Only live, project-owned resource settings can become runtime load keys."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,Unsupported,extract
from dependencies import references

PROJECT=TESTS/'p6_script_paths'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["cache",n.known,n.cached,n.wrapped,n.absent],["spawn",n.spawned.name,n.spawned.position.x,n.spawned.position.y]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root), spawned=n.spawned
const rows=[["cache",n.known,n.cached,n.wrapped,n.absent],["spawn",spawned.name,spawned.position.x,spawned.position.y]]
for(const invalid of ["res://entry.tscn","res://../level.tscn",null]){
  try{n.configured(invalid);throw Error("unlinked resource loaded")}
  catch(e){if(!(e instanceof TypeError)||!e.message.includes("outside linked settings"))throw e}
}
console.log(JSON.stringify(rows))
"""

def verify(dest):
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT,trusted_plugins=True)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    settings=raw['resourceSettings']
    assert settings=={'scenarios/start':'res://level.tscn'},settings
    edges=[edge for edge in references(records,settings) if edge[-1]=='load']
    assert len(edges)==2 and all(r[-2:]==('res://level.tscn','load') for r in edges),edges
    ir,files,issues=link(PROJECT,raw,records)
    assert not issues,issues
    assert ir['graph']['res://level.tscn']['startup']
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    got=replay(dest/'payload/game.mjs',REPLAY)
    compare(got,expected)
    assert got==[['cache',True,True,True,True],['spawn','Level',7,11]]
    save(dest/'official.json',expected);save(dest/'js.json',got)
    rejected={}
    for label,code in [('key','PROJECT_SETTING'),('argument','RESOURCE_LITERAL'),('escape','RESOURCE_PATH'),
                       ('forged','RESOURCE_LITERAL')]:
        changed=deepcopy(records)
        copy=deepcopy(raw)
        target=next(e for r in changed for e in r['events'] if e.get('resource_settings'))
        if label=='escape':copy['resourceSettings']['scenarios/start']='res://../level.tscn'
        elif label=='key':target['resource_settings']=['scenarios/hidden']
        elif label=='forged':target['arguments'][0]['i']+=100
        else:del target['resource_settings']
        try:issues=link(PROJECT,copy,changed)[2]
        except Unsupported as error:issues=[error.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected,
                                 runtime_type_errors=3))
    print('PASS',len(got),'configured asset slices',len(rejected),'link guards, 3 runtime guards')

if __name__=='__main__':verify(Path(sys.argv[1]).resolve())
