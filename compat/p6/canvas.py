"""Pair ordinary stock scenes with their exported, unmodified local payloads."""
import os,shutil,tempfile,subprocess
from pathlib import Path
from evidence import BASE,HOME,need,read,save,sha,bitmap
from source import CACHE,stage,toolcheck,invoke,STOCK,PIN
from cli import build_payload
from PIL import ImageChops


def native(project,dest,size,steps):
    toolcheck()
    dest.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=CACHE,prefix='graphics-') as temp:
        src=Path(temp)/'src'
        user=Path(temp)/'user'
        stage(project,src)
        invoke(STOCK,src,user,['--editor','--import'])
        shutil.copyfile(BASE/'canvas.gd',src/'__observe.gd')
        save(src/'.godot/steps.json',steps)
        cmd=[STOCK,'--path',src,'--script','res://__observe.gd','--log-file',dest/'window.log',
             '--position','-12000,-12000','--resolution','%dx%d'%tuple(size),'--max-fps','90',
             '--rendering-method','gl_compatibility','--disable-vsync','--audio-driver','Dummy',
             '--verbose','--quit-after','1500']
        proc=subprocess.run(cmd,cwd=src,capture_output=True,timeout=70,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),
                            env=dict(os.environ,APPDATA=str(user),LOCALAPPDATA=str(user)))
        log=(proc.stdout+proc.stderr).decode('utf8','replace')
        (dest/'stdout.log').write_text(log,'utf8')
        errors=[s for s in log.splitlines() if 'ERROR:' in s]
        need(proc.returncode==0 and not errors and PIN['editor_version'] in log,(errors[:5],log[-650:]))
        backend=read(src/'.godot/backend.json')
        need(backend['method']=='gl_compatibility' and backend['driver'].startswith('opengl3') and backend['size']==size,backend)
        save(dest/'backend.json',backend)
        for step in steps:
            key=step['name']+'.png'
            shutil.copyfile(src/'.godot'/key,dest/key)


def verify(folder,size,steps,names,peak=1):
    pairs={}
    for step in steps:
        key=step['name']+'.png'
        expected=bitmap(folder/'stock'/key,size)
        row={'native':sha(expected.tobytes())}
        for target in names:
            got=bitmap(folder/target/'images'/key,size)
            diff=ImageChops.difference(expected,got)
            maximum=max(ch[1] for ch in diff.getextrema())
            row[target]=dict(max_channel=maximum,digest=sha(got.tobytes()))
            need(maximum<=peak,(key,target,maximum,diff.convert('RGB').getbbox()))
        pairs[step['name']]=row
    return pairs


def visuals(project,out,ir,files,steps,backends=('canvas2d','webgl2'),peak=1):
    size=[ir['project'][k] for k in ('width','height')]
    native(project,out/'stock',size,steps)
    jobs=[]
    for renderer in backends:
        folder=out/renderer
        folder.mkdir()
        build_payload(folder,'browser',ir,files,renderer)
        jobs.append(dict(root=str(folder/'payload'),dest=str(folder/'images'),width=size[0],height=size[1],steps=steps))
    save(out/'jobs.json',jobs)
    subprocess.run(['node',BASE/'canvas.cjs',out/'jobs.json'],cwd=HOME,timeout=90,check=True)
    data=verify(out,size,steps,backends,peak)
    save(out/'pixels.json',data)
    print('visual events',len(data),'backends',backends)
    return data
