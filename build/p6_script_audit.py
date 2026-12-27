"""Read-only inventory of a captured 4.8 compiler trace. Never executes game or plugin code."""
import argparse,json,re
from collections import Counter,defaultdict
from pathlib import Path
from source import PIN,check,save,settings,sha,Unsupported
from registry import Registry

SIGNAL_OPS={'emit','connect','disconnect','is_connected'}

def package(path):
    m=re.match(r'^res://addons/([^/]+)/',path)
    return 'addons/'+m[1] if m else 'project'

def inventory(project,records):
    cfg=settings(project)
    registry=Registry()
    groups=defaultdict(list)
    for row in records:
        check(row.get('format')==PIN['protocol'] and row.get('events') and
              row['events'][0]['op']=='write_start' and row['events'][-1]['op']=='write_end',
              'PROTOCOL',row.get('path','?'),'expected complete compiler events')
        groups[package(row['path'])].append(row)
    plugins=re.findall(r'"(res://[^"]+)"',cfg.get('editor_plugins',{}).get('enabled',''))
    autoloads={k:v.strip('"').lstrip('*') for k,v in cfg.get('autoload',{}).items()}
    out={}
    for owner,rows in sorted(groups.items()):
        scripts=Counter(r['path'] for r in rows)
        special=Counter()
        issues=defaultdict(Counter);locations=defaultdict(dict)
        singleton=Counter()
        for row in rows:
            path=row['path']
            events=row['events']
            line=next((e['line'] for e in events if e['op']=='set_initial_line'),0)
            method=events[0]['function_name']
            if events[0]['static']:special['static_functions']+=1
            if method.startswith('@') and method.endswith(('_setter','_getter')):special['accessors']+=1
            if any(e['op']=='write_await' for e in events):special['coroutines']+=1
            def add(kind,name):
                issues[kind][name]+=1
                locations[kind].setdefault(name,dict(script=path,method=method,line=line))
            for e in events:
                op=e['op']
                if op=='write_newline':line=e['line']
                if op in ('write_lambda','write_await','write_assign_default_parameter',
                          'write_construct_typed_array','write_construct_typed_dictionary',
                          'write_get_static_variable','write_set_static_variable','write_jump_if_shared',
                          'write_assert','write_call_native_static','write_call_builtin_type_static'):
                    special[op]+=1
                if op in ('write_call_method_bind','write_call_method_bind_validated'):
                    descriptor=e['method']
                    key=(descriptor['class'],descriptor['name'])
                    sig=registry.methods.get(key)
                    if not sig:add('missing_native','.'.join(key))
                    elif descriptor['signature']!=sig['hash']:add('signature_mismatch','.'.join(key))
                if op=='write_call_utility' and e['function'] not in registry.utilities:
                    add('missing_utility',e['function'])
                if op=='write_call_builtin_type':
                    name=e['type']+'.'+e['method']
                    if name not in registry.builtins and not (e['type']=='Signal' and e['method'] in SIGNAL_OPS):
                        add('missing_builtin',name)
                if op=='add_or_get_constant':
                    value=e['constant']
                    if 'singleton' in value:singleton[value['singleton']]+=1
                    if value.get('unsupported'):add('unsupported_literal',value['t'])
        out[owner]=dict(scripts=len(scripts),functions=len(rows),records_by_script=dict(sorted(scripts.items())),
                        plugins=[p for p in plugins if package(p)==owner],
                        autoloads={k:p for k,p in autoloads.items() if package(p)==owner},
                        constructs=dict(sorted(special.items())),singletons=dict(singleton.most_common()),
                        unlinked={kind:[dict(name=k,count=n,first=locations[kind][k]) for k,n in counter.most_common()]
                                  for kind,counter in sorted(issues.items())})
    return dict(mode='inventory-only',version=PIN['editor_version'],protocol=PIN['protocol'],
                caveat='Compilation is not execution coverage. Unlinked symbols are candidate blockers, not a full link result.',
                enabled_plugins=plugins,autoloads=autoloads,groups=out)

