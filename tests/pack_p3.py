"""Build an offline review archive from a complete, passing local P3 run.
The original 0.1 artifacts and the external Godot toolchain remain separate.
"""
import json, os, shutil, sys, tempfile, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from pack_p1 import Links, write_archive
from deliver import HOME, TOOLS, ALLOW, ROOT, files, sha, read, require, run, check_links

ARCHIVE=HOME/'GDMini-4.8-P3.zip'
PROOF=HOME/'records/p3'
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
    negative=read(PROOF/'session-mispoint/result.json')
    require(positive['passed'] and positive==cases['aim.fractional']['compatibility'] and
            not negative['passed'] and negative['first']=='center' and
            negative['errors']==cases['aim.dpr3']['injection']['errors'] and
            negative['errors'][0]['kind']=='state.lx','session controls')
    failures=gates.findall('.//failure')+gates.findall('.//error')
    n=len(status['jobs'])+len(cases)*3+sum('injection' in v for v in cases.values())
    require(not failures and int(gates.get('tests'))==len(gates.findall('.//testcase'))==n,'JUnit is incomplete')
    independent=read(PROOF/'locked-replay.json')
    require(independent['passed'] and independent['live_and_locked_results_identical']
            and independent['sdk']==pins['frozen'] and independent['baseline']==report['baseline']
            and independent['summary_sha256']==sha((REPORT/'summary.json').read_bytes())
            and independent['browser_builds']=={k:read(REPORT/'data'/k/'build.json')['archive'] for k in cases},
            'independent replay does not match the official run')
    lib=read(PROOF/'library.json')
    require(sha((HOME/'artifacts/library'/lib['package']).read_bytes())==lib['sha256'],'invalid npm package')
    comparison=read(PROOF/'history.json')
    require(not comparison['different'] and comparison['candidate']==report['baseline']
            and comparison['sdk']==pins['frozen'],'P2 behavior changed')
    old=HOME/'compat/golden'/comparison['previous']
    previous=read(old/'index.json')
    current=read(HOME/'compat/golden'/report['baseline']/'index.json')
    require(len(previous['files'])==comparison['identical_files'] and all(
        current['files'].get(k)==h==sha((old/k).read_bytes()) for k,h in previous['files'].items()),
        'P2 archived evidence changed')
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
    require(len(cases)>=50 and len(status['jobs'])==10 and report['coverage']['associated']==report['coverage']['declared']
            and report['coverage']['satisfied']==report['coverage']['required'],'incomplete P3 coverage')
    examples=read(PROOF/'examples.json')
    require(set(examples['examples'])=={'aim','panels','layout','sampling','stack','cameras','follow','routes','anchors'},
            'missing P3 example')
    require(examples['sdk']==pins['frozen'],'wrong example version')
    transit=read(PROOF/'transit.json')
    require(transit['sdk']==pins['frozen'] and set(transit['examples']['transit'])=={'browser','douyin','module'},
            'holdout export incomplete')
    examples['examples'].update(transit['examples'])
    play=read(PROOF/'transit-play.json')
    require(play['archives']=={case+'-'+target:examples['examples'][case][target]['archive']
            for case,targets in [('aim',['browser']),('transit',['browser','module','douyin'])] for target in targets}
            and play['browser']['protocol']=='file' and play['browser']['networkRequests']==0 and
            all(play[k]['passed'] and play[k]['changes']>=count
                for k,count in [('browser',2),('module',50),('douyin',12)]),'wrong distributed file smoke tests')
    for case,targets in examples['examples'].items():
        for target,spec in targets.items():
            folder=HOME/'artifacts/p3'/case/target
            require(sha((folder/'export.zip').read_bytes())==spec['archive'] and
                    (folder/'export.zip').stat().st_size==spec['bytes'],folder)
            with zipfile.ZipFile(folder/'export.zip') as payload:
                require(len(payload.namelist())==len(spec['files']) and
                        {k:sha(payload.read(k)) for k in payload.namelist()}==
                        {k:v['sha256'] for k,v in spec['files'].items()},'packaged files differ')
            require(sha((folder/'report/generated.mjs').read_bytes())==spec['generated']
                    and sha((folder/'report/linked.json').read_bytes())==spec['linked'],folder)
            if target=='browser':
                key='aim.wide' if case=='aim' else case
                sample=PROOF/'holdout' if case=='transit' else REPORT/'data'
                require(read(sample/key/'build.json')['archive']==spec['archive'],key)
            key=case if target=='module' else case+'-'+target
            if case!='transit':
                require(display['builds'][key]['archive']==spec['archive'],key)
            require({p.relative_to(folder/'payload').as_posix():sha(p.read_bytes()) for p in files(folder/'payload')}
                    =={k:v['sha256'] for k,v in spec['files'].items()},'payload changed')
    extra=read(PROOF/'holdout/holdout.json')
    require(extra['passed'] and extra['sdk']==pins['frozen'] and
            extra['case_sha256']==sha((HOME/'holdout/p3-case.json').read_bytes()) and
            extra['sources']=={p.relative_to(HOME/'holdout/p3').as_posix():sha(p.read_bytes())
                                 for p in files(HOME/'holdout/p3')},'holdout input drift')
    tools=read(PROOF/'tools.json')
    require(sha((HOME/tools['archive']).read_bytes())==tools['sha256']==independent['tools_sha256'],'toolchain mismatch')
    return pins,report,n


