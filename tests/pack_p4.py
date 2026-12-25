"""Build an offline review archive from a complete, passing local P4 run.
The original 0.1 artifacts and the external Godot toolchain remain separate.
"""
import json, os, shutil, sys, tempfile, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from pack_p1 import Links, write_archive
from deliver import HOME, TOOLS, ALLOW, ROOT, files, sha, read, require, run, check_links

ARCHIVE=HOME/'GDMini-4.8-P4.zip'
PROOF=HOME/'records/p4'
CI=PROOF/'ci'
REPORT=CI/'compat'


def inspect_evidence():
    pins=read(PROOF/'sdk.json')
    status=read(CI/'summary.json')
    report=read(REPORT/'summary.json')
    cases=report['cases']
    gates=ET.parse(CI/'junit.xml').getroot()
    require(status['passed'] and status['live_reference'] and all(
        job['passed'] for job in status['jobs'].values()),'unfinished CI')
    require(report['passed'] and report['command']=='verify' and cases and
            all(r['passed'] and all(r[k]['passed'] for k in ('compatibility','reference','regression'))
                for r in cases.values()),'missing differential results')
    require(report['sdk']==pins['frozen']==read(CI/'export/verification.json')['sdk']
            ==read(PROOF/'extension/extension.json')['baseline'],'evidence for a different SDK')
    require(report['baseline']==read(HOME/'compat/baseline.lock.json')['digest'],'wrong baseline')
    positive=read(PROOF/'session-positive/result.json')
    negative=read(PROOF/'session-delayed/result.json')
    require(positive['passed'] and positive==cases['passage.vary']['compatibility'] and
            not negative['passed'] and negative['first']=='contact' and
            negative['errors']==cases['passage.fps60']['injection']['errors'] and
            [e['kind'] for e in negative['errors']]==['state.x','image'],'session controls')
    failures=gates.findall('.//failure')+gates.findall('.//error')
    n=len(status['jobs'])+len(cases)*3+sum('injection' in v for v in cases.values())
    require(not failures and int(gates.get('tests'))==len(gates.findall('.//testcase'))==n,'JUnit is incomplete')
    independent=read(PROOF/'locked-replay.json')
    require(independent['passed'] and independent['live_and_locked_results_identical']
            and independent['sdk']==pins['frozen'] and independent['baseline']==report['baseline']
            and independent['summary_sha256']==sha((REPORT/'summary.json').read_bytes())
            and independent['browser_builds']=={k:read(REPORT/'data'/k/'build.json')['archive'] for k in cases},
            'independent replay does not match the official run')
    from p4_review import compose
    review=read(PROOF/'viewer.json')
    require(review['passed'] and review['views']==185 and review['profiles']==13 and not review['networkRequests']
            and review['sha256']==sha((PROOF/'review.html').read_bytes())==
            sha(compose(REPORT,CI,PROOF/'holdout').encode()),'mismatched review')
    general=read(PROOF/'general.json')
    require(general['passed'] and general['sdk']==pins['frozen'] and len(general['cases'])==5 and
            all(r['match'] and r['generated']==r['official']==r['expected'] for r in general['cases'].values()),
            'independent project variations')
    lib=read(PROOF/'library.json')
    require(sha((HOME/'artifacts/library'/lib['package']).read_bytes())==lib['sha256'] and
            lib.get('typescript_areas') and not lib['runtime_dependencies'],'invalid npm package')
    comparison=read(PROOF/'history.json')
    require(not comparison['different'] and comparison['candidate']==report['baseline']
            and comparison['sdk']==pins['frozen'],'P3 behavior changed')
    old=HOME/'compat/golden'/comparison['previous']
    previous=read(old/'index.json')
    current=read(HOME/'compat/golden'/report['baseline']/'index.json')
    require(len(previous['files'])==comparison['identical_files'] and all(
        current['files'].get(k)==h==sha((old/k).read_bytes()) for k,h in previous['files'].items()),
        'P3 archived evidence changed')
    projects=read(CI/'projects.json')
    require(projects['status']=='passed' and projects['sdk']==pins['frozen'] and
            len(projects['blocked'])>=6 and len(projects['mutations'])>=14 and
            projects['editor']['same_as_cli'],'project checks incomplete')
    from p3_surface import check_images
    display=read(CI/'display.json')
    require(display['resize']==check_images(CI/'display-resize'),'invalid resized images')
    require(display['status']=='passed' and display['sdk']==pins['frozen'] and
            len(display['blocked'])>=12 and len(display['mutations'])>=9 and display['editor']['same_as_cli'] and
            display['runtime']['perGameCamera'] and display['runtime']['guiClip'] and
            display['runtime']['douyinStub']['pauseResume'],'incomplete display gates')
    from p4_windows import verify
    from p4_export import verify_source
    interaction=read(CI/'interaction.json')
    require(interaction['status']=='passed' and interaction['sdk']==pins['frozen'] and
            interaction['upstream']==verify_source() and interaction['surfaces']==verify(CI/'interaction-hosts') and
            interaction['editor']['same_as_cli'] and len(interaction['blocked'])>=7 and
            len(interaction['mutations'])>=17 and len(interaction['builds'])>=12 and
            all(interaction['runtime'][k] for k in ('isolatedGames','guardedReceivers','signedAxis')),
            'incomplete interaction checks')
    from p4_rates import verify as rates
    require(interaction['rates']==rates(CI/'interaction-rates',pins['frozen']) and
            all(r['archive']==read(REPORT/'data/pong/build.json')['archive'] for r in
                interaction['rates']['configurations'].values()),'additional controlled-rate replay changed')
    oracle=interaction['oracle']
    require(oracle['passed'] and oracle['pairs']==256 and oracle['shifts']==8 and oracle['overlapChecks']==2304 and
            oracle['edges']>100 and oracle['randomSamples']==28672 and oracle['strengthChecks']==276 and
            oracle['version']==current['contract']['godot'],'native API comparison missing')
    require(len(cases)>=59 and len(status['jobs'])==11 and report['coverage']['associated']==report['coverage']['declared']
            and report['coverage']['satisfied']==report['coverage']['required'],'incomplete P4 coverage')
    examples=read(PROOF/'examples.json')
    expected={'yard':3,'original':3,'zones':2,'seeded':2,'passage':3,'analog':1,'filters':1,'rotor':1}
    require({k:len(v) for k,v in examples['examples'].items()}==expected and
            examples['sdk']==pins['frozen'],'wrong version or missing P4 example')
    play=read(PROOF/'play.json')
    require(play['archives']=={case+'-'+target:examples['examples'][case][target]['archive']
            for case,targets in [('original',['browser']),('zones',['browser']),('yard',['browser','module','douyin'])]
            for target in targets} and play['browser']['protocol']=='file' and play['browser']['networkRequests']==0 and
            play['browser']['restarts']>=2 and play['browser']['solved']>=2 and play['browser']['keyboard'] and
            play['browser']['drag'] and play['browser']['ignoredInFlight'] and play['module']['games']>=12 and
            play['douyin']['restarts']>=5 and play['douyin']['stub'] and not play['douyin']['dom'] and
            all(play[k]['passed'] for k in ('browser','module','douyin')),'distributed file checks')
    for case,targets in examples['examples'].items():
        for target,spec in targets.items():
            folder=HOME/'artifacts/p4'/case/target
            require(sha((folder/'export.zip').read_bytes())==spec['archive'] and
                    (folder/'export.zip').stat().st_size==spec['bytes'],folder)
            with zipfile.ZipFile(folder/'export.zip') as payload:
                require(len(payload.namelist())==len(spec['files']) and
                        {k:sha(payload.read(k)) for k in payload.namelist()}==
                        {k:v['sha256'] for k,v in spec['files'].items()},'packaged files differ')
            require(sha((folder/'report/generated.mjs').read_bytes())==spec['generated']
                    and sha((folder/'report/linked.json').read_bytes())==spec['linked'],folder)
            if target=='browser' and case in ('yard','seeded','passage'):
                keys={'yard':['yard'],'seeded':['pong','miss'],'passage':[k for k in cases if k.startswith('passage.')]}
                sample=PROOF/'holdout' if case=='yard' else REPORT/'data'
                for key in keys[case]:
                    require(read(sample/key/'build.json')['archive']==spec['archive'],key)
            key=case if target=='module' else case+'-'+target
            if key in interaction['builds']:
                entry=interaction['builds'][key]
                require((entry['archive'],entry['generated'],entry['ir'])==
                        (spec['archive'],spec['generated'],spec['linked']),key)
            elif case!='yard' and (case,target) not in (('passage','browser'),('passage','douyin'),('seeded','browser')):
                raise ValueError('missing build '+key)
            require({p.relative_to(folder/'payload').as_posix():sha(p.read_bytes()) for p in files(folder/'payload')}
                    =={k:v['sha256'] for k,v in spec['files'].items()},'payload changed')
    extra=read(PROOF/'holdout/holdout.json')
    require(extra['passed'] and extra['sdk']==pins['frozen'] and
            extra['case_sha256']==sha((HOME/'holdout/p4-case.json').read_bytes()) and
            extra['sources']=={p.relative_to(HOME/'holdout/p4').as_posix():sha(p.read_bytes())
                                 for p in files(HOME/'holdout/p4')},'holdout input drift')
    tools=read(PROOF/'tools.json')
    require(sha((HOME/tools['archive']).read_bytes())==tools['sha256']==independent['tools_sha256'],'toolchain mismatch')
    return pins,report,n


