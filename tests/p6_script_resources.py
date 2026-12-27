"""External class references, RefCounted, scripted Resource and object metadata."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,compare,read,save,link
from source import PIN,Unsupported

PROJECT=TESTS/'p6_script_resources'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://root.tscn").instantiate()
    root.add_child(n)
    var rows=[
        ["ready",n.result,n.label.score,n.rule.amount,n.other.amount,n.rule.runs,n.other.runs],
        ["identity",n.rule!=n.other,n.rule.get_script()==n.other.get_script(),n.same_script(),n.rule.resource_path,n.other.resource_path],
        ["names",n.script_name,n.name_of_rule(),n.get_script().get_global_name()],
        ["metadata",n.found,n.get_rule()==n.rule,n.get_meta_list()]]
    n.detach()
    rows.append(["removed",n.found,n.get_meta_list(),n.get_meta(&"current",35)])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const game=pkg.createGame(), n=pkg.entryNode(game.tree.root)
const rows=[
  ["ready",n.result,n.label.score,n.rule.amount,n.other.amount,n.rule.runs,n.other.runs],
  ["identity",n.rule!==n.other,n.rule.get_script()===n.other.get_script(),n.same_script(),n.rule.resource_path,n.other.resource_path],
  ["names",n.script_name,n.name_of_rule(),n.get_script().get_global_name()],
  ["metadata",n.found,n.get_rule()===n.rule,n.get_meta_list()]]
n.detach()
rows.push(["removed",n.found,n.get_meta_list(),n.get_meta("current",35)])
const next=pkg.entryNode(pkg.createGame().tree.root)
if(next.rule.get_script()===n.rule.get_script())throw Error('Leaked descriptor across games')
console.log(JSON.stringify(rows))
"""

def negative(raw,records):
    rejected={}
    def attempt(label,code,mutate=None,disabled=()):
        changes=deepcopy(records)
        if mutate:mutate([e for r in changes for e in r['events']])
        try:issues=link(PROJECT,raw,changes,disabled)[2]
        except Unsupported as ex:issues=[ex.issue]
        assert any(i['code']==code for i in issues),(label,issues)
        rejected[label]=code
    attempt('scripts-disabled','MODULE_DISABLED',disabled=('scripts',))
    attempt('unreachable-script','MISSING_SCRIPT',lambda es:next(e['constant'] for e in es
            if e.get('constant',{}).get('script')) .update(script='res://other.gd'))
    attempt('wrong-name','SCRIPT_REFERENCE',lambda es:next(e['constant'] for e in es
            if e.get('constant',{}).get('script')).update(qualified='Unrelated'))
    attempt('constructor-arguments','SCRIPT_CONSTRUCTOR',lambda es:next(e for e in es
            if e.get('method',{}).get('name')=='new')['arguments'].append(dict(m='self',t='Variant',i=0)))
    def deep_copy(events):
        next(e['constant'] for e in events if e.get('constant',{}).get('t')=='bool'
             and e['constant']['v'] is False and e['out']==0).update(v=True)
    deep = deepcopy(records)
    deep_copy([e for r in deep for e in r['events']])
    deep_ir, _, issues = link(PROJECT,raw,deep,())
    assert not issues and any(f['id']=='deep_copy' for f in deep_ir['features']),issues
    attempt('deep-copy-disabled','MODULE_DISABLED',deep_copy,('deep_copy',))
    return rejected

def run(dest):
    module,ir,raw,records=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    got=replay(module,REPLAY)
    save(dest/'official.json',expected)
    save(dest/'js.json',got)
    compare(got,expected)
    assert got[0]==['ready',27,22,9,11,1,1]
    assert got[2]==['names','ScoreLabel','ScoreRule','']
    assert got[4]==['removed',False,[],35]
    assert set(ir['graph']['res://root.gd']['dependencies'])=={'res://rule.gd','res://label.gd'}
    assert not link(PROJECT,raw,records,('packages',))[2]
    modules=read(dest/'report/modules.json')
    assert 'dist/script.js' in modules and not {'dist/async.js','dist/packages.js','dist/scene-timers.js'}&set(modules)
    rejected=negative(raw,records)
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),rejected=rejected))
    print('PASS',len(got),'script object slices',len(rejected),'guards')

if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
