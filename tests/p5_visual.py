"""Live event-slice comparison. Stock capture and script behavior are both mandatory."""
import os, shutil, tempfile, subprocess
from pathlib import Path
from PIL import Image, ImageChops
from p5_shared import compare, invoke, HOME, STOCK, stage, TESTS, read, save
from source import PIN, sha


def measure(expected,actual):
    # Compare all channels. RGBA.getbbox() alone would hide RGB-only failures.
    with Image.open(expected) as ref, Image.open(actual) as test:
        assert ref.size==test.size
        a,b=ref.convert('RGBA'),test.convert('RGBA')
    differences=ImageChops.difference(a,b)
    maxima=[band.getextrema()[1] for band in differences.split()]
    pixels=sum(any(c for c in p) for p in differences.getdata())
    return dict(reference=sha(a.tobytes()),actual=sha(b.tobytes()),max_delta=max(maxima),changed=pixels)


def visual(project,dest,tag,steps,expected,width,height,*,max_delta=0):
    native=dest/'godot';native.mkdir()
    with tempfile.TemporaryDirectory(dir=HOME/'.work') as tmp:
        src=Path(tmp)/'project';stage(project,src)
        profile=src.parent/'profile'
        invoke(STOCK,src,profile,['--editor','--import'])
        shutil.copyfile(TESTS/(tag+'_oracle.gd'),src/'__probe.gd')
        command=[STOCK,'--path',src,'--script','res://__probe.gd','--log-file',profile/'image.log',
                 '--rendering-method','gl_compatibility','--audio-driver','Dummy','--verbose','--disable-vsync',
                 '--position','-12000,-12000','--resolution',f'{width}x{height}','--fixed-fps','60','--quit-after','600',
                 '--',steps.read_text('utf8'),'draw']
        env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile),GDMINI_TRACE_FILE='')
        proc=subprocess.run(command,cwd=src,env=env,capture_output=True,timeout=110,
                            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        text=(proc.stdout+proc.stderr).decode('utf8','replace')
        (dest/'render.log').write_text(text,'utf8')
        errors=[s.strip() for s in text.splitlines() if 'ERROR:' in s or 'Parse Error' in s]
        assert proc.returncode==0 and 'Godot Engine v'+PIN['editor_version'] in text and not errors, (proc.returncode,errors,text[-900:])
        compare(read(src/'.godot/probe.json'),expected)
        for file in (src/'.godot').glob('event-*.png'):shutil.copyfile(file,native/file.name)
    assert len(list(native.glob('*.png')))==len(expected)
    subprocess.run(['node',TESTS/'p5_visual.mjs',dest/'payload',dest,TESTS/(tag+'_replay.mjs'),steps],
                   cwd=HOME,check=True,timeout=100)
    results=[]
    for backend in ('canvas2d','webgl2'):
        folder=dest/backend
        compare(read(folder/'states.json'),expected,tolerance=1e-6)
        for i,row in enumerate(expected):
            name=f'event-{i:03d}.png'
            m=measure(native/name,folder/name)
            results.append(dict(renderer=backend,ordinal=i,event=row['label'],**m))
        assert len(list(folder.glob('*.png')))==len(expected)
    save(dest/'pixels.json',results)
    failures=[r for r in results if r['max_delta']>max_delta]
    assert not failures,failures[:3]
    pictures=len({e['reference'] for e in results})
    assert pictures>=4,pictures
    return dict(compared=len(results),distinct=pictures,max_delta=max(e['max_delta'] for e in results),
                changed_pixels=sum(e['changed'] for e in results),threshold=max_delta)
