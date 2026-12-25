"""Build an offline review archive from a complete, passing local P0/P1 run.
The original 0.1 artifacts and the external Godot toolchain remain separate.
"""
import json, os, shutil, sys, tempfile, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote
import posixpath
from deliver import HOME, TOOLS, ALLOW, ROOT, files, sha, read, require, run, check_links

ARCHIVE=HOME/'GDMini-4.8-P0-P1.zip'
PROOF=HOME/'records/p1'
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
    return pins,report,n


class Links(HTMLParser):
    def __init__(self,base,names):
        super().__init__()
        self.base=base
        self.names=names
        self.count=0
    def handle_starttag(self,tag,attrs):
        for field,value in attrs:
            if field not in ('href','src'):continue
            ref=urlsplit(value)
            require(not ref.scheme and not ref.netloc and not ref.path.startswith('/'),value)
            dest=posixpath.normpath(posixpath.join(self.base,unquote(ref.path)))
            require(dest in self.names,('broken link',value))
            self.count+=1


def collect(report):
    names={}
    for scope in ALLOW+('compat',):
        for p in files(HOME/scope):
            name=p.relative_to(HOME).as_posix()
            if name.startswith('compat/golden/') and not name.startswith('compat/golden/'+report['baseline']+'/'):
                continue
            require(p.suffix.lower() not in {'.key','.pem','.pfx','.token'} and not p.name.startswith('.env'),name)
            names[name]=p
    links=check_links(names)
    reader=Links('records/p1/ci/compat',names)
    reader.feed((REPORT/'index.html').read_text('utf8'))
    require(reader.count>0,'empty report')
    return names,links+reader.count


def write_archive(draft,src,hashes):
    sums=''.join(f'{digest}  {name}\n' for name,digest in hashes.items()).encode()
    with zipfile.ZipFile(draft,'w') as z:
        for name in [*hashes,'SHA256SUMS']:
            info=zipfile.ZipInfo(ROOT+name,(2020,1,1,0,0,0))
            info.create_system=0
            body=src[name].read_bytes() if name in src else sums
            z.writestr(info,body,zipfile.ZIP_DEFLATED,compresslevel=9)
    with zipfile.ZipFile(draft,'r') as z:
        require(z.testzip() is None,'CRC')
        require(z.namelist()==[ROOT+n for n in [*hashes,'SHA256SUMS']],'members')
        require(z.read(ROOT+'SHA256SUMS')==sums,'bad sums')
        for name,digest in hashes.items():
            require(sha(z.read(ROOT+name))==digest,name)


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
    run(['node','--test','tests/engine.test.mjs','tests/p1.test.mjs'],wd,env)
    run(['node','tests/boundaries.mjs',root/'boundary.json'],wd,env)
    run(py+['compat/test_guards.py'],wd,env)
    run(py+['compat/run.py','audit'],wd,env)
    run(py+['compat/recheck.py','records/p1/ci/compat'],wd,env)
    run(py+['compat/run.py','session','--case','action.fps60','--actual',
            'records/p1/ci/compat/data/action.uneven/js','--out',root/'session'],wd,env)
    exports={}
    # Rebuild different project types using the archived SDK only.
    for case,project in [('glide.fps60','compat/cases/glide/project'),('textures','tests/textures')]:
        work=root/case
        before=read(wd/'records/p1/ci/compat/data'/case/'build.json')
        run(py+['build/cli.py',project,'--target','browser','--out',work],wd,env)
        receipt=read(work/'report/result.json')
        digest=sha((work/'export.zip').read_bytes())
        require(receipt['toolchain']==pins['frozen'] and digest==before['archive']==receipt['archive'],case)
        exports[case]=digest
    return exports


def main():
    pins,report,n=inspect_evidence()
    src,links=collect(report)
    hashes={name:sha(src[name].read_bytes()) for name in sorted(src)}
    for name,digest in pins['files'].items():require(hashes[name]==digest,name)
    with tempfile.TemporaryDirectory(prefix='p1-check-',dir=HOME.parent) as work:
        root=Path(work)
        draft=root/ARCHIVE.name
        write_archive(draft,src,hashes)
        print('Verified',len(hashes),'files and',links,'links',flush=True)
        built=check_copy(draft,root,pins)
        digest=sha(draft.read_bytes())
        # Copy out of the private temporary directory before publishing on Windows.
        if ARCHIVE.exists():
            require(sha(ARCHIVE.read_bytes())==digest,'Different archive already exists. Preserve it first.')
        else:
            shutil.copyfile(draft,ARCHIVE)
        require(sha(ARCHIVE.read_bytes())==digest,'archive changed on disk')
        receipt=dict(status='passed',archive=ARCHIVE.name,bytes=ARCHIVE.stat().st_size,sha256=digest,
            sdk=pins['frozen'],baseline=report['baseline'],files=len(hashes),links_checked=links,junit=n,
            companion='GDMini-4.8-P0-P1-tools-win64.zip',companion_sha256=read(PROOF/'locked-replay.json')['tools_sha256'],
            evidence_recomputed=True,
            offline_npm_ci=True,clean_rebuild=True,unit_and_guards=True,independent_exports=built,
            external_inputs=['locked GDMINI_TOOLS','Node.js, npm, Python','npm caches','Pillow and NumPy'])
        (HOME/'delivery-p1.json').write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
        print('PASS',receipt)


if __name__=='__main__':
    main()
