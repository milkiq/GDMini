"""Exercise one frozen SDK, replay shipped games and recheck the evidence offline."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor,as_completed
from tempfile import TemporaryDirectory
import argparse,datetime,os,re,shutil,subprocess,sys,time,xml.etree.ElementTree as ET
from suite import HOME,HERE,save,read,sha,toolcheck
from source import RECORDER,Unsupported
from cli import tree_hash
from p5_inputs import inputs
BASE=HERE/'p6'
sys.path.insert(0,str(BASE))
sys.path.append(str(HOME/'tests'))
from evidence import need,golden,verify_official

PY=[sys.executable,'-B','-X','utf8']
CONTRACTS=('catalog','scene','domains','connections','paths','order','locale','regex','recording','messages',
           'static','expression','node_arrays','canvas_layers','surface','shader','noise','draw')
CORE=('typescript','unit','boundaries','official','matrix','sdk','gestures','negative','editor','import_settings',
      *CONTRACTS,'scripts','media','space')


def groups(mode):
    return list(CORE)+(['application'] if mode.get('application') else [])


def prerequisites(env,project,required):
    problems=[]
    node=shutil.which('node')
    if not node or not all((HOME/'node_modules'/path).is_file() for path in
            ('typescript/lib/tsc.js','esbuild/package.json','planck/dist/planck.mjs','@dimforge/rapier2d/dist/rapier2d.mjs')):
        problems.append('Install Node.js and run npm ci in the repository root.')
    if node and subprocess.run([node,'-e','require.resolve(process.env.PW_CORE)'],cwd=HOME,
                               env=env,capture_output=True,timeout=30).returncode:
        problems.append('Run npm ci --prefix compat --ignore-scripts or set PW_CORE to playwright-core.')
    if not shutil.which(env.get('CHROME','C:/Program Files/Google/Chrome/Application/chrome.exe')):
        problems.append('Install Chrome and set CHROME to its executable.')
    if not shutil.which('ffmpeg'):
        problems.append('Install FFmpeg with libmp3lame and put ffmpeg on PATH.')
    try:toolcheck()
    except Unsupported as exc:
        problems.append(f'{exc}. Run npm run setup:godot and python -B -X utf8 tests/ci_recorder.py '
                        'with GDMINI_RECORDER_ZIP set to a matching ZIP (see compat/README.md).')
    if project and not (project/'project.godot').is_file():
        problems.append('Point --project to a trusted directory containing project.godot.')
    for name in required:
        key={'douyin':'GDMINI_RSPUCK','taptap':'GDMINI_TAPTAP'}[name]
        if not Path(env.get(key,'')).is_file():problems.append(f'Set {key} to the requested {name} tool.')
    try:golden()
    except ImportError as exc:problems.append(str(exc))
    except (OSError,AssertionError,ValueError) as exc:
        problems.append(f'P6 reference: {exc}. Check the locked compat/p6 and examples/island-hop files in this checkout.')
    if problems:raise ValueError('\n'.join(problems))


def commands(out,live,samples,project=None,application=False):
    matrix=out/'matrix'
    args=[] if live else ['--no-visual']
    yield 'typescript',['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json'],120
    yield 'unit',['node','tests/unit.mjs','--p6'],180
    yield 'boundaries',['node','tests/boundaries.mjs',out/'boundaries.json'],120
    yield 'official',PY+[BASE/'native.py',out/'official',*([] if live else ['--headless'])],400
    yield 'matrix',PY+[BASE/'builds.py',matrix],1200
    yield 'sdk',PY+[BASE/'hosts.py',matrix,out/'sdk'],400
    yield 'gestures',PY+[BASE/'web.py',matrix,out/'web',str(samples)],1200+samples*140
    yield 'negative',PY+[BASE/'guards.py',matrix,out/'web',out/'guards.json'],180
    yield 'editor',PY+['tests/p6_editor.py',out/'editor'],960
    yield 'import_settings',PY+['tests/p6_import_settings.py',out/'import_settings'],300
    for case in CONTRACTS:
        yield case,PY+['tests/p6_'+case+'.py',out/case,*(args if case in ('canvas_layers','surface','shader','draw') else [])],600
    yield 'scripts',PY+['tests/p6_scripts.py',out/'scripts',*(['--project',project] if project else [])],3600
    yield 'media',PY+['tests/p6_media.py',out/'media',*(['--native-window'] if live else [])],3600
    yield 'space',PY+['tests/p6_space_ci.py',out/'space',*(['--desktop'] if live else []),
                      *(['--project',project] if project else [])],3600
    if application:yield 'application',PY+[BASE/'application.py',out/'application','--project',project],2400


def unverified(out,name):
    if name=='sdk':
        return [k for k,v in read(out/'sdk/review.json').items() if v is None]
    if name=='scripts':
        return [k for k,v in read(out/'scripts/summary.json')['cases'].items() if v['status']=='not_run']
    if name=='space':return read(out/'space/summary.json')['skipped']
    return []


def check_reports(out):
    # The other groups are read and cross-checked in evidence(). These small
    # suites compare their own results and must also leave a readable report.
    need(read(out/'boundaries.json')['status']=='passed','boundary report')
    need(read(out/'import_settings/summary.json')['status']=='pass','import settings report')
    files={'catalog':'js','connections':'warnings','recording':'accessors','canvas_layers':'trace'}
    for name in CONTRACTS:
        need(read(out/name/(files.get(name,'actual')+'.json')),('missing contract evidence',name))


def check_suites(out,live,external):
    import p6_scripts,p6_media,p6_space_ci
    games=read(out/'scripts/summary.json')
    media=read(out/'media/report.json')
    space=read(out/'space/summary.json')
    expected=['script_runtime',*p6_scripts.CASES,*p6_scripts.EXTERNAL]
    skipped=[] if external else list(p6_scripts.EXTERNAL)
    junit=ET.parse(out/'scripts/junit.xml')
    need(games['status']=='pass' and not games['failed'] and games['not_run']==len(skipped)
         and list(games['cases'])==expected and [c.get('name') for c in junit.findall('testcase')]==expected
         and not junit.findall('testcase/failure'),'incomplete script profile')
    for name in expected:
        status='not_run' if name in skipped else 'pass'
        need(games['cases'][name]['status']==status,('script status',name))
        if name!='script_runtime' and name not in skipped:
            need(read(out/'scripts'/name/'summary.json')['status']=='pass',('script evidence',name))
    need(media['status']=='pass' and media['native_window']==live and
         [c['name'] for c in media['cases']]==[k for k,_ in p6_media.commands(out/'media',live)] and
         all(c['status']=='pass' for c in media['cases']),'incomplete media checks')
    expected_skips=[] if live else ['input','controls.framebuffer','view.framebuffer','lines.framebuffer','masks.framebuffer']
    if not external:expected_skips.append('camera.external_plugin')
    spatial=[k for k,_ in p6_space_ci.commands(live,external)]
    need(space['status']=='passed' and space['desktop']==live and space['skipped']==expected_skips and
         list(space['cases'])==['host',*spatial] and all(c['status']=='passed' for c in space['cases'].values()),
         'incomplete spatial checks')
    for name in spatial:
        need(read(out/'space'/name/'summary.json')['status']=='passed',('spatial evidence',name))
    return games,media,space


def evidence(out,mode):
    import builds,hosts,web
    check_reports(out)
    ref=golden()
    live,samples=mode['live'],mode['samples']
    native=verify_official(out/'official',live)
    need(read(out/'official/verification.json')==native,'stock evidence changed')
    matrix=builds.recheck(out/'matrix')
    need(matrix==read(out/'matrix/compare.json'),'matrix report changed')
    sdk=hosts.review(out/'matrix',out/'sdk')
    need(sdk==read(out/'sdk/review.json'),'SDK report changed')
    for k in mode['required_sdks']:
        need(sdk.get(k) is not None,('missing requested SDK',k))
    captures=web.review(out/'matrix',out/'web',samples)
    need(captures==read(out/'web/web.json'),'browser evidence changed')
    expected_controls=read(out/'guards.json')
    need(len(set(expected_controls))==13,'incomplete red controls')
    editor=read(out/'editor/editor.json')
    need(editor['zip']==sha((out/'editor/cli.zip').read_bytes()) and len(editor['checks'])==6,'editor mismatch')
    need(editor['policy']==builds.RULES,'editor package policy changed')
    games,media,space=check_suites(out,live,mode['external'])
    checks=captures['checks']
    picture_count=sum(len(r['images']) for r in checks.values())
    need(picture_count==13*len(ref['events']),'incomplete image matrix')
    external=None
    if mode.get('application'):
        import application
        need(mode['external'] and live,'application acceptance requires the trusted project and graphical reference')
        external=application.review(out/'application',mode['required_sdks'])
        need(external==read(out/'application/acceptance.json'),'inconsistent application acceptance')
    return dict(reference=dict(official=ref['godot'],events=native['events'],images=len(native['images'])),
                editor=editor['zip'],matrix=matrix,sdks=sdk,negative=expected_controls,application=external,
                visual=dict(jobs=len(checks),golden_pairs=picture_count,
                    failure_pairs=sum(bool(r['io']['faults']) for r in checks.values()),
                    max_channel=max(im['max_channel'] for r in checks.values() for im in r['images'].values()),
                    playfield_max=max(im['playfield_max'] for r in checks.values() for im in r['images'].values())),
                timings=captures['median'],script_cases={k:v['status'] for k,v in games['cases'].items()},
                media_cases=[v['name'] for v in media['cases']],space_cases=list(space['cases']))


def sealed_files(out):
    # Record the files actually used in a decision, including asset bytes,
    # independent of filenames in a mutable summary. Logs aid diagnosis only.
    result={}
    for path in sorted(out.rglob('*')):
        key=path.relative_to(out).as_posix()
        if not path.is_file() or key in ('summary.json','receipts.json') or path.suffix in ('.txt','.log'):continue
        if '.godot' in path.parts or '__pycache__' in path.parts:continue
        result[key]=sha(path.read_bytes())
    return result


def recheck(out,required=()):
    data=read(out/'summary.json')
    need(data['passed'] is True and data['schema']==1 and data['phase']=='P6','not a complete P6 run')
    need(list(data['jobs'])==groups(data['mode'])+['evidence'] and all(job['passed'] for job in data['jobs'].values()),'incomplete P6 jobs')
    need(not data['not_run'] and all(job.get('not_run',[])==unverified(out,name)
         for name,job in data['jobs'].items()),'inconsistent P6 skips')
    need(data['sdk']==tree_hash()[0] and data['inputs']==inputs()['sha256'],'code or fixtures changed')
    hashes=sealed_files(out)
    need(hashes==read(out/'receipts.json') and sha((out/'receipts.json').read_bytes())==data['receipts'],'changed files')
    report=evidence(out,data['mode'])
    for name in required:need(report['sdks'].get(name) is not None,('missing SDK',name))
    need(report==read(out/'verification.json'),'inconsistent P6 evidence')
    need(len(ET.parse(out/'junit.xml').findall('testcase'))==len(data['jobs']),'incomplete JUnit')
    print('P6 rechecked',len(hashes),'files',report['visual'],flush=True)


def execute(task,out,env):
    key,command,timeout=task
    print('RUN',key,flush=True)
    log=out/(key+'.log')
    start=time.monotonic()
    skipped=[]
    with log.open('wb') as stream:
        try:
            # Keep scanner and media paths short on Windows. Never change the
            # parent environment while another group is starting a subprocess.
            with TemporaryDirectory(dir=env.get('GDMINI_TEMP') or HOME/'.work',prefix='p') as tmp:
                child=dict(env,GDMINI_TEMP=tmp)
                if key=='editor':child['GDMINI_RECORDER']=str(RECORDER)
                rc=subprocess.run(command,cwd=HOME,env=child,timeout=timeout,stdout=stream,stderr=subprocess.STDOUT).returncode
            if not rc:skipped=unverified(out,key)
        except (subprocess.TimeoutExpired,OSError,ValueError,KeyError,TypeError) as exc:
            stream.write(str(exc).encode('utf8'));rc=-1
    return key,rc,time.monotonic()-start,log.read_text('utf8','replace')[-2000:] if rc else '',skipped


def schedule(tasks,workers,out,env):
    if workers==1:
        for task in tasks:yield execute(task,out,env)
        return
    # The SDK checks consume matrix. Browser timings should have the runner
    # to themselves, and negative controls read both matrix and web evidence.
    tail={'sdk','gestures','negative'}
    priority=('scripts','media','space','editor','matrix')
    independent=[task for task in tasks if task[0] not in tail]
    independent.sort(key=lambda t:priority.index(t[0]) if t[0] in priority else len(priority))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        pending=[pool.submit(execute,task,out,env) for task in independent]
        for done in as_completed(pending):yield done.result()
    for task in tasks:
        if task[0] in tail:yield execute(task,out,env)


def run(out,live=False,samples=3,project=None,required=(),application=False,workers=1,built_sdk=None):
    need(__debug__ and not os.getenv('PYTHONOPTIMIZE'),'assertions must be enabled')
    need(1<=samples<=50,'provide 1–50 samples per variant')
    need(1<=workers<=4 and (workers==1 or not (live or project)),'parallel jobs require the headless, built-in fixtures')
    if project:need(not out.is_relative_to(project),'choose a build folder outside the application')
    out.mkdir(parents=True,exist_ok=False)
    (HOME/'.work').mkdir(exist_ok=True)
    need(not application or (live and project),'--application requires --live and --project')
    mode=dict(live=live,samples=samples,external=bool(project),application=application,required_sdks=sorted(set(required)))
    env=dict(os.environ,CI='true',PYTHONUTF8='1')
    env.setdefault('PW_CORE',str(HERE/'node_modules/playwright-core'))
    suite=ET.Element('testsuite',name='gdmini.p6')
    jobs={}
    sdk=fixture=None
    started=time.monotonic()
    def record(name,status,seconds,details='',skipped=()):
        seconds=round(seconds,3)
        ok=status==0
        jobs[name]=dict(passed=ok,exit=status,seconds=seconds)
        entry=ET.SubElement(suite,'testcase',classname='gdmini.p6',name=name,time=str(seconds))
        if not ok:
            tail=re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]','',details[-2000:])
            ET.SubElement(entry,'failure',message='See '+name+'.log').text=tail
            print('FAIL',name,details if name=='prerequisites' else tail[-650:],flush=True)
        else:print('PASS','sdk inventory' if name=='sdk' else name,seconds,flush=True)
        if skipped:
            jobs[name]['not_run']=skipped
            note=f'SKIP {name} (not verified): '+', '.join(skipped)
            ET.SubElement(entry,'system-out').text=note
            print(note,flush=True)
        save(out/'progress.json',jobs)
    def finish():
        elapsed=round(time.monotonic()-started,3)
        suite.set('time',str(elapsed))
        failures=len(suite.findall('testcase/failure'))
        suite.set('tests',str(len(suite)))
        suite.set('failures',str(failures))
        ET.indent(suite)
        ET.ElementTree(suite).write(out/'junit.xml',encoding='utf8',xml_declaration=True)
        save(out/'receipts.json',sealed_files(out))
        save(out/'summary.json',dict(schema=1,phase='P6',sdk=sdk,inputs=fixture,mode=mode,jobs=jobs,passed=not failures,
                                    workers=workers,seconds=elapsed,
                                    not_run=[k for k in groups(mode)+['evidence'] if k not in jobs],
                                    receipts=sha((out/'receipts.json').read_bytes())))
        if not failures:recheck(out)
        return int(bool(failures))
    start=time.monotonic()
    try:
        fixture=inputs()['sha256']
        prerequisites(env,project,required)
    except (ValueError,OSError,subprocess.TimeoutExpired) as exc:
        (out/'prerequisites.log').write_text(str(exc),'utf8')
        record('prerequisites',2,time.monotonic()-start,str(exc))
        return finish()
    compile_task,*tasks=commands(out,live,samples,project,application)
    need(compile_task[0]=='typescript','P6 requires a compiled SDK before scheduling')
    if built_sdk is None:
        record(*execute(compile_task,out,env))
        if not jobs['typescript']['passed']:return finish()
        sdk=tree_hash()[0]
    else:
        # The release workflow compiled before exercising the actual ZIPs.
        start=time.monotonic()
        sdk=tree_hash()[0]
        message=f'Expected packaged SDK {built_sdk}, found {sdk}'
        (out/'typescript.log').write_text(message,'utf8')
        record('typescript',int(sdk!=built_sdk),time.monotonic()-start,message)
        if sdk!=built_sdk:return finish()
    for result in schedule(tasks,workers,out,env):record(*result)
    # Keep the offline verifier, reports and JUnit order independent of timing.
    order=['typescript',*(task[0] for task in tasks)]
    jobs={key:jobs[key] for key in order if key in jobs}
    suite[:]=sorted(suite,key=lambda case:order.index(case.get('name')))
    start=time.monotonic()
    try:
        need(list(jobs)==groups(mode) and all(job['passed'] for job in jobs.values()),'one or more test groups failed')
        need(tree_hash()[0]==sdk and fixture==inputs()['sha256'],'run mixed different SDK or test versions')
        result=evidence(out,mode)
        save(out/'verification.json',result)
        print('visual',result['visual'],'pressure',result['matrix']['pressure'],flush=True)
        record('evidence',0,time.monotonic()-start)
    except Exception:
        import traceback
        message=traceback.format_exc()
        (out/'evidence.log').write_text(message,'utf8')
        record('evidence',1,time.monotonic()-start,message)
    return finish()


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=HOME/'.work'/('p6-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
    p.add_argument('--jobs',type=int,choices=range(1,5),default=1,help='concurrent groups for the built-in headless profile')
    p.add_argument('--built-sdk',help='verify the digest of the SDK already compiled and packaged in this release job')
    p.add_argument('--live',action='store_true',help='also render using the pinned official graphical driver')
    p.add_argument('--samples',type=int,default=3,help='fresh local browser profiles per timing variant')
    p.add_argument('--project',type=Path,help='optional additional plugin contracts from a trusted project')
    p.add_argument('--application',action='store_true',help='also run the private application acceptance profile in tests/application')
    p.add_argument('--require-sdk',action='append',choices=['douyin','taptap'],default=[])
    p.add_argument('--recheck',action='store_true',help='verify a completed --out folder without launching any game')
    args=p.parse_args()
    if args.recheck:recheck(args.out.resolve(),args.require_sdk)
    else:sys.exit(run(args.out.resolve(),args.live,args.samples,args.project.resolve() if args.project else None,args.require_sdk,args.application,args.jobs,args.built_sdk))