def display_summary(report):
    cases=report['cases']
    added=read(PROOF/'history.json')['added_cases']
    exact=[m for name in added for m in cases[name]['compatibility']['metrics'].values()]
    require(all('anchors' in cases[k]['compatibility'] for k in added if k not in ('filters','rotor','analog')) and
            all(m['over_one']==0 and not m['reasons'] for m in exact),'P4 pixel or event regression')
    tracks=[cases[k]['compatibility']['tracks']['token']['actual'] for k in added if k.startswith('passage.')]
    rally=[m for k in ('pong','miss') for m in cases[k]['compatibility']['metrics'].values()]
    require(len(rally)>=54 and all(not m['peak'] for m in rally) and len(tracks)==4 and
            all(t['max_px']==0 for t in tracks),'P4 reference or visual-state drift')
    injections=[k for k,r in cases.items() if 'injection' in r]
    offset=cases['passage.fast']['injection']['errors']
    require(len(injections)>=11 and all(cases[k]['injection']['passed'] for k in injections) and
            len(offset)==1 and offset[0]['kind']=='visual-state' and offset[0]['offset_px']==1,'fault coverage')
    interaction=read(CI/'interaction.json')
    extra=interaction['rates']['configurations']
    unique60=sum(len(set((v['reference'],v['actual']) for event,v in cases[k]['compatibility']['anchors'].items()
                         if event in cases[k]['compatibility']['metrics'])) for k in ('pong','miss'))
    require(unique60==50 and sum(v['distinct_pairs'] for v in extra.values())==93,'different image coverage')
    return dict(profiles=len(cases),event_profiles=sum('anchors' in c['compatibility'] for c in cases.values()),
                images=sum(len(c['compatibility']['metrics']) for c in cases.values()),injections=injections,
                p4_profiles=len(added),p4_images=len(exact),rally_images=len(rally),
                all_rates_rally_images=len(rally)+sum(v['images'] for v in extra.values()),
                all_rates_distinct_pairs=unique60+sum(v['distinct_pairs'] for v in extra.values()),
                independent_projects=len(read(PROOF/'general.json')['cases']),
                direct_api=interaction['oracle'],viewer=read(PROOF/'viewer.json'),
                visible_samples=sum(t['samples'] for t in tracks),max_alignment_error_px=max(t['max_px'] for t in tracks),
                max_channel_delta=max(m['peak'] for m in exact),
                independent_scene_images=len(read(PROOF/'holdout/holdout.json')['compatibility']['metrics']))


