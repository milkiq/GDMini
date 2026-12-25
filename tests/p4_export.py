"""P4 shipping artifacts. Operate only on trusted fixtures and disposable copies."""
import copy,json,os,subprocess,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,extract,read,save,sha,stage,Unsupported
from cli import tree_hash
from link import link
from package_contract import contract,check,CASES
from editor import verify_editor
from douyin_assets import verify_assets
from p4_windows import FIXTURE,capture,verify
from p4_oracle import verify as differential
from p4_rates import collect as rates

LAYOUT=HOME/'examples/dual-paddles.json'
UPSTREAM=FIXTURE.parents[1]/'origin.json'


def verify_source():
    record=read(UPSTREAM)
    actual={f.relative_to(FIXTURE).as_posix():sha(f.read_bytes()) for f in FIXTURE.rglob('*')
            if f.is_file() and '.godot' not in f.parts}
    check(record['revision']=='64e8cd6dd1495acf1dfa1461d632b9b18abeab0e' and len(actual)==18
          and record['files']==actual,'Godot external project has changed')
    return record


def run(tmp,out):
    pin=tree_hash()[0]
    report=dict(sdk=pin,builds={},blocked={},mutations={},upstream=verify_source())
    report['oracle']=differential()
    print('DIRECT API',report['oracle'],flush=True)
    build,staged=contract(tmp,report)
    original=build('original',FIXTURE)
    needed={'core','actions','areas','camera','canvas','color_rect','control','random','sprite','tint','variants'}
    check(set(original['features'])==needed,original['features'])
    modules=set(original['modules'])
    check({'dist/area.js','dist/overlap.js','dist/random.js','dist/collision.js'}<=modules and
          not any(m.startswith('hosts/') for m in modules) and 'dist/raster.js' not in modules,modules)
    check(not {'dist/resources.js','dist/character.js','dist/project.js','dist/empty-space.js','dist/timer.js'}&modules,modules)
    stage(FIXTURE,tmp/'fresh')
    repeat=build('fresh-build',tmp/'fresh')
    check(original==repeat,'different outputs after relocating input')
    check('seed' not in read(tmp/'original/report/linked.json')['project'],'test seed leaked into release')
    for target in ('browser','douyin'):
        item=build('original-'+target,FIXTURE,target)
        check(all(original[k]==item[k] for k in ('ir','generated','features','bindings')),'host changed game')
        check(sum(n.endswith('.png') for n in item['files'])==(3 if target=='douyin' else 0),'unexpected texture packaging')
        check('hosts/zones.mjs' not in item['modules'],'optional layout in original')
        check(('hosts/gamepads.mjs' in item['modules'])==(target=='browser'),'wrong controller adapter')
        check('hosts/tint.mjs' in item['modules'],'missing tint adapter')
        gesture=build('zones-'+target,FIXTURE,target,touch_layout=LAYOUT)
        check('hosts/zones.mjs' in gesture['modules'] and set(gesture['features'])==needed|{'zones'},'touch profile')
        check(gesture['bindings']==original['bindings'],'layout changed script bindings')
        check(gesture['zip_bytes']<32768,('sample size regression',target,gesture['zip_bytes']))
    check(report['builds']['zones-browser']['ir']==report['builds']['zones-douyin']['ir'],'touch profile IR drift')
    build('seeded',FIXTURE,seed=101)
    for case in ('passage','filters','rotor','analog'):
        item=build(case,CASES/case/'project')
        for label,enabled in {'area':case!='analog','overlap':case!='analog','random':case=='analog',
                              'actions':case=='analog','camera':False,'sprite':False,'character':False}.items():
            check(('dist/'+label+'.js' in item['modules'])==enabled,(case,label))
    rotor=read(tmp/'rotor/report/linked.json')
    check(rotor['graph']['res://bar.tres']['kind']=='RectangleShape2D' and
          'res://bar.tres' in rotor['graph']['res://main.tscn']['dependencies'] and
          'dist/resources.js' in report['builds']['rotor']['modules'],'external shape omitted')
    plain=build('without-sensors',CASES/'aim/project','browser')
    check(not {'dist/area.js','dist/overlap.js','dist/random.js','dist/collision.js','hosts/tint.mjs',
               'hosts/zones.mjs','hosts/gamepads.mjs'}&set(plain['modules']),plain['modules'])
    verify_editor(FIXTURE,tmp/'zones-douyin/export.zip',tmp/'editor.json',LAYOUT)
    report['editor']=read(tmp/'editor.json')
    check(report['editor']['same_as_cli'],'different GDMini preset archive')
    if os.environ.get('GDMINI_RSPUCK'):
        report['douyin_assets']=verify_assets(tmp/'zones-douyin/export.zip',os.environ['GDMINI_RSPUCK'])
        print('DOUYIN ASSETS',report['douyin_assets']['verified'],flush=True)
    host=out.with_name(out.stem+'-hosts')
    capture(host/'stock')
    subprocess.run(['node',HOME/'compat/controls.cjs',tmp,host/'stock',host],cwd=HOME,timeout=125,check=True)
    report['surfaces']=verify(host)
    node=subprocess.run(['node',HOME/'tests/p4_packages.mjs',tmp],cwd=HOME,timeout=70,capture_output=True)
    check(not node.returncode,(node.stdout+node.stderr).decode('utf8','replace')[-1600:])
    report['runtime']=json.loads(node.stdout)
    print('RUNTIME',str(report['runtime'])[:500],flush=True)
    report['rates']=rates(out.with_name(out.stem+'-rates'),pin)
    print('ADDITIONAL RATES',list(report['rates']['configurations']),flush=True)
    negatives(tmp,build,staged,report)
    check(tree_hash()[0]==pin and report['upstream']==verify_source(),'SDK or project changed')
    report['status']='passed'
    save(out,report)
    print('PASS',len(report['builds']),'builds',len(report['blocked']),'blocked',len(report['mutations']),'link mutations',flush=True)

