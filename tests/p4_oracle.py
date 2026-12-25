"""Check one shared input plan in stock Godot and the handwritten runtime API."""
import sys,json,random,shutil,subprocess,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,STOCK,CACHE,invoke,save,sha,PIN


def plan():
    rng=random.Random(6193)
    def item(center):
        return [*center,rng.randrange(-30,31)/10,rng.choice([1,-1,0.5,1.5]),
                rng.choice([1,-1,0.5,1.5]),rng.randrange(3,27),rng.randrange(3,27),
                rng.randrange(-6,7),rng.randrange(-6,7)]
    unit=[0,0,0,1,1,20,20,0,0]
    cases=[[unit,[x,y,*unit[2:]],1,1] for x,y in
           [(0,0),(20,0),(20,20),(-20,20),(20.25,20),(19.75,20),(0,20.25),(0,19.75)]]
    for i in range(248):
        bit=rng.randrange(32)
        layer=1<<bit
        mask=layer if i%5 else 1<<((bit+1)%32)
        cases.append([item([0,0]),item([rng.randrange(-27,28),rng.randrange(-24,25)]),mask,layer])
    return dict(cases=cases,shifts=[[0,0],[18,9],[-12,4],[0,0],[-6,-10],[16,8],[0,0],[90,90]],
                thresholds=[0,0.1,0.2,0.5,0.875,1],
                amounts=[-1,-0.999,-0.875,-0.6,-0.5,-0.49,-0.2,-0.1,-0.01,0,
                         0.01,0.1,0.2,0.49,0.5,0.6,0.875,0.999,1,0,-1,1,0],
                seeds=[str(i) for i in (0,101,-50,2**32-1,2**32,1-2**53,2**53-1)],draws=4096)


def verify():
    with tempfile.TemporaryDirectory(prefix='oracle-',dir=CACHE) as temp:
        root=Path(temp);src=root/'project';src.mkdir()
        (src/'project.godot').write_text('config_version=5\n[application]\nconfig/name="Probe"\n','utf8')
        shutil.copyfile(HOME/'tests/p4_oracle.gd',src/'probe.gd')
        save(src/'probe.json',plan())
        invoke(STOCK,src,root/'profile',['--script','res://probe.gd','--fixed-fps','60','--quit-after','15'])
        proc=subprocess.run(['node',HOME/'tests/p4_oracle.mjs',src],cwd=HOME,timeout=60,capture_output=True)
        if proc.returncode:raise ValueError((proc.stdout+proc.stderr).decode('utf8','replace')[:1500])
        stats=json.loads(proc.stdout)
        stats.update(planSha256=sha((src/'probe.json').read_bytes()),version=PIN['commit'])
        return stats


if __name__=='__main__':
    report=verify()
    if len(sys.argv)>1:save(Path(sys.argv[1]),report)
    print(report)