def collect(report):
    names={}
    generations={report['baseline'],read(HOME/'records/p1/baseline.lock.json')['digest'],
                 read(HOME/'records/p2/baseline.lock.json')['digest'],read(HOME/'records/p3/baseline.lock.json')['digest']}
    for scope in ALLOW+('compat','artifacts/p2','artifacts/p3','artifacts/p4'):
        for p in files(HOME/scope):
            name=p.relative_to(HOME).as_posix()
            if name.startswith('compat/golden/') and name.split('/')[2] not in generations:
                continue
            require(p.suffix.lower() not in {'.key','.pem','.pfx','.token'} and not p.name.startswith('.env'),name)
            names[name]=p
    links=check_links(names)
    from urllib.parse import urlsplit, unquote
    import re, posixpath
    for name in ['design/p2.md','design/p3.md','design/p4.md','compat/README.md','design/verification-roadmap.md']:
        for item in re.findall(r'\]\(([^)\s]+)\)',names[name].read_text('utf8')):
            ref=urlsplit(item)
            if ref.scheme or not ref.path:continue
            target=posixpath.normpath(posixpath.join(posixpath.dirname(name),unquote(ref.path)))
            require(target in names or any(n.startswith(target+'/') for n in names),(name,item))
            links+=1
    reader=Links('records/p4/ci/compat',names)
    reader.feed((REPORT/'index.html').read_text('utf8'))
    require(reader.count>0,'empty report')
    return names,links+reader.count


