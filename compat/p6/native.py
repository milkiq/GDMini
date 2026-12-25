"""Live Godot 4.8 reference. Only captures in the caller's run directory."""
import json, os, shutil, subprocess, sys, tempfile
from pathlib import Path

BASE=Path(__file__).resolve().parent
HOME=BASE.parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import STOCK, CACHE, invoke, read, save, stage, toolcheck, PIN, sha


def capture(out,visual=True):
    toolcheck()
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=False)
    spec=read(BASE/'islands.json')
    with tempfile.TemporaryDirectory(dir=CACHE,prefix='islands-') as tmp:
        src=Path(tmp)/'src'
        profile=Path(tmp)/'profile'
        stage(HOME/'examples/island-hop',src)
        invoke(STOCK,src,profile,['--editor','--import'])
        shutil.copyfile(BASE/'islands.gd',src/'observe.gd')
        save(src/'.godot/steps.json',spec)
        args=['--script','res://observe.gd','--quit-after','2000']
        if visual:
            cmd=[STOCK,'--path',src,'--log-file',out/'reference.log',*args,
                 '--position','-12000,-12000','--resolution','768x432','--max-fps','120',
                 '--rendering-method','gl_compatibility','--disable-vsync','--audio-driver','Dummy',
                 '--verbose','--','--visual']
            proc=subprocess.run(cmd,env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                                cwd=src,capture_output=True,timeout=95,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            log=(proc.stdout+proc.stderr).decode('utf8','replace')
            (out/'stdout.log').write_text(log,'utf8')
            errors=[line for line in log.splitlines() if 'ERROR:' in line]
            assert proc.returncode==0 and not errors and PIN['editor_version'] in log,(proc.returncode,errors[:8],log[-660:])
        else:
            invoke(STOCK,src,profile,args)
        data=read(src/'.godot/islands.json')
        assert len(data['events'])==len(spec['events']) and data['events'][-1]['stars']==2,data
        if visual:
            assert data['driver'].startswith('opengl3') and data['method']=='gl_compatibility'
            assert data['viewport']==spec['size']
            for step in spec['events']:
                name=step['name']+'.png'
                shutil.copyfile(src/'.godot'/name,out/name)
        save(out/'reference.json',data)
        return data


if __name__=='__main__':
    from evidence import verify_official
    root=Path(sys.argv[1])
    visual='--headless' not in sys.argv
    capture(root,visual)
    checked=verify_official(root,visual)
    save(root/'verification.json',checked)
    print('official',checked['events'],'events',len(checked['images']),'images')
