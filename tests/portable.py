"""Create and test the optional Windows x64 build companion. Explicit file selection only."""
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
import hashlib,json,os,tempfile,subprocess,sys
root=Path(__file__).resolve().parents[1]
local=root/'.local'
tool_zip=root/'GDMini-4.8-tools-win64.zip'
review_zip=root/'GDMini-4.8-review.zip'
def read(path):return json.loads(path.read_text('utf8'))
def digest(data):return hashlib.sha256(data).hexdigest()
def require(ok,note):
    if not ok:raise ValueError(note)
def pack():
    pin=read(root/'build/toolchain.json')
    manifest={**pin['editor'],**pin['binaries'],'extension_api.json':pin['api_sha256']}
    files={}
    for name,h in manifest.items():
        p=local/name
        require(digest(p.read_bytes())==h,name)
        files['.local/'+name]=p
    for name in ('AUTHORS.md','COPYRIGHT.txt','LICENSE.txt'):
        files['.local/notices/godot/'+name]=local/'upstream/godot-4.8-stable'/name
    for name in ('typescript','esbuild','@esbuild/win32-x64'):
        wd=root/'node_modules'/name
        version=read(wd/'package.json')['version']
        require(version==read(root/'package-lock.json')['packages']['node_modules/'+name]['version'],name)
        for p in sorted(wd.rglob('*')):
            require(not p.is_symlink() and p.resolve().is_relative_to(wd.resolve()),p)
            if p.is_file():files[p.relative_to(root).as_posix()]=p
    total=0;hashes={}
    with tempfile.TemporaryDirectory(dir=local,prefix='companion-') as d:
        tmp=Path(d)/tool_zip.name
        with ZipFile(tmp,'w') as z:
            for rel,p in sorted(files.items()):
                data=p.read_bytes()
                item=ZipInfo('GDMini/'+rel,(2020,1,1,0,0,0));item.create_system=0
                z.writestr(item,data,ZIP_DEFLATED,compresslevel=5)
                total+=len(data);hashes[rel]=digest(data)
            content=''.join(h+'  '+k+'\n' for k,h in hashes.items())
            z.writestr(ZipInfo('GDMini/TOOL-SHA256SUMS',(2020,1,1,0,0,0)),content,ZIP_DEFLATED)
        with ZipFile(tmp) as z:
            require(z.testzip() is None,'archive CRC')
            for rel,h in hashes.items():require(digest(z.read('GDMini/'+rel))==h,rel)
        tmp.replace(tool_zip)
    print('Verified companion',len(files),'files',total,'raw bytes',tool_zip.stat().st_size,'compressed bytes')
def replay():
    delivery=read(root/'delivery.json')
    require(digest(review_zip.read_bytes())==delivery['sha256'],'review archive')
    expected=read(root/'records/verification.json')['cases']
    with tempfile.TemporaryDirectory(prefix='standalone-',dir=root.parent) as name:
        parent=Path(name);sdk=parent/'GDMini'
        with ZipFile(review_zip) as review, ZipFile(tool_zip) as tools:
            require(not set(review.namelist()).intersection(tools.namelist()),'overlapping archives')
            for z in (review,tools):
                for member in z.namelist():require((parent/member).resolve().is_relative_to(sdk),member)
                z.extractall(parent)
        for name in ['SHA256SUMS','TOOL-SHA256SUMS']:
            for line in (sdk/name).read_text('utf8').splitlines():
                h,key=line.split('  ',1);p=sdk/key
                require(p.resolve().is_relative_to(sdk) and digest(p.read_bytes())==h,key)
        env={k:v for k,v in os.environ.items() if k not in ('NODE_PATH','NODE_OPTIONS','PYTHONPATH') and not k.startswith('GDMINI_')}
        def run(argv):
            p=subprocess.run(argv,env=env,cwd=sdk,capture_output=True,timeout=240)
            require(p.returncode==0,(p.stdout+p.stderr).decode('utf8','replace')[-1000:])
        run(['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json'])
        run(['node','tests/boundaries.mjs'])
        run(['node','--test','tests/engine.test.mjs'])
        result={}
        for scenario in ('modern','switch'):
            target=parent/scenario
            run([sys.executable,'-X','utf8','build/cli.py','tests/'+scenario,'--target','douyin','--out',target])
            record=read(target/'report/result.json')
            require(record['toolchain']==delivery['sdk'],'toolchain changed')
            h=digest((target/'export.zip').read_bytes())
            require(h==expected[scenario+'-douyin']['archive'],'output drift')
            result[scenario]=h
        run([sys.executable,'-X','utf8','tests/editor.py'])
        plugin=read(sdk/'records/editor.json')
        require(plugin['same_as_cli'] and plugin['zip_sha256']==result['switch'],'stock editor mismatch')
        data=dict(status='pass',compiler='4.8-stable',sdk=delivery['sdk'],review_sha256=delivery['sha256'],
                  tools=tool_zip.name,tools_sha256=digest(tool_zip.read_bytes()),tools_bytes=tool_zip.stat().st_size,
                  fresh_folder=True,external_tools=['system Python','system Node.js'],verified_manifests=True,
                  npm_install=False,shared_sdk_cache=False,targets=result,standard_editor_release=True)
        (root/'portable.json').write_text(json.dumps(data,indent=2)+'\n','utf8',newline='\n')
        print('PASS',data)
if __name__=='__main__':
    if sys.argv[1:]==['--pack']:pack()
    elif sys.argv[1:]==['--verify']:replay()
    else:raise SystemExit('Pass --pack or --verify')
