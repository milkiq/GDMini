"""SDK contract tests. Run with python -X utf8 tests/verify.py. No uploads or phone."""
import argparse,copy,math,subprocess,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,save,read,sha,tempfile,extract,stage,toolcheck,Unsupported
from cli import project_build,tree_hash
from link import link
from dual import dual,cases,oracle
from editor import verify_editor
def check(ok,label):
    if not ok:raise AssertionError(label)
def run(cmd):
    p=subprocess.run(cmd,cwd=HOME,timeout=65,capture_output=True)
    text=(p.stdout+p.stderr).decode('utf8','replace')
    if p.returncode:raise RuntimeError(text[-1750:])
    return text
def source_hashes(folder):
    return {p.relative_to(folder).as_posix():sha(p.read_bytes()) for p in folder.rglob('*') if p.is_file() and '.godot' not in p.parts}
def load_holdout(folder,required=False):
    folder=folder.resolve()
    game=folder/'game'
    oracle_path=folder/'oracle.json'
    if not required and not game.exists() and not oracle_path.exists():
        return None
    missing=[str(p) for p in (game/'project.godot',oracle_path) if not p.is_file()]
    if missing:
        raise ValueError('Missing holdout input: '+', '.join(missing)+
                         '. Supply a trusted game/ project and its oracle.json together, then run '
                         'python -B -X utf8 tests/verify.py --holdout <folder>')
    try:queries=read(oracle_path)
    except ValueError as exc:raise ValueError(f'Invalid {oracle_path}: {exc}') from exc
    if not (isinstance(queries,dict) and type(queries.get('ticks')) is int and queries['ticks']>0
            and isinstance(queries.get('checks'),list) and queries['checks'] and
            all(isinstance(c,dict) and all(isinstance(c.get(k),str) and c[k] for k in ('node','key'))
                and type(c.get('value')) in (int,float) and math.isfinite(c['value']) for c in queries['checks'])):
        raise ValueError(f'Invalid {oracle_path}: provide positive ticks and nonempty numeric checks as in tests/dual.py')
    return game,queries

