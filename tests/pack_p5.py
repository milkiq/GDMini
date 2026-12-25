"""Local release archives. Source files come from Git, generated inputs are verified."""
import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'compat'))
from suite import HOME, PIN, read, require, save, sha
from cli import tree_hash


def sdk_files():
    # Exclude old receipts, caches, user configuration and other projects.
    generated={'README.md','Godot-MIT.txt','package.json','package-lock.json','tsconfig.json','.gitignore','.gitattributes'}
    folders={'engine','build','addons','hosts','features','templates','examples','design','tests',
             'compat','holdout','baseline','research'}
    cmd=['git','ls-files','-z']
    index=subprocess.check_output(cmd,cwd=HOME).decode('utf8').split('\0')
    source={rel:HOME/rel for rel in index if rel and (rel in generated or rel.split('/')[0] in folders)}
    require(all(p.is_file() and not p.is_symlink() for p in source.values()),'missing or linked file in release')
    require(all(not set(p.relative_to(HOME).parts)&{'.local','.work','node_modules','.git','.godot'}
                and p.suffix.lower() not in ('.pfx','.p12','.pem','.key','.dll','.exe','.o','.pyc','.log')
                for p in source.values()),'private, compiled or temporary file in source package')
    checked=tree_hash()
    source.update({p.relative_to(HOME).as_posix():p for p in (HOME/'dist').rglob('*') if p.is_file()})
    for rel,h in checked[1].items():
        require(rel in source and sha(source[rel].read_bytes())==h,('untracked SDK file',rel))
    require(set(source).issuperset({'tests/p5_distribution.py','compat/p5_ci.py','examples/route-lab/main.gd',
            'compat/p5_reference/index.json','build/toolchain.json','dist/index.js','dist/index.d.ts'}),'incomplete SDK')
    return source


def write_archive(path,files,root='GDMini',manifest='SDK-SHA256SUMS'):
    require(not path.exists(),'choose a new output package')
    path.parent.mkdir(parents=True,exist_ok=True)
    hashes={}
    with ZipFile(path,'w') as z:
        def insert(key,data):
            require('..' not in Path(key).parts and not Path(key).is_absolute(),key)
            item=ZipInfo(root+'/'+key,(2020,1,1,0,0,0));item.create_system=0
            z.writestr(item,data,ZIP_DEFLATED,compresslevel=7)
        for rel,p in sorted(files.items()):
            data=p.read_bytes()
            insert(rel,data)
            hashes[rel]=sha(data)
        insert(manifest,''.join(h+'  '+key+'\n' for key,h in hashes.items()).encode('utf8'))
    with ZipFile(path) as z:
        require(z.testzip() is None and len(z.namelist())==len(hashes)+1,'archive integrity')
        for key,h in hashes.items():require(sha(z.read(root+'/'+key))==h,key)
    return dict(file=path.name,sha256=sha(path.read_bytes()),bytes=path.stat().st_size,files=len(hashes))


def extract(archive,base,manifest):
    with ZipFile(archive) as z:
        require(all(name.startswith('GDMini/') and '..' not in Path(name).parts for name in z.namelist()),archive)
        require(all(not (base/name).exists() for name in z.namelist()),'archives overlap')
        contents=z.read('GDMini/'+manifest).decode('utf8').splitlines()
        require(len(contents)==len(z.namelist())-1,'incomplete manifest')
        z.extractall(base)
    for line in contents:
        h,key=line.split('  ',1)
        require(sha((base/'GDMini'/key).read_bytes())==h,key)


