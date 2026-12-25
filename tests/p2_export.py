"""P2 package contracts. Only operates on trusted fixture copies, never the game sources."""
from pathlib import Path
import copy, json, shutil, subprocess, sys, tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME, save, read, extract, Unsupported
from cli import tree_hash
from link import link
from editor import verify_editor

from package_contract import contract,check,CASES

def run(tmp,out):
    pin=tree_hash()[0]
    report={'sdk':pin,'builds':{},'blocked':{},'mutations':{}}
    build,staged=contract(tmp,report)

    for case in ('relay','gallery'):
        original=CASES/case/'project'
        primary=build(case,original)
        duplicate=build(case+'-repeat',staged(case,case+'-clean'))
        check(primary==duplicate,(case,'non-reproducible build'))
        for target in ('browser','douyin'):
            sibling=build(case+'-'+target,original,target)
            check(all(primary[k]==sibling[k] for k in ('ir','generated','bindings','features')),(case,target,'host changed semantics'))
            check('hosts/'+target+'.mjs' in sibling['modules'],target)
            check(('hosts/keyboard.mjs' in sibling['modules'])==(case=='gallery' and target=='browser'),(case,target,'host leakage'))
        check('dist/project.js' in primary['modules'] and 'dist/resources.js' in primary['modules'],case)
        check(('dist/actions.js' in primary['modules'])==(case=='gallery'),case)
        check('dist/character.js' not in primary['modules'] and 'dist/timer.js' not in primary['modules'],case)
    check(len([p for p in report['builds']['gallery']['files'] if p.endswith('.png')])==1,'duplicate image')
    verify_editor(CASES/'relay/project',tmp/'relay-douyin/export.zip',tmp/'plugin.json')
    report['editor']=read(tmp/'plugin.json')

    moved=staged('gallery','moved')
    (moved/'album').mkdir()
    # Preserve the obsolete ext_resource path in the owner. Only the UID remains valid.
    (moved/'cards/card.tscn').rename(moved/'album/new.tscn')
    build('moved',moved)
    ir=read(tmp/'moved/report/linked.json')
    check(ir['aliases']['uid://bgk8agqbuada8']=='res://album/new.tscn' and 'res://cards/card.tscn' not in ir['graph'],ir['aliases'])
    report['uid_relocation']=ir['aliases']

    lazy=staged('relay','lazy')
    for name in ('sample.tscn','shared.png'):
        shutil.copyfile(HOME/'tests/textures'/name,lazy/name)
    shutil.copyfile(lazy/'shared.png',lazy/'mirror.png')
    shutil.copyfile(lazy/'shared.png',lazy/'unused.png')
    with (lazy/'project.godot').open('a',encoding='utf8') as f:
        f.write('\n[gdmini]\nlazy_resources=PackedStringArray("res://sample.tscn","res://mirror.png")\n')
    late=build('lazy',lazy)
    graph=read(tmp/'lazy/report/linked.json')['graph']
    check('res://unused.png' not in graph and len([n for n in late['files'] if n.endswith('.png')])==1,graph)
    check({k for k,v in graph.items() if not v['startup']}=={'res://sample.tscn','res://shared.png','res://mirror.png'},graph)
    check(graph['res://interval.tscn']['startup'] and 'res://interval.tscn' not in graph['res://world.gd']['preloads'],graph)
    report['lazy_graph']=graph
    virtual=build('virtual',CASES/'virtual/project','douyin')
    check('dist/actions.js' in virtual['modules'] and not set(virtual['modules'])&{'dist/project.js','dist/resources.js','hosts/keyboard.mjs'},virtual)
    simple=build('minimal',HOME/'tests/meter')
    check(not set(simple['features'])&{'project','resources','actions'},simple)

    node=subprocess.run(['node',HOME/'tests/p2_packages.mjs',tmp],cwd=HOME,timeout=60,capture_output=True)
    check(node.returncode==0,(node.stdout+node.stderr).decode('utf8','replace')[:1500])
    report['runtime']=json.loads(node.stdout)
    print('RUNTIME',report['runtime'],flush=True)
    negatives(tmp,build,staged,report)
    check(tree_hash()[0]==pin,'SDK drift')
    report['status']='passed'
    save(out,report)
    print('PASS',len(report['builds']),'builds',len(report['blocked']),'blocked',len(report['mutations']),'link mutations',flush=True)


