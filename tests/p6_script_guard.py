"""Prove dead dynamic paths only within an explicit, checked calling contract."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,oracle,replay,compare,save,link,build_payload
from source import PIN,Unsupported,extract
from registry import Registry
from p6_script_profile import profile_program,_empty_scope
from p6_scene_contracts import verify_capture,contract_digest

PROJECT=TESTS/'p6_script_guard'
SCOPE={'version':1,'resources':['res://entry.tscn'],'dynamicMethods':[]}
ROOTS=('guarded','guarded_format','membership')
DRIVER="""
extends SceneTree
func _initialize():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["early",n.guarded(n,"linked",true)],["format",n.guarded_format(n)],["member",n.membership(n)]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const n=pkg.entryNode(pkg.createGame().tree.root)
const rows=[["early",n.guarded(n,"linked",true)],["format",n.guarded_format(n)],["member",n.membership(n)]]
for(const [target,name] of [[n,"linked"],[n,"never_linked"],[new Map(),"size"],[{},"toString"]]){
    let denied=false
    try{n.guarded(target,name,false)}
    catch(error){if(error instanceof TypeError&&error.message.includes('outside declared scope'))denied=true;else throw error}
    if(!denied)throw Error('Missing mandatory dynamic call failure')
}
console.log(JSON.stringify(rows))
"""

def verify(dest,raw,records):
    def profile(scope,roots):
        return profile_program(dict(raw,resourceScope=scope),records,Registry(),roots)
    project,rows=profile(SCOPE,ROOTS)
    report=project['scriptProfile']
    assert {b['reason'] for b in report['guarded_branches']}=={'script_path','empty_dynamic_methods'},report
    assert 'res://entry.gd::fallback' in report['omitted'],report
    ir,files,issues=link(PROJECT,project,rows)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    actual=replay(dest/'payload/game.mjs',REPLAY)
    save(dest/'official.json',expected);save(dest/'js.json',actual)
    compare(actual,expected)
    rejected={}
    for case in ('matching_format','literal','nested','shortcut','no_return','unbounded','nonempty'):
        scope={'unbounded':{'version':1,'resources':SCOPE['resources']},
               'nonempty':dict(SCOPE,dynamicMethods=['linked'])}.get(case,SCOPE)
        variant,events=profile(scope,['guarded' if case in ('nonempty','unbounded') else case])
        assert 'res://entry.gd::fallback' not in variant['scriptProfile']['omitted'],case
        try:errors=link(PROJECT,variant,events)[2]
        except Unsupported as ex:errors=[ex.issue]
        assert any(e['code']=='MISSING_METHOD' and e['feature']=='OS.get_model_name' and
                   e['where']=='res://entry.gd:7' for e in errors),(case,errors)
        rejected[case]=[e['code'] for e in errors]
    for case in ('stale-report','stale-condition','receiver-type','changed-scope','malformed-guard'):
        variant,events=deepcopy((project,rows))
        if case=='stale-report':variant['scriptProfile']['guarded_branches'].pop()
        elif case=='malformed-guard':variant['scriptProfile']['guarded_branches']=[None]
        elif case=='changed-scope':variant['resourceScope']['dynamicMethods']=['linked']
        elif case=='stale-condition':
            next(e for r in events for e in r['events'] if e.get('reason')=='empty_dynamic_methods')['expected']=False
        else:
            next(e for r in events for e in r['events'] if e.get('function_name')=='has_method')['base']['t']='Dictionary'
        try:verify_capture(variant,events)
        except Unsupported as ex:
            assert ex.issue['code']=='STALE_SCENE_CONTRACT',ex
            rejected[case]=ex.issue['code']
        else:raise AssertionError(case)
    # The dispatcher must still identify a direct method-scope operation; a
    # digest authenticates the cache shape, not the semantics of an opcode.
    variant,events=deepcopy((project,rows))
    victim=next(r for r in events if r['events'][0]['function_name']=='guarded')
    probe=next(e for e in victim['events'] if e.get('function_name')=='has_method')
    probe['function_name']='call'
    variant['scriptProfile']['contract_digest']=contract_digest(variant,events)
    errors=link(PROJECT,variant,events)[2]
    assert any(e['code']=='METHOD_SCOPE' for e in errors),errors
    rejected['different-dispatch']='METHOD_SCOPE'
    registry=Registry()
    registry.bind_project(dict(deepcopy(raw),resourceScope=SCOPE),records)
    row=next(r for r in records if r['events'][0]['function_name']=='guarded')
    assert _empty_scope(row,registry)
    registry.builtin_method_names|={'has_method'}
    assert not _empty_scope(row,registry)
    registry.builtin_method_names-={'has_method'}
    registry.scripts['res://entry.gd']['methods'].append('has_method')
    assert not _empty_scope(row,registry)
    rejected['builtin-shadow']=rejected['script-shadow']='no proof'
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(actual),rejected=rejected,
         runtime_type_errors=4,guarded_branches=report['guarded_branches']))
    print('PASS',len(actual),'guard events',len(rejected),'negative contracts, 4 invalid receivers')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    dest.mkdir(parents=True,exist_ok=False)
    raw,records,issues=extract(PROJECT)
    assert not issues,issues
    save(dest/'trace.json',[raw,records])
    verify(dest,raw,records)