def smoke(archive,tools,proof):
    # Run outside all checkouts. The consumer must have no route back to the
    # SDK's own tool and dependency folders.
    with tempfile.TemporaryDirectory(prefix='gdmini-p5-') as tmp:
        base=Path(tmp);wd=base/'GDMini'
        require(not base.resolve().is_relative_to(HOME),'portable test must run outside the checkout')
        extract(archive,base,'SDK-SHA256SUMS')
        extract(tools,base,'TOOL-SHA256SUMS')
        env={k:v for k,v in os.environ.items() if not k.startswith('GDMINI_') and k not in ('NODE_PATH','PYTHONPATH','PW_CORE')}
        env.update(PYTHONUTF8='1',CI='true')
        if os.environ.get('GDMINI_RSPUCK'):env['GDMINI_RSPUCK']=os.environ['GDMINI_RSPUCK']
        log=[]
        def run(cmd):
            proc=subprocess.run(cmd,cwd=wd,env=env,capture_output=True,timeout=400)
            output=(proc.stdout+proc.stderr).decode('utf8','replace')
            require(proc.returncode==0,('portable test',output[-1250:]))
            log.append([str(x) for x in cmd[1:]])
        py=[sys.executable,'-X','utf8']
        # Verify a clean tsc invocation can regenerate every byte even when
        # the SDK already contains convenience JS and declaration files.
        def sources(path):
            return {p.relative_to(path).as_posix():sha(p.read_bytes()) for p in path.rglob('*') if p.is_file()}
        run(['node','node_modules/typescript/lib/tsc.js','-p','tsconfig.json','--outDir','rebuilt'])
        require(sources(wd/'dist')==sources(wd/'rebuilt'),'stale JS or declaration files')
        run(['node','tests/unit.mjs'])
        run(py+['tests/p5_distribution.py','.work/demo'])
        demo=read(wd/'.work/demo/summary.json')
        require(demo['sdk']==tree_hash()[0] and demo['plugin_matches'],'clean editor export drift')
        run(py+['build/cli.py','compat/fixtures/godot-demo-projects/2d/pong','--target','douyin',
            '--renderer','webgl2','--touch-layout','examples/dual-paddles.json','--zip','touch.zip'])
        pong=sha((wd/'touch.zip').read_bytes())
        require(pong==sha((HOME/'artifacts/p5/pong-touch/douyin/export.zip').read_bytes()),'touch package drift')
        run(py+['tests/library.py','.work/npm'])
        npm=read(wd/'.work/npm/summary.json')
        require(npm['sha256']==sha((wd/'.work/npm'/npm['package']).read_bytes()),'npm damage')
        for host in ('browser','douyin'):
            require(demo['targets'][host]['sha256']==sha((HOME/'artifacts/p5/route-lab'/(host+'-webgl2.zip')).read_bytes()),
                    ('isolated package drift',host))
        save(proof,dict(passed=True,sdk=demo['sdk'],editor=PIN['editor_version'],outside_checkout=True,
            clean_compile=True,steps=log,plugin_matches=True,local_compiler=bool(demo['compiler']),
            npm=npm,route={k:v['sha256'] for k,v in demo['targets'].items()},touch=pong,
            sdk_archive=sha(archive.read_bytes()),tools_archive=sha(tools.read_bytes())))
        print('PASS isolated build, TypeScript, SDK import, stock plugin, browser, Douyin, Pong and Route Lab',flush=True)


def pack(dest,verify=True):
    require(__debug__,'assertions required')
    dest.mkdir(parents=True,exist_ok=False)
    files=sdk_files()
    archive=dest/'GDMini-4.8-P5.zip'
    info=write_archive(archive,files)
    receipt=read(HOME/'records/p5/tools.json')
    tools=HOME/receipt['archive']
    require(receipt['protocol']==5 and receipt['sha256']==sha(tools.read_bytes()),'toolkit drift')
    save(dest/'packages.json',dict(engine=tree_hash()[0],sdk=info,
            tools={k:receipt[k] for k in ('archive','sha256','bytes','files','protocol','editor')}))
    print('PACKED',info,flush=True)
    if verify:smoke(archive,tools,dest/'portable.json')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination',type=Path,help='Local release directory')
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--archive-only',action='store_true',help='Create a ZIP on the source checkout worker')
    mode.add_argument('--verify-only',action='store_true',help='Smoke-test an already packed trusted local SDK')
    args=parser.parse_args()
    dest=args.destination.resolve()
    if args.verify_only:
        require(__debug__,'assertions required')
        receipt=read(dest/'packages.json')
        sdk=dest/'GDMini-4.8-P5.zip'
        tools=HOME/'GDMini-4.8-P5-tools-win64.zip'
        require(receipt['engine']==tree_hash()[0] and receipt['sdk']['sha256']==sha(sdk.read_bytes()) and
                receipt['tools']['sha256']==sha(tools.read_bytes()),'different SDK inputs')
        smoke(sdk,tools,dest/'portable.json')
    else:
        pack(dest,not args.archive_only)