def display_summary(report):
    cases=report['cases']
    added=read(PROOF/'history.json')['added_cases']
    exact=[m for name in added for m in cases[name]['compatibility']['metrics'].values()]
    require(all('anchors' in cases[k]['compatibility'] for k in added) and
            all(m['over_one']==0 and not m['reasons'] for m in exact),'P3 pixel or event regression')
    picks=sum(len(read(REPORT/'data'/k/'js/environment.json').get('picks',[])) for k in added)
    injections=[k for k,r in cases.items() if 'injection' in r]
    clip=cases['panels']['injection']
    require(all(cases[k]['injection']['passed'] for k in injections) and
            all(m['rejected_pixels']==64 and m['bounds']==[183,40,184,104]
                for m in clip['metrics'].values() if m['reasons']),'unexpected fault shape')
    return dict(profiles=len(cases),event_profiles=sum('anchors' in c['compatibility'] for c in cases.values()),
                images=sum(len(c['compatibility']['metrics']) for c in cases.values()),injections=injections,
                p3_profiles=len(added),p3_images=len(exact),pick_events=picks,
                max_channel_delta=max(m['peak'] for m in exact),
                resize_error_physical_px=read(CI/'display.json')['resize']['max_physical_px'],
                independent_scene_images=len(read(PROOF/'holdout/holdout.json')['compatibility']['metrics']))


def collect(report):
    names={}
    generations={report['baseline'],read(HOME/'records/p1/baseline.lock.json')['digest'],
                 read(HOME/'records/p2/baseline.lock.json')['digest']}
    for scope in ALLOW+('compat','artifacts/p2','artifacts/p3'):
        for p in files(HOME/scope):
            name=p.relative_to(HOME).as_posix()
            if name.startswith('compat/golden/') and name.split('/')[2] not in generations:
                continue
            require(p.suffix.lower() not in {'.key','.pem','.pfx','.token'} and not p.name.startswith('.env'),name)
            names[name]=p
    links=check_links(names)
    from urllib.parse import urlsplit, unquote
    import re, posixpath
    for name in ['design/p2.md','design/p3.md','compat/README.md','design/verification-roadmap.md']:
        for item in re.findall(r'\]\(([^)\s]+)\)',names[name].read_text('utf8')):
            ref=urlsplit(item)
            if ref.scheme or not ref.path:continue
            target=posixpath.normpath(posixpath.join(posixpath.dirname(name),unquote(ref.path)))
            require(target in names or any(n.startswith(target+'/') for n in names),(name,item))
            links+=1
    reader=Links('records/p3/ci/compat',names)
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
    run(['node','--test','tests/engine.test.mjs','tests/p1.test.mjs','tests/p2.test.mjs','tests/p3.test.mjs'],wd,env)
    run(['node','tests/boundaries.mjs',root/'boundary.json'],wd,env)
    run(py+['compat/test_guards.py'],wd,env)
    run(py+['compat/run.py','audit'],wd,env)
    run(py+['tests/p3_surface.py','records/p3/ci/display-resize'],wd,env)
    run(py+['compat/recheck.py','records/p3/ci/compat'],wd,env)
    print('PASS clean offline rebuild, locked evidence, resize and guard tests',flush=True)
    run(py+['tests/p3_holdout.py','--recheck','records/p3/holdout'],wd,env)
    run(py+['compat/run.py','session','--case','aim.fractional','--actual',
            'records/p3/ci/compat/data/aim.fractional/js','--out',root/'session'],wd,env)
    exports={}
    # Rebuild different project types using the archived SDK only.
    for case,project in [('aim.wide','compat/cases/aim/project'),('panels','compat/cases/panels/project'),('sampling','compat/cases/sampling/project'),('relay','compat/cases/relay/project')]:
        work=root/case
        before=read(wd/'records/p3/ci/compat/data'/case/'build.json')
        run(py+['build/cli.py',project,'--target','browser','--out',work],wd,env)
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
    run([sys.executable,'-X','utf8','build/cli.py','compat/cases/aim/project','--target','douyin','--zip',out],wd,env)
    digest=sha(out.read_bytes())
    require(digest==sha((wd/'artifacts/p3/aim/douyin/export.zip').read_bytes()),'non-reproducible Douyin ZIP')
    combined=base/'transit.zip'
    run([sys.executable,'-X','utf8','build/cli.py','holdout/p3','--target','douyin','--zip',combined],wd,env)
    transit=sha(combined.read_bytes())
    require(transit==sha((wd/'artifacts/p3/transit/douyin/export.zip').read_bytes()),'different Transit ZIP')
    print('PASS extracted SDK + Windows tools including Transit, no dependency installation',flush=True)
    return dict(sums_verified=True,overlaps=0,npm_install=False,project='aim',target='douyin',archive=digest,
                transit_archive=transit)


def main():
    pins,report,n=inspect_evidence()
    metrics=display_summary(report)
    src,links=collect(report)
    hashes={name:sha(src[name].read_bytes()) for name in sorted(src)}
    for name,digest in pins['files'].items():require(hashes[name]==digest,name)
    with tempfile.TemporaryDirectory(prefix='p3-check-',dir=HOME.parent) as work:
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
            evidence_recomputed=True,display=metrics,clean_install=installed,
            offline_npm_ci=True,clean_rebuild=True,unit_and_guards=True,independent_exports=built,
            external_inputs=['locked GDMINI_TOOLS','Node.js, npm, Python','npm caches','Pillow and NumPy'])
        (HOME/'delivery-p3.json').write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
        print('PASS',receipt)


if __name__=='__main__':
    main()
