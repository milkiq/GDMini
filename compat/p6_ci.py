"""Exercise one frozen SDK, replay shipped games and recheck the evidence offline."""
from pathlib import Path
import argparse,datetime,os,re,shutil,subprocess,sys,time,xml.etree.ElementTree as ET
from suite import HOME,HERE,save,read,sha,toolcheck
from source import RECORDER,Unsupported
from cli import tree_hash
from p5_inputs import inputs
BASE=HERE/'p6'
sys.path.insert(0,str(BASE))
from evidence import need,golden,verify_official

PY=[sys.executable,'-B','-X','utf8']
CORE=('typescript','unit','boundaries','official','matrix','sdk','gestures','negative','editor','import_settings',
      'catalog','scene','domains','connections','paths','order','locale','regex','recording','messages','static','expression','node_arrays','canvas_layers','surface','shader','noise','draw','scripts','media','space')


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
    for case in ('catalog','scene','domains','connections','paths','order','locale','regex','recording','messages','static','expression','node_arrays','canvas_layers','surface','shader','noise','draw'):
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


def evidence(out,mode):
    import builds,hosts,web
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
    games=read(out/'scripts/summary.json')
    media=read(out/'media/report.json')
    space=read(out/'space/summary.json')
    need(games['status']=='pass' and not games['failed'] and
         (not mode['external'] or not games['not_run']),'script profile')
    need(media['status']=='pass' and media['native_window']==live and
         all(c['status']=='pass' for c in media['cases']),'incomplete media checks')
    expected_skips=[] if live else ['input','controls.framebuffer','view.framebuffer','lines.framebuffer','masks.framebuffer']
    if not mode['external']:expected_skips.append('camera.external_plugin')
    need(space['status']=='passed' and space['desktop']==live and space['skipped']==expected_skips,
         'incomplete spatial checks')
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


def run(out,live=False,samples=3,project=None,required=(),application=False):
    need(__debug__ and not os.getenv('PYTHONOPTIMIZE'),'assertions must be enabled')
    need(1<=samples<=50,'provide 1–50 samples per variant')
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
    def record(name,status,start,details='',skipped=()):
        seconds=round(time.monotonic()-start,3)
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
        failures=len(suite.findall('testcase/failure'))
        suite.set('tests',str(len(suite)))
        suite.set('failures',str(failures))
        ET.indent(suite)
        ET.ElementTree(suite).write(out/'junit.xml',encoding='utf8',xml_declaration=True)
        save(out/'receipts.json',sealed_files(out))
        save(out/'summary.json',dict(schema=1,phase='P6',sdk=sdk,inputs=fixture,mode=mode,jobs=jobs,passed=not failures,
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
        record('prerequisites',2,start,str(exc))
        return finish()
    for key,command,timeout in commands(out,live,samples,project,application):
        print('RUN',key,flush=True)
        log=out/(key+'.log')
        start=time.monotonic()
        # The editor plugin does not resolve a custom GDMINI_TOOLS on its own.
        child_env=dict(env,GDMINI_RECORDER=str(RECORDER)) if key=='editor' else env
        skipped=[]
        with log.open('wb') as stream:
            try:
                rc=subprocess.run(command,cwd=HOME,env=child_env,timeout=timeout,stdout=stream,stderr=subprocess.STDOUT).returncode
                if not rc:skipped=unverified(out,key)
            except (subprocess.TimeoutExpired,OSError,ValueError,KeyError,TypeError) as exc:
                stream.write(str(exc).encode('utf8'));rc=-1
        record(key,rc,start,log.read_text('utf8','replace')[-2000:] if rc else '',skipped)
        if key=='typescript':
            if rc:break
            sdk=tree_hash()[0]
    start=time.monotonic()
    try:
        need(list(jobs)==groups(mode) and all(job['passed'] for job in jobs.values()),'one or more test groups failed')
        need(tree_hash()[0]==sdk and fixture==inputs()['sha256'],'run mixed different SDK or test versions')
        result=evidence(out,mode)
        save(out/'verification.json',result)
        print('visual',result['visual'],'pressure',result['matrix']['pressure'],flush=True)
        record('evidence',0,start)
    except Exception:
        import traceback
        message=traceback.format_exc()
        (out/'evidence.log').write_text(message,'utf8')
        record('evidence',1,start,message)
    return finish()


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=HOME/'.work'/('p6-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')))
    p.add_argument('--live',action='store_true',help='also render using the pinned official graphical driver')
    p.add_argument('--samples',type=int,default=3,help='fresh local browser profiles per timing variant')
    p.add_argument('--project',type=Path,help='optional additional plugin contracts from a trusted project')
    p.add_argument('--application',action='store_true',help='also run the private application acceptance profile in tests/application')
    p.add_argument('--require-sdk',action='append',choices=['douyin','taptap'],default=[])
    p.add_argument('--recheck',action='store_true',help='verify a completed --out folder without launching any game')
    args=p.parse_args()
    if args.recheck:recheck(args.out.resolve(),args.require_sdk)
    else:sys.exit(run(args.out.resolve(),args.live,args.samples,args.project.resolve() if args.project else None,args.require_sdk,args.application))