def negatives(tmp,build,staged,report):
    def scene(label,before,after):
        path=staged('filters',label)
        file=path/'main.tscn'
        old=file.read_text('utf8')
        check(before in old,before)
        file.write_text(old.replace(before,after,1),'utf8',newline='\n')
        return path
    # P6 links native segments and capsules through a separate optional module.
    # Keep positive and disabled cases as well as genuinely unsupported shapes.
    for kind,geometry in [('SegmentShape2D','b = Vector2(10,10)'),('CapsuleShape2D','height = 40.0')]:
        src=scene(kind,'type="RectangleShape2D" id="r"]\nsize = Vector2(20,20)',f'type="{kind}" id="r"]\n'+geometry)
        result=build('enabled-'+kind,src)
        check({'segment_shapes','physics'}<=set(result['features']),kind)
        build('disabled-'+kind,src,expected='MODULE_DISABLED',disabled=('segment_shapes',))
    for kind,geometry in [('SeparationRayShape2D','length = 11.0'),('WorldBoundaryShape2D','distance = 3.0')]:
        src=scene(kind,'type="RectangleShape2D" id="r"]\nsize = Vector2(20,20)',f'type="{kind}" id="r"]\n'+geometry)
        build('unsupported-'+kind,src,expected='SCENE_FEATURE')
        check(any(kind in e.get('feature','') for e in report['blocked']['unsupported-'+kind]),kind)
    src=scene('local','size = Vector2(20,20)','resource_local_to_scene = true\nsize = Vector2(20,20)')
    build('local-resource',src,expected='SCENE_FEATURE')
    # P5 supports the former negative examples. Verify success, unavailable
    # provider selection, and a real invalid owner separately.
    circle=scene('circle','type="RectangleShape2D" id="r"]\nsize = Vector2(20,20)','type="CircleShape2D" id="r"]\nradius = 10.0')
    for label,project in (('character-shape',HOME/'tests/negative-shape'),('circle-shape',circle)):
        result=build(label,project)
        check('physics' in result['features'] and 'space.empty' not in result['features'],label)
        build('disabled-'+label,project,expected='MODULE_DISABLED',disabled=('physics',))
    build('wrong-shape-owner',HOME/'tests/invalid-shape-owner',expected='SHAPE_OWNER')
    build('no-areas',FIXTURE,expected='MODULE_DISABLED',disabled=('areas',))
    build('invalid-seed',FIXTURE,expected='SEED',seed=2**53)
    invalid=tmp/'invalid.json'
    save(invalid,{'version':1,'zones':[dict(action='not_declared',rect=[0,0,1,1])]})
    build('unknown-action',FIXTURE,touch_layout=invalid,expected='TOUCH_LAYOUT')
    data,rows,issues=extract(FIXTURE)
    check(not issues,issues)
    def bad(label,code,edit=None,layout=None,disable=()):
        raw,trace=copy.deepcopy((data,rows))
        def find(op,field,name):
            return next(e for row in trace for e in row['events'] if e['op']==op and e.get(field)==name)
        if edit:edit(raw,find)
        try:_,_,errors=link(FIXTURE,raw,trace,disable,layout)
        except Unsupported as error:errors=[error.issue]
        check(any(e['code']==code for e in errors),(label,code,errors))
        report['mutations'][label]=next(e for e in errors if e['code']==code)
    bad('missing-script-field','MISSING_PROPERTY',lambda d,f:f('write_get_named','name','direction').update(name='undefined_vector'))
    bad('unknown-cross-call','DYNAMIC_CALL',lambda d,f:f('write_call','function_name','reset').update(function_name='unregistered'))
    bad('unsafe-symbol','SYMBOL',lambda d,f:f('write_set_named','name','direction').update(name='__proto__'))
    bad('wrong-arity','SCRIPT_ARITY',lambda d,f:f('write_call','function_name','reset').update(arguments=[{'m':'self','i':0,'t':'Area2D'}]))
    def ambiguous(d,f):
        s=d['scripts']['res://logic/wall.gd']
        s['fields'].append('direction');s['field_types']['direction']='float'
    bad('ambiguous-field','AMBIGUOUS_FIELD',ambiguous)
    bad('bad-joystick','INPUT_AXIS',lambda d,f:d['actions']['left_move_up']['events'][1].update(direction=0))
    bad('unknown-action-source','INPUT_EVENT',lambda d,f:d['actions']['right_move_down']['events'][0].update(kind='midi'))
    bad('invalid-listener','CONNECTION_METHOD',lambda d,f:d['scenes']['res://pong.tscn']['connections'][0].update(method='_ready'))
    bad('wrong-object-type','CONNECTION_TYPE',lambda d,f:f('add_parameter','name','area').update(type='int'))
    bad('without-random','MODULE_DISABLED',disable=('random',))
    bad('without-zones','MODULE_DISABLED',layout=read(LAYOUT),disable=('zones',))
    bad('without-tint','MODULE_DISABLED',disable=('tint',))
    for label,rect in [('negative',[-.5,0,.5,.5]),('oversize',[.75,0,.5,.5]),
                       ('nan',[0,0,float('nan'),.5]),('empty',[0,0,0,.5]),('overlap',[0,0,1,1])]:
        cfg=read(LAYOUT);cfg['zones'][0]['rect']=rect
        bad('layout-'+label,'TOUCH_LAYOUT',layout=cfg)

if __name__=='__main__':
    if not __debug__:raise SystemExit('Assertions required')
    scratch=HOME/'.work';scratch.mkdir(exist_ok=True)
    dest=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else scratch/'p4-export.json'
    if len(sys.argv)==1 and (dest.exists() or dest.with_name('p4-export-hosts').exists() or dest.with_name('p4-export-rates').exists()):
        from datetime import datetime
        dest=scratch/('p4-export-'+datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.json')
    with tempfile.TemporaryDirectory(dir=scratch,prefix='interaction-') as d:run(Path(d),dest)
