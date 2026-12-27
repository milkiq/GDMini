"""Verify guarded 2D scene specialization against real 4.8 compiler records."""
import argparse
from copy import deepcopy
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0,str(TESTS.parent/'build'))
import source
from source import HOME, STOCK, PIN, Unsupported, invoke, stage, read, save
from registry import Registry
from p6_script_profile import profile_program
from link import link
from cli import build_payload

ROOT = TESTS/'p6_space_contracts'
SCRIPT = 'res://mount.gd'
ENTRY = 'res://entry.tscn'
SCOPE = dict(version=1,resources=[ENTRY],includeLinked=False,dynamicMethods=[])
PATH_METHODS = ('unchecked','unchecked_else','unchecked_other')


def check(ok,*detail):
    if not ok:raise AssertionError(detail)


def reject(scene,records,codes):
    try:errors=link(ROOT,scene,records)[2]
    except Unsupported as ex:errors=[ex.issue]
    found={v['code'] for v in errors}
    check(found.intersection(codes),codes,errors)
    return sorted(found)


def negatives(full,events,closed,selected):
    failures={}
    failures['ordinary']=reject(full,events,{'TYPE_TEST','MISSING_CLASS'})
    for mode,name in (('get','ingest'),('set','observe'),('set','not_declared')):
        trace=deepcopy(events)
        init=next(r['events'][0] for r in trace if r['events'][0]['function_name']=='@implicit_new')
        init['accessors']['authored'][mode]=name
        try:profile_program(dict(full,resourceScope=SCOPE),trace,Registry())
        except Unsupported as ex:
            check(ex.issue['code']=='SCRIPT_ACCESSOR',ex.issue)
            failures['invalid-'+name]=[ex.issue['code']]
        else:raise AssertionError(name)
    for kind in ('root','other-parent','mixed','3d','exported','writer','entered','legacy','editor','external','reader'):
        data,rows=deepcopy((full,events))
        data['resourceScope']=SCOPE
        spec=data['scripts'][SCRIPT]
        nodes=data['scenes'][ENTRY]['nodes']
        roots=[]
        if kind=='root':
            nodes[0]['script']=nodes[-1].pop('script')
        if kind=='other-parent':nodes[1]['type']='Node2D'
        if kind=='3d':nodes[1]['type']='Sprite3D'
        if kind=='mixed':nodes.append(dict(nodes[-1],path='./Alt',name='Alt'))
        if kind=='exported':spec['exports'].append('_flat')
        if kind=='legacy':roots=['bind_legacy']
        if kind=='editor':roots=['_get_configuration_warnings']
        if kind=='external':roots=['_move_spatial']
        if kind=='entered':roots=['_enter_tree']
        if kind in ('reader','writer'):
            fn=next(r['events'] for r in rows if r['events'][0]['function_name']=='_ready')
            init=next(r['events'] for r in rows if r['events'][0]['function_name']=='@implicit_new')
            if kind=='writer':
                fn.insert(-1,dict(op='write_assign_false',target=next(e['target'] for e in init
                    if e.get('target',{}).get('name')=='_flat')))
            else:
                fn.insert(-1,dict(op='write_assign',source=next(e['target'] for e in init
                    if e.get('target',{}).get('name')=='_spatial'),target=dict(m='temp',t='Transform3D',i=9)))
        raw,trace=profile_program(data,rows,Registry(),roots)
        if kind in ('external','reader'):
            # A reachable Transform3D is a portable value. Neither a script
            # root nor a recorded read may leave the dead-field guard behind.
            contract=raw['scriptProfile']['scene_contracts'][SCRIPT]
            check('_spatial' not in contract.get('unavailable_fields',()),kind,contract)
            check(not any(e['op']=='write_unavailable_field' and e['target']['name']=='_spatial'
                          for row in trace for e in row['events']),kind)
            ir,_,errors=link(ROOT,raw,trace)
            check(not errors,kind,errors)
            check(any(k.startswith('Transform3D.translated@') for k in ir['bindings'])==(kind=='external'),kind)
            continue
        errors={'TYPE_TEST'} if kind=='legacy' else {'MISSING_CLASS','CONSTRUCTOR','BUILTIN_METHOD'}
        failures[kind]=reject(raw,trace,errors)
    for kind in ('scope','assignment','prop','parent','method','signal','unsealed','operand'):
        src,trace=deepcopy((closed,selected))
        nodes=src['scenes'][ENTRY]['nodes']
        if kind=='scope':src['resourceScope']['dynamicMethods']=['bind_legacy']
        if kind=='assignment':trace[-1]['events'].insert(-1,dict(op='write_assign_true',target=dict(
            m='member',i=0,t='bool',name='_flat')))
        if kind=='prop':nodes[-1]['props'].append(['_flat',False])
        if kind=='parent':nodes[1]['type']='Node2D'
        if kind=='method':src['scriptProfile']['external'].append('_move_spatial')
        if kind=='signal':src['scenes'][ENTRY]['connections'].append({'method':'bind_legacy'})
        if kind=='unsealed':del src['scriptProfile']['contract_digest']
        if kind=='operand':next(e for r in trace for e in r['events'] if e['op']=='write_profile_guard')['expected']=False
        failures['stale-'+kind]=reject(src,trace,{'STALE_SCENE_CONTRACT'})
    try:profile_program(closed,selected,Registry(),('bind_legacy',))
    except Unsupported as ex:
        check(ex.issue['code']=='STALE_SCENE_CONTRACT',ex.issue)
        failures['extra-root']=[ex.issue['code']]
    else:raise AssertionError('external root must invalidate cached profile')
    from p6_scene_contracts import verify_attachments
    from link import resolve_node
    reg=Registry()
    reg.bind_project(closed,selected)
    final=deepcopy(closed['scenes'])
    final[ENTRY]['nodes'][1]['type']='Node2D'
    reg.index_nodes(final,resolve_node)
    try:verify_attachments(closed,reg)
    except Unsupported as ex:
        check(ex.issue['code']=='SCENE_CONTRACT',ex.issue)
        failures['flattened-parent']=[ex.issue['code']]
    else:raise AssertionError('an incompatible flattened parent must invalidate the proof')
    return failures


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    out=parser.parse_args().out.resolve()
    out.mkdir(parents=True)
    source.CACHE=out
    full,events,issues=source.extract(ROOT)
    check(not issues,issues)
    # Dynamic lookups are checked at runtime, including unguarded get_node calls.
    closed,selected,issues=source.extract(ROOT,script_roots=PATH_METHODS,resource_scope=SCOPE)
    check(not issues,issues)
    report=closed['scriptProfile']
    check({'observe','ingest'}<=set(report['property_roots']) and
          closed['scripts'][SCRIPT].get('omitted_accessors')==['reserve'],report)
    contract=report['scene_contracts'][SCRIPT]
    check(contract['entry_flags']=={'_flat':True} and contract['parent_types']==['Sprite2D']
          and contract['null_guards']=={'sample':1} and contract['unavailable_fields']==['_spatial'],contract)
    ir,files,errors=link(ROOT,closed,selected)
    check(not errors,errors)
    guards=sum(e['op']=='write_profile_guard' for row in selected for e in row['events'])
    check(guards==5,guards)
    save(out/'profile.json',report)
    save(out/'trace.json',[closed,selected])
    failures=negatives(full,events,closed,selected)
    gold=out/'native.json'
    with tempfile.TemporaryDirectory(dir=out,prefix='native-') as tmp:
        folder=Path(tmp)
        stage(ROOT,folder/'src')
        shutil.copyfile(TESTS/'p6_space_contracts_oracle.gd',folder/'src/oracle.gd')
        invoke(STOCK,folder/'src',folder/'import',['--editor','--import'])
        invoke(STOCK,folder/'src',folder/'user',['--script','res://oracle.gd','--quit-after','10'])
        shutil.copyfile(folder/'src/.godot/contracts.json',gold)
    expected=read(gold)
    check([r[0] for r in expected]==[1111,2211,2222],expected)
    check([r[6:10] for r in expected]==[[1,0,40,1],[2,1,24,2],[2,2,24,3]],expected)
    check(all(r[10:]==[True,True,True,True] for r in expected),expected)
    releases=[]
    for target in ('module','browser','douyin'):
        dest=out/target
        dest.mkdir()
        build_payload(dest,target,ir,files)
        js=(dest/'report/generated.mjs').read_bytes()
        check(b'_move_spatial' not in js and b'Sprite3D' not in js and b'TileMap' not in js and
              js.count(b'PROFILE_GUARD')==guards and b'PROFILE_FIELD' in js,target)
        releases.append(source.sha(js))
    check(len(set(releases))==1,'host-dependent script emission')
    subprocess.run(['node',TESTS/'p6_space_contracts_replay.mjs',out/'module/payload/game.mjs',out/'js.json'],
                   cwd=HOME,check=True,timeout=40)
    actual=read(out/'js.json')
    check(expected==actual,expected,actual)
    save(out/'summary.json',dict(status='passed',godot=PIN['editor_version'],slices=len(actual),guards=guards,
                                 runtime_failures=22,negative=failures,generated=releases[0]))
    print('PASS',len(actual),'slices,',guards,'guarded conditions,',len(failures),'rejections')


if __name__=='__main__':main()