def diagnose(raw,records):
    """Run only the normal frontend for each selected body, even if a
    sibling fails. This is neither reachability proof nor a releasable IR."""
    from ir import normalize_function
    from p6_script_calls import lambda_table
    from p6_script_profile import runtime_rows
    from link import flatten,resolve_node
    reg=Registry()
    groups=defaultdict(list)
    for row in records:
        if row['path'] in raw['scripts']:groups[row['path']].append(row)
    reg.bind_project(raw,[r for rows in groups.values() for r in rows])
    scene_errors=[]
    try:reg.index_nodes({p:flatten(raw['scenes'],p) for p in raw['scenes']},resolve_node)
    except Unsupported as ex:scene_errors.append(ex.issue)
    results={}
    for path,spec in sorted(raw['scripts'].items()):
        group=results.setdefault(package(path),dict(scripts={},issues=[],accepted=0,blocked=0,not_checked=0,editor_lambdas=0))
        detail={'declarations':[],'methods':[]}
        group['scripts'][path]=detail
        rows=[reg.typed_row(row) for row in groups[path]]
        try:
            check(rows,'MISSING_TRACE',path,'no compiler events')
            reg.verify_script(path,spec)
        except Unsupported as ex:detail['declarations'].append(ex.issue)
        try:
            lambdas=lambda_table(path,rows,spec.get('global_name'))
            rows,unreachable=runtime_rows(rows,reg,lambdas)
        except Unsupported as ex:
            detail['declarations'].append(ex.issue)
            group['not_checked']+=len(rows)
            continue
        for row in rows:
            events=row['events']
            result=dict(name=events[0]['function_name'],serial=events[-1].get('serial'),
                        line=next((e['line'] for e in events if e['op']=='set_initial_line'),0))
            if result['serial'] in unreachable:
                result['skipped']='Editor-only lambda'
                group['editor_lambdas']+=1
                detail['methods'].append(result)
                continue
            try:
                normalize_function(row,spec,reg,reg.signatures(path),lambdas)
                group['accepted']+=1
            except Unsupported as ex:
                result['blocked']=ex.issue
                group['blocked']+=1
            detail['methods'].append(result)
    for group in results.values():
        issues=Counter((m['blocked']['code'],m['blocked']['feature'])
                       for script in group['scripts'].values() for m in script['methods'] if 'blocked' in m)
        group['issues']=[dict(code=k[0],feature=k[1],count=n) for k,n in issues.most_common()]
        group['declarations']=sum(len(x['declarations']) for x in group['scripts'].values())
    return dict(mode='independent-bodies',scope='Only scripts selected by the saved scene extraction. '
                'The first error per body is counted. Declaration, scene, phase, resource and '
                'runtime acceptance are separate checks. These counts are not export coverage.',
                scenes=len(raw['scenes']),selected_scripts=len(raw['scripts']),scene_errors=scene_errors,
                extraction_issues=raw.get('issues',[]),groups=results)

def run(project,trace,dest,scene=None):
    project=project.resolve()
    check(not dest.resolve().is_relative_to(project),'DESTINATION',str(dest),'write outside project')
    check(not dest.exists(),'DESTINATION',str(dest),'choose a new file')
    content=trace.read_bytes()
    records=[json.loads(line) for line in content.decode('utf-8-sig').splitlines() if line.strip()]
    check(records,'PROTOCOL',str(trace),'empty trace')
    report=inventory(project,records)
    report['trace_sha256']=sha(content)
    if scene:
        data=scene.read_bytes()
        report['independent']=diagnose(json.loads(data.decode('utf-8-sig')),records)
        report['scene_sha256']=sha(data)
    save(dest,report)
    for name,group in report['groups'].items():
        print(name,group['scripts'],'scripts',group['functions'],'functions',
              {k:len(v) for k,v in group['unlinked'].items()})
    if scene:
        for name,group in report['independent']['groups'].items():
            print(name,'independent bodies', {k:group[k] for k in ('accepted','blocked','not_checked','declarations','editor_lambdas')})

if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('project',type=Path)
    args.add_argument('trace',type=Path,help='NDJSON captured with the pinned recorder')
    args.add_argument('--out',type=Path,required=True)
    args.add_argument('--scene',type=Path,help='stock.json from the same extraction, for independent body diagnostics')
    parsed=args.parse_args()
    run(parsed.project,parsed.trace,parsed.out,parsed.scene)
