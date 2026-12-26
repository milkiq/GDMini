"""Recompute correctness from captured events, images and shipped files.

This module has no record/update switch. Missing platform checks cannot be
satisfied by a successful browser run.
"""
from pathlib import Path
import json, sys, zipfile
BASE=Path(__file__).resolve().parent
HOME=BASE.parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import PIN,sha,read,save
REFERENCE=BASE/'reference'
LOCK='1fa5e4c00b6cda68a8d05a75e7fec7b4fba8fa12695b013ce9587b48cb6b4411'


def need(ok,detail):
    if not ok:raise AssertionError(detail)


def bitmap(file,size):
    try:from PIL import Image
    except ImportError as exc:
        raise ImportError('Run python -m pip install -r compat/requirements.txt to check the reference images.') from exc
    with Image.open(file) as im:
        need(list(im.size)==size,(file,im.size,size))
        return im.convert('RGBA')


def golden():
    index=REFERENCE/'index.json'
    need(sha(index.read_bytes())==LOCK,'changed P6 reference index')
    ref=read(index)
    need(ref['godot']==PIN['commit'] and ref['method']=='gl_compatibility','Godot reference mismatch')
    for key,digest in ref['inputs'].items():
        need(sha((HOME/key).read_bytes())==digest,('changed input',key))
    need(set(ref['images'])=={i.stem for i in REFERENCE.glob('*.png')},'missing or unexpected P6 PNG')
    for name,digest in ref['images'].items():
        value=bitmap(REFERENCE/(name+'.png'),ref['size'])
        need(sha(value.tobytes())==digest,('changed golden',name))
    return ref


def compare_image(root,step,ref,live=False):
    path=step+'.png'
    expected=bitmap(REFERENCE/path,ref['size'])
    got=bitmap(root/path,ref['size'])
    return inspect(expected,got,(root,step),live)


def inspect(expected,got,label,live=False):
    from PIL import ImageChops
    diff=ImageChops.difference(expected,got)
    peak=max(ch[1] for ch in diff.getextrema())
    # Match the existing P5 native-window text policy. In the playfield,
    # all source texels are opaque and pixel aligned, so require equality.
    world=diff.crop((0,72,768,330))
    world_peak=max(ch[1] for ch in world.getextrema())
    need(peak<=(1 if live else 2) and not world_peak,(label,'pixel drift',peak,world_peak))
    return dict(max_channel=peak,playfield_max=world_peak,sha256=sha(got.tobytes()))


def verify_images(root,ref,offline=False):
    spec=read(BASE/'islands.json')
    report=read(root/'replay.json')
    steps=list(ref['images'])
    need([s['name'] for s in report['events']]==steps,(root,'gesture order'))
    need(report['offline']==offline and not report['diagnostic'],(root,'mode'))
    need(report['observed']['clips']==1 and not report['observed']['errors'],(root,'audio or error'))
    names=set(steps)
    if offline:names.update(['continued','offline'])
    need({f.stem for f in root.glob('*.png')}==names,(root,'missing image'))
    results={k:compare_image(root,k,ref) for k in steps}
    if offline:
        need(report['failures'] and all(i['state']=='offline' and i['key'].startswith('packs/') for i in report['failures']),
             (root,'no isolated package failure'))
        def load(k):return bitmap(root/(k+'.png'),spec['size'])
        fail=load('offline')
        retry=load('continued')
        def world(i):return i.crop((0,72,768,330)).tobytes()
        need(world(fail)==world(load('port-beacon')) and world(retry)==world(load('port-ready')),
             'failure lost current room or continued input')
        need(fail.crop((0,330,768,432)).tobytes()!=load('port-beacon').crop((0,330,768,432)).tobytes(),
             'missing retry feedback')
    return results


def verify_official(root,live):
    ref=golden()
    rows=read(root/'reference.json')
    need(rows['events']==ref['events'],'stock event baseline changed')
    names=set(ref['images']) if live else set()
    need({p.stem for p in root.glob('*.png')}==names,'native screenshot set')
    if live:
        need(rows['viewport']==ref['size'] and rows['method']==ref['method'] and
             rows['driver'].startswith('opengl3'),'native renderer or viewport')
    return dict(events=len(rows['events']),images={k:compare_image(root,k,ref,True) for k in sorted(names)})


