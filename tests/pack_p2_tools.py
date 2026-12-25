"""Create and test the optional Windows x64 build companion. Explicit file selection only."""
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
import hashlib,json,os,tempfile,subprocess,sys
root=Path(__file__).resolve().parents[1]
local=root/'.local'
import shutil
def read(path):return json.loads(path.read_text('utf8'))
def digest(data):return hashlib.sha256(data).hexdigest()
def require(ok,note):
    if not ok:raise ValueError(note)
def pack(protocol=3, recorder_dir='recorders/4.8-p2', phase='p2'):
    tool_zip=root/f'GDMini-4.8-{phase.upper()}-tools-win64.zip'
    pin=read(root/'build/toolchain.json')
    require(pin['protocol']==protocol and pin['recorder_dir']==recorder_dir,'wrong generation')
    manifest={**pin['editor'],'extension_api.json':pin['api_sha256']}
    manifest.update({pin['recorder_dir']+'/'+k:v for k,v in pin['binaries'].items()})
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
        h=digest(tmp.read_bytes())
        if tool_zip.exists():require(digest(tool_zip.read_bytes())==h,'existing tool kit differs')
        else:shutil.copyfile(tmp,tool_zip)
        require(digest(tool_zip.read_bytes())==h,'different bytes on disk')
    receipt={'archive':tool_zip.name,'sha256':h,'bytes':tool_zip.stat().st_size,
             'uncompressed':total,'files':len(files),'editor':pin['editor_version'],
             'commit':pin['commit'],'protocol':pin['protocol'],'manifest':hashes}
    target=root/'records'/phase/'tools.json'
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(json.dumps(receipt,indent=2)+'\n','utf8',newline='\n')
    print('PASS',len(files),tool_zip.name,tool_zip.stat().st_size,h)

if __name__=='__main__':pack()