def check_copy(draft,root,pins):
    with zipfile.ZipFile(draft,'r') as archive:
        archive.extractall(root)
    wd=root/'GDMini'
    for name in ('node_modules','compat/node_modules','.local'):
        require(not (wd/name).exists(),'Unexpected '+name)
    env=dict(os.environ,GDMINI_TOOLS=str(TOOLS),PYTHONUTF8='1',NODE_PATH='',NODE_OPTIONS='',PYTHONPATH='')
    npm=shutil.which('npm.cmd') or shutil.which('npm')
    py=[sys.executable,'-X','utf8']
    for folder,cache in ((wd,'npm-cache'),(wd/'compat','compat-npm')):
        run([npm,'ci','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',str(TOOLS/cache)],folder,env)
    # Restore from TypeScript in an empty dist *inside the new copy*.
    for name in pins['files']:
        if name.startswith('dist/'):
            p=wd/name
            require(p.resolve().is_relative_to(wd/'dist'),name)
            p.unlink()
    run([npm,'run','build'],wd,env)
    for name,digest in pins['files'].items():
        require(sha((wd/name).read_bytes())==digest,name)
    run(['node','--test','tests/engine.test.mjs','tests/p1.test.mjs','tests/p2.test.mjs','tests/p3.test.mjs','tests/p4.test.mjs'],wd,env)
    run(['node','tests/boundaries.mjs',root/'boundary.json'],wd,env)
    run(py+['compat/test_guards.py'],wd,env)
    run(py+['tests/p4_general.py',root/'general.json'],wd,env)
    require(read(root/'general.json')==read(wd/'records/p4/general.json'),'different generated project behavior')
    run(py+['tests/p4_oracle.py',root/'oracle.json'],wd,env)
    require(read(root/'oracle.json')==read(wd/'records/p4/ci/interaction.json')['oracle'],'different oracle results')
    run(py+['compat/run.py','audit'],wd,env)
    run(py+['tests/p3_surface.py','records/p4/ci/display-resize'],wd,env)
    run(py+['compat/recheck.py','records/p4/ci/compat'],wd,env)
    run(py+['tests/p4_rates.py','--recheck','records/p4/ci/interaction-rates',root/'rates.json'],wd,env)
    require(read(root/'rates.json')==read(wd/'records/p4/ci/interaction.json')['rates'],'different event evidence')
    print('PASS clean offline rebuild, locked evidence, resize and guard tests',flush=True)
    run(py+['tests/p4_holdout.py','--recheck','records/p4/holdout'],wd,env)
    run(py+['compat/run.py','session','--case','passage.vary','--actual',
            'records/p4/ci/compat/data/passage.vary/js','--out',root/'session'],wd,env)
    run(py+['tests/p4_review.py',root/'review.html'],wd,env)
    run(['node','compat/review.cjs',root/'review.html',root/'viewer.json'],wd,env)
    require(read(root/'viewer.json')==read(wd/'records/p4/viewer.json'),'different event inspector')
    run(['node','compat/yard.cjs','artifacts/p4',root/'play.json'],wd,env)
    require(read(root/'play.json')['archives']==read(wd/'records/p4/play.json')['archives'],'play changed')
    exports={}
    # Rebuild different project types using the archived SDK only.
    for case,name in [('pong','pong'),('rotor','rotor'),('filters','filters'),('passage.fps60','passage'),('analog','analog')]:
        work=root/case
        project='compat/fixtures/godot-demo-projects/2d/pong' if case=='pong' else 'compat/cases/'+name+'/project'
        before=read(wd/'records/p4/ci/compat/data'/case/'build.json')
        options=['--seed','101'] if case=='pong' else []
        run(py+['build/cli.py',project,'--target','browser','--out',work,*options],wd,env)
        receipt=read(work/'report/result.json')
        digest=sha((work/'export.zip').read_bytes())
        require(receipt['toolchain']==pins['frozen'] and digest==before['archive']==receipt['archive'],case)
        exports[case]=digest
        print('MATCH browser ZIP',case,digest[:12],flush=True)
    return exports