def verify_esm(path,ref,split=True):
    rows=read(path)
    need([r['rate'] for r in rows]==([8,60,120,60] if split else [8,60,120]),(path,'rate matrix'))
    for row in rows:
        need(row['events']==ref['events'] and row['playCount']==1,(path,'event mismatch',row['rate']))
        need(not any(p.startswith('packs/') for p in row['mainReads']),(path,'late asset on startup'))
        if split:
            need(row['after']['reef']['users']==0 and row['after']['reef']['phase']=='idle',(path,'retained'))
    if split:
        need([f['kind'] for f in rows[-1]['faults']]==['offline','corrupt'],(path,'fault matrix'))
        need('checksum' in rows[-1]['faults'][-1]['error'],(path,'checksum guard'))
    return len(rows)*len(ref['events'])


def verify_archive(folder):
    report=read(folder/'report/packages.json')
    target=report['target']
    root=folder/'payload'
    actual={p.relative_to(root).as_posix():p for p in root.rglob('*') if p.is_file()}
    with zipfile.ZipFile(folder/'export.zip') as z:
        need(len(z.namelist())==len(actual) and set(z.namelist())==set(actual),(folder,'archive layout'))
        for k,p in actual.items():need(z.read(k)==p.read_bytes(),(folder,k,'archive drift'))
    boot='game.mjs' if target=='module' else 'game.js'
    source=actual[boot].read_bytes()
    need(b'WebAssembly' not in source and b'data:image' not in source and b'Permission is hereby granted' in source,
         (folder,'runtime or asset policy'))
    need(not any(k.endswith(('.pck','.wasm','.gd','.tscn')) for k in actual),'unexpected source payload')
    plan=read(folder/'report/linked.json')
    manifest=plan['package_manifest']
    modules=read(folder/'report/modules.json')
    need('dist/packages.js' in modules and (('hosts/packages.mjs' in modules)==(target!='module')),(folder,'missing loader'))
    for host in ('browser','douyin','wechat','taptap'):
        need(('hosts/'+host+'.mjs' in modules)==(host==target),(folder,'host bleed',host))
    need(set(manifest['assets'])=={k for k,r in report['files'].items() if 'notice' not in r['roles']},'manifest completeness')
    main=0
    for k,row in report['files'].items():
        name=row['path']
        need(name in actual and sha(actual[name].read_bytes())==row['sha256'],(folder,name,'content drift'))
        need(row['bytes']==actual[name].stat().st_size,(name,'bytes'))
        if k in manifest['assets']:
            owner='main' if row['package'] in manifest.get('startup',()) else row['package']
            need(manifest['assets'][k]['path']==name and k in manifest['packages'][owner]['assets'],(name,'routing'))
        if row['package']=='main':main+=row['bytes']
        if 'tiles' in row['roles'] or ('font' in row['roles'] and row['path'].endswith('.bin')):
            need(actual[name].read_bytes() not in source,(name,'inlined data'))
    members=[]
    for name,t in report['packages'].items():
        entries=t['files'];members+=entries
        need(sum(actual[p].stat().st_size for p in entries)==t['bytes'],(folder,name,'size mismatch'))
        need(all(p.startswith(t['root']) and (name!='main' or not p.startswith('packs/')) for p in entries),(folder,name,'group routing'))
    need(sorted(members)==sorted(actual),(folder,'unaccounted payload'))
    need(report['main_bytes']==report['packages']['main']['bytes'] and
         report['total_bytes']==sum(p.stat().st_size for p in actual.values()),'archive budget')
    need(report.get('startup',[])==manifest.get('startup',[]) and
         report['startup_bytes']==report['main_bytes']+sum(report['packages'][n]['bytes']
         for n in report.get('startup',())),'startup budget')
    if target in ('douyin','wechat','taptap'):
        config=read(root/'game.json')
        need(config.get('subpackages',[])==report['subpackages'],(folder,'game.json'))
        for item in report['subpackages']:need(item['root']+'game.js' in actual,'missing subpackage entry')
    return dict(digest=report['logical_digest'],total=report['total_bytes'],main=report['main_bytes'],
        code=len(source),main_assets=main,archive=(folder/'export.zip').stat().st_size,
        zip_sha256=sha((folder/'export.zip').read_bytes()))
