"""Build only the official side of a candidate. No JS reference is read here."""
import os, shutil, subprocess, tempfile
from pathlib import Path
from PIL import Image
from suite import CACHE, STOCK, PIN, HERE, stage, invoke, save, read, require, project, schedule, capture_ids


def check_surface(meta, screen, native, image):
    # VIEWPORT has its own logical framebuffer even when the OS enforces a
    # wider decorated window. CANVAS_ITEMS is rendered into the real window.
    require(len(meta['window'])==2 and all(c>0 for c in meta['window']),meta)
    if native:require(meta['window']==screen,meta)
    with Image.open(image) as frame:
        require(frame.format=='PNG' and list(frame.size)==screen,('wrong Godot framebuffer',image,frame.size,screen))


def capture(spec, dest):
    spec=schedule(spec,reference=True)
    dest.mkdir(parents=True, exist_ok=False)
    screen=spec['size']
    native=spec.get('compare',{}).get('reference')=='native'
    if native:
        screen=[int(c*spec['dpr']+.5) for c in spec['screen']]
    with tempfile.TemporaryDirectory(prefix='official-', dir=CACHE) as d:
        tmp=Path(d)
        src=tmp/'input'
        stage(project(spec),src)
        invoke(STOCK,src,tmp/'import',['--editor','--import'])
        cache=src/'.godot'
        save(cache/'plan.json',spec)
        require(not (src/'__observe.gd').exists(), 'reserved probe path')
        shutil.copyfile(HERE/'observe.gd',src/'__observe.gd')
        profile=tmp/'user'
        profile.mkdir()
        args=[STOCK,'--path',src,'--script','res://__observe.gd','--log-file',tmp/'run.log',
              '--rendering-method','gl_compatibility','--audio-driver','Dummy',
              '--position','-12000,-12000','--resolution','%dx%d'%tuple(screen),
              '--fixed-fps',str(spec['render_hz']),'--disable-vsync','--quit-after',str(spec['frames']+10)]
        proc=subprocess.run(args,cwd=src,capture_output=True,timeout=75,
            env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        log=(proc.stdout+proc.stderr).decode('utf8','replace')
        if proc.returncode or 'ERROR:' in log or PIN['editor_version'] not in log or not (cache/'result.json').exists():
            (dest/'capture.log').write_text(log,'utf8')
            raise RuntimeError(log[-1600:])
        result=read(cache/'result.json')
        meta=result.pop('meta')
        require(meta['renderer']=='gl_compatibility' and meta['driver']!='dummy' and
                meta['physics_hz']==spec['physics_hz'] and meta['version']==PIN['commit'], meta)
        save(dest/'environment.json',meta)
        if 'behavior' in spec:
            commands=sorted(spec.get('keys',[])+spec['inputs'],key=lambda e:e['frame'])
            save(dest/'timeline.json',dict(present_ms=spec['times_ms'][1:],inputs=[
                dict(frame=e['frame'],at_ms=spec['times_ms'][e['frame']-1],down=e['down'],
                     **({'code':e['code']} if 'code' in e else {})) for e in commands]))
        for key,data in result.items():
            save(dest/(key+'.json'),data)
        for n in capture_ids(spec,result['events']):
            name='frame-%04d.png'%n
            check_surface(meta,screen,native,cache/name)
            shutil.copyfile(cache/name,dest/name)