def check_install(draft,base):
    """Exercise the user installation with no inherited tool paths or npm install."""
    wd=base/'GDMini'
    tools=HOME/read(PROOF/'tools.json')['archive']
    with zipfile.ZipFile(draft) as sdk,zipfile.ZipFile(tools) as binaries:
        require(not set(sdk.namelist())&set(binaries.namelist()),'overlapping installations')
        for z in (sdk,binaries):
            require(all((base/name).resolve().is_relative_to(wd) for name in z.namelist()),'external entry')
            z.extractall(base)
    for name in ('SHA256SUMS','TOOL-SHA256SUMS'):
        for line in (wd/name).read_text('utf8').splitlines():
            expected,rel=line.split('  ',1)
            require((wd/rel).resolve().is_relative_to(wd) and sha((wd/rel).read_bytes())==expected,rel)
    env={k:v for k,v in os.environ.items() if k not in ('PYTHONPATH','NODE_PATH','NODE_OPTIONS','PW_CORE')
         and not k.startswith('GDMINI_')}
    env['PYTHONUTF8']='1'
    out=base/'fresh.zip'
    run([sys.executable,'-X','utf8','build/cli.py','compat/fixtures/godot-demo-projects/2d/pong',
         '--touch-layout','examples/dual-paddles.json','--target','douyin','--zip',out],wd,env)
    digest=sha(out.read_bytes())
    require(digest==sha((wd/'artifacts/p4/zones/douyin/export.zip').read_bytes()),'non-reproducible Douyin ZIP')
    combined=base/'yard.zip'
    run([sys.executable,'-X','utf8','build/cli.py','holdout/p4','--target','douyin','--zip',combined],wd,env)
    yard=sha(combined.read_bytes())
    require(yard==sha((wd/'artifacts/p4/yard/douyin/export.zip').read_bytes()),'different Pulse Yard ZIP')
    print('PASS extracted SDK + Windows tools including Pulse Yard, no dependency installation',flush=True)
    return dict(sums_verified=True,overlaps=0,npm_install=False,project='zones',target='douyin',archive=digest,
                yard_archive=yard)


def main():
    pins,report,n=inspect_evidence()
    metrics=display_summary(report)
    src,links=collect(report)
    hashes={name:sha(src[name].read_bytes()) for name in sorted(src)}
    for name,digest in pins['files'].items():require(hashes[name]==digest,name)
    with tempfile.TemporaryDirectory(prefix='p4-check-',dir=HOME.parent) as work:
        root=Path(work)
        draft=root/ARCHIVE.name
        write_archive(draft,src,hashes)
        print('Verified',len(hashes),'files and',links,'links',flush=True)
        built=check_copy(draft,root,pins)
        installed=check_install(draft,root/'install')
        digest=sha(draft.read_bytes())
        # Copy out of the private temporary directory before publishing on Windows.
        if ARCHIVE.exists():
            require(sha(ARCHIVE.read_bytes())==digest,'Different archive already exists. Preserve it first.')
        else:
            shutil.copyfile(draft,ARCHIVE)
        require(sha(ARCHIVE.read_bytes())==digest,'archive changed on disk')
        receipt=dict(status='passed',archive=ARCHIVE.name,bytes=ARCHIVE.stat().st_size,sha256=digest,
            sdk=pins['frozen'],baseline=report['baseline'],files=len(hashes),links_checked=links,junit=n,
            companion='GDMini-4.8-P2-tools-win64.zip',companion_sha256=read(PROOF/'locked-replay.json')['tools_sha256'],
            evidence_recomputed=True,interaction=metrics,clean_install=installed,
            offline_npm_ci=True,clean_rebuild=True,unit_and_guards=True,independent_exports=built,
            external_inputs=['locked GDMINI_TOOLS','Node.js, npm, Python','npm caches','Pillow and NumPy','Chrome'])
        (HOME/'delivery-p4.json').write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
        print('PASS',receipt)


if __name__=='__main__':
    main()
