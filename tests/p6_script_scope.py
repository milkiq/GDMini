"""Explicit data-resource scopes for loads not reducible to project settings."""
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,read,link,build_payload
from source import PIN,Unsupported,extract
from p6_script_resources import resource_scope
from dependencies import references

PROJECT=TESTS/'p6_script_scope'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["scope",n.snapshot("res://leaf.tscn")],["linked",n.snapshot("res://entry.tscn")]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const n=pkg.entryNode(pkg.createGame().tree.root)
const linked=pkg.config.resource_scope.includeLinked
const rows=[["scope",n.snapshot("res://leaf.tscn")]]
if(linked)rows.push(["linked",n.snapshot("res://entry.tscn")])
const invalid=["res://entry.gd","res://missing.tscn","res://leaf.tscn::inner","res://../leaf.tscn","https://example.invalid"]
if(!linked)invalid.push("res://entry.tscn")
for(const key of invalid){
  if(key!=="res://entry.tscn"&&n.linked(key))throw Error("unlinked file in loader")
  try{n.snapshot(key);throw Error("unlinked resource resolved")}
  catch(error){if(!(error instanceof TypeError)||!error.message.includes("outside declared scope"))throw error}
}
console.log(JSON.stringify(rows))
"""

def verify(dest):
    dest.mkdir(parents=True,exist_ok=False)
    scope=read(PROJECT/'gdmini.resources.json')
    raw,records,issues=extract(PROJECT,resource_scope=scope)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    assert raw['resourceScope']==dict(scope,includeLinked=False)
    edges=list(references(records,resource_scope=raw['resourceScope']))
    assert len(edges)==2 and all(r[-2:]==('res://leaf.tscn','scoped_load') for r in edges),edges
    rejected={}
    for label,test,code in [
        ('empty',dict(scope,resources=[]),'RESOURCE_SCOPE'),
        ('version',dict(scope,version=True),'RESOURCE_SCOPE'),
        ('glob',dict(scope,resources=['res://*.tscn']),'RESOURCE_SCOPE'),
        ('empty-path',dict(scope,resources=['res://']),'RESOURCE_PATH'),
        ('script',dict(scope,resources=['res://entry.gd']),'RESOURCE_SCOPE'),
        ('external',dict(scope,resources=['http://host/entry.tscn']),'RESOURCE_PATH'),
        ('parent',dict(scope,resources=['res://../other.tscn']),'RESOURCE_PATH'),
        ('mode',dict(scope,includeLinked=1),'RESOURCE_SCOPE'),
        ('unexpected',dict(scope,scripts=True),'RESOURCE_SCOPE')]:
        try:resource_scope(test)
        except Unsupported as error:
            assert error.issue['code']==code,(label,error)
            rejected[label]=code
        else:raise AssertionError(label)
    undeclared=dict(raw);del undeclared['resourceScope']
    try:link(PROJECT,undeclared,records)
    except Unsupported as error:
        assert error.issue['code']=='RESOURCE_LITERAL',error
        rejected['no-declaration']='RESOURCE_LITERAL'
    else:raise AssertionError('dynamic path without a declaration')
    expected=oracle(PROJECT,DRIVER)
    save(dest/'official.json',expected)
    for extended in (False,True):
        target=dest/('linked' if extended else 'strict')
        target.mkdir()
        scene=dict(raw,resourceScope=dict(scope,includeLinked=extended))
        ir,files,issues=link(PROJECT,scene,records)
        assert not issues,issues
        assert ir['graph']['res://leaf.tscn']['startup']
        scoped = ir['graph']['res://entry.gd']['dynamic']
        assert len(scoped)==2 and all(site['resolution']=='scope' and site['candidates']==1 for site in scoped),scoped
        build_payload(target,'module',ir,files)
        got=replay(target/'payload/game.mjs',REPLAY)
        save(target/'js.json',got)
        compare(got,expected if extended else expected[:1])
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(expected),rejected=rejected,
                                 runtime_type_errors=11))
    print('PASS',len(expected),'scoped resource slices',len(rejected),'guards, 11 runtime guards')

if __name__=='__main__':verify(Path(sys.argv[1]).resolve())
