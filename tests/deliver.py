"""Make a deterministic review kit, validate the freeze, then rebuild in a new copy.
Only run this for trusted SDK contents, with the pinned tools and a warm npm cache.
"""
from pathlib import Path
import hashlib,json,sys,zipfile,tempfile,os,subprocess,shutil,re,posixpath
from urllib.parse import urlsplit,unquote
HOME=Path(__file__).resolve().parents[1]
TOOLS=Path(os.environ.get('GDMINI_TOOLS',HOME/'.local')).resolve()
ARCHIVE=HOME/'GDMini-4.8-review.zip'
ROOT='GDMini/'
ALLOW=('README.md','Godot-MIT.txt','package.json','package-lock.json','tsconfig.json',
       'addons','build','dist','engine','features','hosts','templates','design',
       'examples','holdout','baseline/first-use.json','research','tests','records',
       'artifacts/release','artifacts/library','artifacts/verified')
EXCLUDE={'.godot','.git','.local','node_modules','__pycache__','.cache','.work','export_credentials.cfg'}
def sha(data):return hashlib.sha256(data).hexdigest()
def read(path):return json.loads(path.read_text('utf-8-sig'))
def require(ok,err):
    if not ok:raise ValueError(err)
def files(folder):
    if folder.name in EXCLUDE:return
    require(not folder.is_symlink() and not getattr(folder,'is_junction',lambda:False)(),folder)
    if folder.is_dir():
        for child in sorted(folder.iterdir()):yield from files(child)
    elif folder.suffix.lower() not in {'.pyc','.o','.obj','.tmp','.exe','.dll','.log','.pdb','.bak'}:
        require(folder.is_file(),folder)
        yield folder
def check_links(names):
    total=0
    for name in ('README.md','design/architecture.md','design/contract.md','design/review.html','design/coverage.html','research/corpus.md','research/release-4.8.md','research/compiler-review.md','research/runtime-review.md','research/acceptance.md'):
        body=(HOME/name).read_text('utf8')
        if name.endswith('.html'):body=body.split('<script>')[0]
        for link in re.findall(r'(?:href|src)="([^"]+)"' if name.endswith('.html') else r'\]\(([^)\s]+)\)',body):
            ref=urlsplit(link)
            if ref.scheme or not ref.path:continue
            dest=posixpath.normpath(posixpath.join(posixpath.dirname(name),unquote(ref.path)))
            require(dest in names or any(s.startswith(dest+'/') for s in names),(name,link,dest))
            total+=1
    return total
def run(cmd,wd,env):
    p=subprocess.run(cmd,cwd=wd,env=env,capture_output=True,timeout=210)
    if p.returncode:raise RuntimeError((cmd,p.returncode,(p.stdout+p.stderr).decode('utf8','replace')[-1500:]))
    return p.stdout.decode('utf8','replace')
def prepare():
    src={p.relative_to(HOME).as_posix():p for x in ALLOW for p in files(HOME/x)}
    links=check_links(src)
    pins=read(HOME/'records/release.json')
    hashes={name:sha(src[name].read_bytes()) for name in sorted(src)}
    for name,h in pins['files'].items():require(hashes.get(name)==h,name)
    for name,h in pins['input_hashes'].items():require(hashes.get('holdout/game/'+name)==h,name)
    sums=''.join(f'{h}  {name}\n' for name,h in hashes.items()).encode()
    with tempfile.TemporaryDirectory(prefix='gdmini-check-',dir=HOME.parent) as root:
        root=Path(root)
        draft=root/ARCHIVE.name
        with zipfile.ZipFile(draft,'w') as z:
            for name in [*hashes,'SHA256SUMS']:
                member=zipfile.ZipInfo(ROOT+name,(2020,1,1,0,0,0))
                member.create_system=0
                z.writestr(member,src[name].read_bytes() if name in src else sums,zipfile.ZIP_DEFLATED,compresslevel=9)
        with zipfile.ZipFile(draft,'r') as z:
            require(z.testzip() is None,'bad CRC')
            require(z.namelist()==[ROOT+n for n in [*hashes,'SHA256SUMS']],'unexpected archive members')
            require(z.read(ROOT+'SHA256SUMS')==sums,'manifest')
            for name,h in hashes.items():require(sha(z.read(ROOT+name))==h,name)
            z.extractall(root)
        wd=root/'GDMini'
        require(not (wd/'node_modules').exists() and not (wd/'.local').exists(),'development directories leaked')
        print('Archive pass',len(src),'files,',links,'relative references',flush=True)
        env=dict(os.environ,GDMINI_TOOLS=str(TOOLS),PYTHONUTF8='1',NODE_PATH='',NODE_OPTIONS='',PYTHONPATH='')
        cache=os.environ.get('GDMINI_NPM_CACHE',str(TOOLS/'npm-cache'))
        npm=shutil.which('npm.cmd') or shutil.which('npm')
        run([npm,'ci','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',cache],wd,env)
        require((wd/'node_modules/esbuild').is_dir(),'missing local esbuild')
        # Empty only the fresh copy's compiler output so an old file cannot pass.
        for name in pins['files']:
            if name.startswith('dist/'):
                dest=wd/name
                require(dest.resolve().is_relative_to(wd/'dist'),name)
                dest.unlink()
        run([npm,'run','build'],wd,env)
        for name,h in pins['files'].items():require(sha((wd/name).read_bytes())==h,name)
        summary=run(['node','--test','tests/engine.test.mjs'],wd,env)
        print('Offline SDK rebuild passed.',summary[-180:],flush=True)
        replay={}
        for orig in pins['staged_inputs']:
            where=root/('out-'+orig['target'])
            run([sys.executable,'-X','utf8','build/cli.py','holdout/game','--target',orig['target'],'--out',str(where)],wd,env)
            result=read(where/'report/result.json')
            require(result['toolchain']==pins['frozen'],'SDK hash mismatch')
            digest=sha((where/'export.zip').read_bytes())
            require(orig['archive']==result['archive']==digest,'different export')
            replay[orig['target']]=digest
            print('Rebuilt',orig['target'],digest,flush=True)
        receipt={'status':'pass','archive':draft.name,'bytes':draft.stat().st_size,'sha256':sha(draft.read_bytes()),
                 'files_excluding_manifest':len(src),'links_checked':links,'locked_files':len(pins['files']),
                 'sdk':pins['frozen'],'npm_offline_ci':True,'clean_typescript_build':True,'unit_tests':'passed',
                 'replayed_archives':replay,'external_inputs':['GDMINI_TOOLS', 'npm cache', 'Python, Node.js and npm']}
        draft.replace(ARCHIVE)
        (HOME/'delivery.json').write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
        print('Ready',receipt['bytes'],receipt['sha256'])
if __name__=='__main__':prepare()
