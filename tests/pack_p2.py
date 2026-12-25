"""Build an offline review archive from a complete, passing local P2 run.
The original 0.1 artifacts and the external Godot toolchain remain separate.
"""
import json, os, shutil, sys, tempfile, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from pack_p1 import Links, write_archive
from deliver import HOME, TOOLS, ALLOW, ROOT, files, sha, read, require, run, check_links

ARCHIVE=HOME/'GDMini-4.8-P2.zip'
PROOF=HOME/'records/p2'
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
    require(read(PROOF/'session-positive/result.json')['passed'] and
            not read(PROOF/'session-delayed/result.json')['passed'],'session controls')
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
            and comparison['sdk']==pins['frozen'],'P1 behavior changed')
    projects=read(CI/'projects.json')
    require(projects['status']=='passed' and projects['sdk']==pins['frozen'] and
            len(projects['blocked'])>=6 and len(projects['mutations'])>=14 and
            projects['editor']['same_as_cli'],'project checks incomplete')
    examples=read(PROOF/'examples.json')
    require(examples['sdk']==pins['frozen'],'wrong example version')
    for case,targets in examples['examples'].items():
        for target,spec in targets.items():
            folder=HOME/'artifacts/p2'/case/target
            require(sha((folder/'export.zip').read_bytes())==spec['archive'],folder)
            require(sha((folder/'report/generated.mjs').read_bytes())==spec['generated']
                    and sha((folder/'report/linked.json').read_bytes())==spec['linked'],folder)
            if target=='browser':
                key='virtual.fps60' if case=='virtual' else case
                require(read(REPORT/'data'/key/'build.json')['archive']==spec['archive'],key)
            if target!='browser' or case!='virtual':
                key=case if target=='module' or case=='virtual' else case+'-'+target
                require(projects['builds'][key]['archive']==spec['archive'],key)
            require({p.relative_to(folder/'payload').as_posix():sha(p.read_bytes()) for p in files(folder/'payload')}
                    =={k:v['sha256'] for k,v in spec['files'].items()},'payload changed')
    extra=read(PROOF/'holdout/holdout.json')
    require(extra['passed'] and extra['sdk']==pins['frozen'] and
            extra['case_sha256']==sha((HOME/'holdout/p2-case.json').read_bytes()) and
            extra['sources']=={p.relative_to(HOME/'holdout/p2').as_posix():sha(p.read_bytes())
                                 for p in files(HOME/'holdout/p2')},'holdout input drift')
    tools=read(PROOF/'tools.json')
    require(sha((HOME/tools['archive']).read_bytes())==tools['sha256']==independent['tools_sha256'],'toolchain mismatch')
    return pins,report,n


def collect(report):
    names={}
    for scope in ALLOW+('compat','artifacts/p2'):
        for p in files(HOME/scope):
            name=p.relative_to(HOME).as_posix()
            if name.startswith('compat/golden/') and name.split('/')[2] not in (
                report['baseline'],read(HOME/'records/p1/baseline.lock.json')['digest']):
                continue
            require(p.suffix.lower() not in {'.key','.pem','.pfx','.token'} and not p.name.startswith('.env'),name)
            names[name]=p
    links=check_links(names)
    from urllib.parse import urlsplit, unquote
    import re, posixpath
    for name in ['design/p2.md','compat/README.md']:
        for item in re.findall(r'\]\(([^)\s]+)\)',names[name].read_text('utf8')):
            ref=urlsplit(item)
            if ref.scheme or not ref.path:continue
            target=posixpath.normpath(posixpath.join(posixpath.dirname(name),unquote(ref.path)))
            require(target in names or any(n.startswith(target+'/') for n in names),(name,item))
            links+=1
    reader=Links('records/p2/ci/compat',names)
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
    run(['node','--test','tests/engine.test.mjs','tests/p1.test.mjs','tests/p2.test.mjs'],wd,env)
    run(['node','tests/boundaries.mjs',root/'boundary.json'],wd,env)
    run(py+['compat/test_guards.py'],wd,env)
    run(py+['compat/run.py','audit'],wd,env)
    run(py+['compat/recheck.py','records/p2/ci/compat'],wd,env)
    run(py+['tests/p2_holdout.py','--recheck','records/p2/holdout'],wd,env)
    run(py+['compat/run.py','session','--case','reentry.fps60','--actual',
            'records/p2/ci/compat/data/reentry.fps120/js','--out',root/'session'],wd,env)
    exports={}
    # Rebuild different project types using the archived SDK only.
    for case,project in [('relay','compat/cases/relay/project'),('gallery','compat/cases/gallery/project'),('virtual.fps60','compat/cases/virtual/project')]:
        work=root/case
        before=read(wd/'records/p2/ci/compat/data'/case/'build.json')
        run(py+['build/cli.py',project,'--target','browser','--out',work],wd,env)
        receipt=read(work/'report/result.json')
        digest=sha((work/'export.zip').read_bytes())
        require(receipt['toolchain']==pins['frozen'] and digest==before['archive']==receipt['archive'],case)
        exports[case]=digest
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
    run([sys.executable,'-X','utf8','build/cli.py','compat/cases/gallery/project','--target','douyin','--zip',out],wd,env)
    digest=sha(out.read_bytes())
    require(digest==sha((wd/'artifacts/p2/gallery/douyin/export.zip').read_bytes()),'non-reproducible Douyin ZIP')
    print('PASS extracted SDK + Windows tools; no dependency installation',flush=True)
    return dict(sums_verified=True,overlaps=0,npm_install=False,project='gallery',target='douyin',archive=digest)


def main():
    pins,report,n=inspect_evidence()
    src,links=collect(report)
    hashes={name:sha(src[name].read_bytes()) for name in sorted(src)}
    for name,digest in pins['files'].items():require(hashes[name]==digest,name)
    with tempfile.TemporaryDirectory(prefix='p2-check-',dir=HOME.parent) as work:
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
            evidence_recomputed=True,clean_install=installed,
            offline_npm_ci=True,clean_rebuild=True,unit_and_guards=True,independent_exports=built,
            external_inputs=['locked GDMINI_TOOLS','Node.js, npm, Python','npm caches','Pillow and NumPy'])
        (HOME/'delivery-p2.json').write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
        print('PASS',receipt)


if __name__=='__main__':
    main()