def negatives(tmp,build,staged,report):
    def patch(file,search,replacement):
        text=file.read_text('utf8')
        check(search in text,search)
        file.write_text(text.replace(search,replacement),'utf8',newline='\n')
    dynamic=staged('relay','dynamic')
    patch(dynamic/'world.gd','    Session.shared = PART == load("res://unit/unit.tscn")',
          '    var location: String = "res://unit/unit.tscn"\n    Session.shared = PART == load(location)')
    build('computed-path',dynamic,expected='RESOURCE_LITERAL')
    missing=staged('relay','absent')
    (missing/'interval.tscn').rename(missing/'new.tscn')
    build('unresolved-load',missing,expected='MISSING_RESOURCE')
    unknown=staged('virtual','unknown')
    patch(unknown/'panel.gd','"activate"','"unbound"')
    build('unbound',unknown,expected='UNKNOWN_ACTION')
    build('no-project',CASES/'relay/project',expected='MODULE_DISABLED',disabled=('project',))
    build('no-resources',CASES/'gallery/project',expected='MODULE_DISABLED',disabled=('resources',))
    build('no-input',CASES/'virtual/project',expected='MODULE_DISABLED',disabled=('actions',))

    for case in ('relay','gallery'):
        src=CASES/case/'project'
        raw,events,issues=extract(src)
        check(not issues,issues)
        mutations(case,src,raw,events,report['mutations'])


def mutations(case,src,raw,events,results):
    def scenario(label,expected,edit):
        data,trace=copy.deepcopy((raw,events))
        def pick(op,name=None):
            return next(e for row in trace for e in row['events'] if e['op']==op and
                        (not name or e.get('method',{}).get('name')==name))
        edit(data,pick)
        try:_,_,issues=link(src,data,trace)
        except Unsupported as e:issues=[e.issue]
        check(any(i['code']==expected for i in issues),(label,expected,issues))
        results[label]=next(i for i in issues if i['code']==expected)
    if case=='relay':
        scenario('unknown-super','SUPER_METHOD',lambda d,p:p('write_super_call').update(function_name='missing'))
        scenario('unknown-singleton','AUTOLOAD',lambda d,p:p('write_store_global').update(symbol='Other'))
        scenario('non-global-autoload','AUTOLOAD',lambda d,p:d['autoloads'][0].update(singleton=False))
        scenario('duplicate-autoload','AUTOLOAD_NAME',lambda d,p:d['autoloads'].append(d['autoloads'][0]))
        scenario('instance-with-editor-mode','EDIT_STATE',lambda d,p:p('write_call_method_bind','instantiate')['arguments'].append({'m':'self','t':'Node','i':0}))
        scenario('missing-static-operand','RESOURCE_LITERAL',lambda d,p:p('write_call_gdscript_utility').update(arguments=[{'m':'local','i':1,'t':'String'}]))
        scenario('incompatible-parent','BASE_MISMATCH',lambda d,p:d['scripts']['res://unit/rider.gd'].update(base='Timer'))
        scenario('unsupported-resource-mode','CACHE_MODE',lambda d,p:p('write_call_method_bind','load')['arguments'].extend(
            [{'m':'self','t':'String','i':0},{'m':'self','t':'int','i':0}]))
    else:
        scenario('uid-wrong-type','MISSING_RESOURCE',lambda d,p:d['aliases'].update({'uid://bgk8agqbuada8':'res://gone.tscn'}))
        scenario('action-type','INPUT_EVENT',lambda d,p:d['actions']['expose']['events'][0].update(kind='joystick'))
        scenario('action-range','INPUT_KEY',lambda d,p:d['actions']['expose']['events'][0].update(physical=99999))
        scenario('unbound-axis','UNKNOWN_ACTION',lambda d,p:d['actions'].pop('previous'))
        scenario('nonconstant-action','ACTION_LITERAL',lambda d,p:p('write_call_method_bind','is_action_pressed').update(arguments=[{'m':'local','i':1,'t':'String'}]))
        scenario('exact-mode','EXACT_MATCH',lambda d,p:p('write_call_method_bind','is_action_pressed')['arguments'].append({'m':'self','t':'bool','i':0}))


if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    scratch=HOME/'.work'
    scratch.mkdir(exist_ok=True)
    destination=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else scratch/'p2-export.json'
    with tempfile.TemporaryDirectory(dir=scratch,prefix='projects-') as wd:run(Path(wd),destination)