def verify(out,records,holdout=None):
    fixture=load_holdout(holdout or HOME/'holdout',required=holdout is not None)
    try:toolcheck()
    except Unsupported as exc:
        raise ValueError(f'{exc}. Run npm run setup:godot and python -B -X utf8 tests/ci_recorder.py '
                         'with GDMINI_RECORDER_ZIP set to a matching ZIP (see compat/README.md).') from exc
    if not (HOME/'node_modules/typescript/lib/tsc.js').is_file():
        raise ValueError('Install Node.js and run npm ci in the repository root.')
    out=out.resolve()
    out.mkdir(exist_ok=False,parents=True);records.mkdir(parents=True,exist_ok=True)
    # Rebuild TypeScript declarations and JS, then include both in the freeze check.
    run(['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json'])
    pin=tree_hash()[0]
    first=read(HOME/'tests/metadata/legacy.json')
    unit=run(['node','--test','tests/engine.test.mjs','tests/p1.test.mjs','tests/p2.test.mjs','tests/p3.test.mjs','tests/p4.test.mjs'])
    (records/'engine-tests.txt').write_text(unit,'utf8')
    result={'sdk':pin,'same_sdk_as_release':pin==first['frozen'],'unit_tests':'pass','cases':{},'negative':{},'mutations':{}}
    def build(name,project,target='module',expected=None):
        dest=out/name;before=source_hashes(project)
        v=project_build(project,dest,target)
        check(before==source_hashes(project),name+' source mutation')
        check(v['toolchain']==pin,name+' sdk changed')
        if expected:
            check(v['status']=='blocked' and v['issues'][0]['code']==expected and not (dest/'export.zip').exists() and not (dest/'payload').exists(),v)
            result['negative'][name]=v['issues']
            print('BLOCK',name,str(v['issues'][0])[:180],flush=True)
        else:
            check(v['status']=='built',v)
            result['cases'][name]=v
            print('BUILD',name,v['features'],flush=True)
        return v
    for key,expected in cases.items():
        src=HOME/'tests'/key
        v=build(key,src)
        check(v['features']=={'flight':['core','canvas','space.empty','character'],'meter':['core'],'switch':['core','canvas','polygon','timer','touch']}[key],key+' wrong modules')
        v['dual']=dual(src,out/key/'payload/game.mjs',expected)
        if key=='meter':check(not any('canvas' in k or 'timer' in k or 'character' in k for k in v['modules']),v)
        if key=='switch':check('dist/timer.js' in v['modules'] and 'dist/character.js' not in v['modules'],v)
    src=HOME/'tests/switch'
    bytecode=build('switch-douyin',src,'douyin')
    web=build('switch-browser',src,'browser')
    check(len({sha((out/p/'report/linked.json').read_bytes()) for p in ['switch','switch-browser','switch-douyin']})==1,'host changed IR')
    check('hosts/douyin.mjs' in bytecode['modules'] and 'hosts/browser.mjs' not in bytecode['modules'],'host bleed')
    check('hosts/douyin.mjs' not in web['modules'] and 'hosts/browser.mjs' in web['modules'],'host bleed')
    verify_editor(src,out/'switch-douyin/export.zip',records/'editor.json')
    result['editor_matches_cli']=True
    src=HOME/'tests/modern'
    meta=first
    check(all(sha((src/k).read_bytes())==v for k,v in meta['files'].items()),'UID fixture drift')
    modern=build('modern',src)
    modern['dual']=dual(src,out/'modern/payload/game.mjs',oracle(8,('.','samples',24),('Pointer','position.x',180),('Pointer','position.y',320),('Pointer','rotation',-0.5)))
    mini=build('modern-douyin',src,'douyin')
    html=build('modern-browser',src,'browser')
    check(len({sha((out/p/'report/linked.json').read_bytes()) for p in ['modern','modern-douyin','modern-browser']})==1,'modern host changed IR')
    check(read(out/'modern-douyin/payload/game.json')['deviceOrientation']=='portrait','wrong orientation')
    verify_editor(src,out/'modern-douyin/export.zip',records/'editor-modern.json')
    result['modern_editor_matches_cli']=True
    if fixture is None:
        reason='Optional holdout not verified. Provide game/ and oracle.json with --holdout <folder>.'
        result['holdout']=dict(status='not_run',reason=reason)
        print('SKIP held-out-repeat:',reason,flush=True)
    else:
        src,queries=fixture
        v=build('held-out-repeat',src)
        v['dual']=dual(src,out/'held-out-repeat/payload/game.mjs',queries)
        if result['same_sdk_as_release']:
            check(v['archive']==first['staged_inputs'][0]['archive'],'different zip after repeat')
            result['repeat_same_archive']=True
        result['holdout']=dict(status='pass')
    v=build('textures',HOME/'tests/textures','browser')
    check(len([name for name in v['files'] if name.startswith('assets/')])==1,'PNG was duplicated')
    check('dist/sprite.js' in v['modules'] and 'dist/character.js' not in v['modules'],'wrong sprite dependencies')
    for name,code in [('invalid-shape-owner','SHAPE_OWNER'),('unsupported','MISSING_METHOD'),('rejected-method','MISSING_METHOD')]:
        build(name,HOME/'tests'/name,expected=code)
    # Alter project inputs in an isolated directory. The toolchain is unchanged.
    with tempfile.TemporaryDirectory(dir=CACHE) as d:
        renamed=Path(d)/'another-game'
        stage((HOME/'tests/meter').resolve(),renamed)
        (renamed/'parts').mkdir()
        (renamed/'count.gd').rename(renamed/'parts/accumulator.gd')
        (renamed/'count.tscn').rename(renamed/'parts/hud.tscn')
        for p in [renamed/'project.godot',renamed/'parts/hud.tscn',renamed/'parts/accumulator.gd']:
            txt=p.read_text('utf8').replace('count.tscn','parts/hud.tscn').replace('count.gd','parts/accumulator.gd').replace('Accumulator','Display').replace('accumulate','cycle_value').replace('total','amount').replace('cycle_value(3)','cycle_value(2)')
            p.write_text(txt,'utf8')
        v=build('restructured',renamed)
        v['dual']=dual(renamed,out/'restructured/payload/game.mjs',oracle(5,('.','amount',0)))
        check(v['archive']!=result['cases']['meter']['archive'],'changed logic produced identical code')
    src=HOME/'tests/returns'
    values=build('returns',src)
    values['dual']=dual(src,out/'returns/payload/game.mjs',oracle(1,('.','positive',7),('.','negative',-7),('.','expanded',7.0)))
    result['typed_returns_fixed']=values['dual']['match']
    run(['node','tests/generated.test.mjs',str(out)])
    result['consumer_contracts']='pass'
    raw,events,issues=extract(HOME/'tests/switch')
    assert not issues
    def negative(name,data,rows,expected,disabled=()):
        _,_,issues=link(HOME/'tests/switch',data,rows,disabled)
        check(any(i['code']==expected for i in issues),[name,issues])
        result['mutations'][name]=issues
    negative('without-timer',raw,events,'MODULE_DISABLED',['timer'])
    negative('without-touch',raw,events,'MODULE_DISABLED',['touch'])
    traces=copy.deepcopy(events)
    next(e for fn in traces for e in fn['events'] if e.get('method',{}).get('name')=='rotate')['method']['signature']+=1
    negative('method-hash',raw,traces,'SIGNATURE')
    damaged=copy.deepcopy(raw)
    damaged['scenes'][raw['project']['entry']]['connections'][0]['method']='unknown_callback'
    negative('dangling-callback',damaged,events,'CONNECTION_METHOD')
    traces=copy.deepcopy(events)
    next(e for fn in traces for e in fn['events'] if e.get('op')=='write_binary_operator')['op']='write_future_opcode'
    negative('unknown-opcode',raw,traces,'UNSUPPORTED_OP')
    traces=copy.deepcopy(events)
    next(e for fn in traces for e in fn['events'] if e.get('constant',{}).get('t')=='NodePath')['constant']['v']='Missing'
    negative('broken-path',raw,traces,'UNRESOLVED_PATH')
    data,rows,issues=extract(src)
    check(not issues,'numeric fixture did not import')
    for label,code in [('return-protocol','PROTOCOL'),('return-conversion','RETURN_CONVERSION')]:
        trace=copy.deepcopy(rows)
        event=next(e for fn in trace for e in fn['events'] if e['op']=='write_return' and e['use_conversion'])
        if code=='PROTOCOL':del event['use_conversion']
        else:event['return_value']['t']='Variant'
        _,_,failures=link(src,data,trace)
        check(any(i['code']==code for i in failures),[label,failures])
        result['mutations'][label]=failures
    check(tree_hash()[0]==pin,'Toolchain drift')
    result.update(status='pass')
    save(records/'verification.json',result)
    print('PASS',pin,len(result['cases']),'builds',len(result['negative']),'negative projects',len(result['mutations']),'mutations')
if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path,nargs='?')
    parser.add_argument('records',type=Path,nargs='?')
    parser.add_argument('--holdout',type=Path,help='Require a trusted directory containing game/project.godot and oracle.json')
    args=parser.parse_args()
    if bool(args.out)!=bool(args.records):parser.error('supply both out and records')
    try:
        if args.out:verify(args.out,args.records,args.holdout)
        else:
            (HOME/'.work').mkdir(exist_ok=True)
            with tempfile.TemporaryDirectory(dir=HOME/'.work') as d:verify(Path(d)/'out',Path(d)/'records',args.holdout)
    except ValueError as exc:parser.error(str(exc))
