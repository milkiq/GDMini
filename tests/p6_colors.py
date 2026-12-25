"""Exercise the numerical helpers independently of the GDScript call emitter."""
from pathlib import Path
import os
import random
import shutil
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import API,read,save,invoke,STOCK


def compare(work):
    p=work/'oracle'
    p.mkdir()
    (p/'project.godot').write_text('config_version=5\n',encoding='utf8')
    shutil.copyfile(HOME/'tests/p6_colors.gd',p/'oracle.gd')
    colors=next(c for c in read(API)['builtin_classes'] if c['name']=='Color')
    cases=[]
    for spec in colors['constants']:
        name=spec['name']
        for text in (name,name.lower(),name.replace('_','-')," '."+name.replace('_',' .')+' '):
            cases.append(['string',text])
    for value in ('','#','#f','#012','#fCa','abcd','#CDa3','123abc','#11223344','ffffffff','0000',
                  'n/a','12345','bad!',' 123 ','123\n','_#fff','transparent','RED\t','gray','grey',
                  'r.e-d','purple','webpurple','blue/green','中文','__proto__','constructor','toString'):
        cases.append(['string',value])
    rng=random.Random(487)
    for packed in [0,-1,511,512,1023,1<<18,-(1<<31),1<<31,1<<32,(1<<32)+230,0x7fffffff,0xffffffff]:
        cases.append(['rgbe9995',packed])
    for exponent in range(32):
        for _ in range(9):
            cases.append(['rgbe9995',(exponent<<27)|rng.getrandbits(27)])
    for method in ('hsv','ok_hsl'):
        for h in (-1.125,-.5,-.125,0,1/6,2/6,.5,4/6,5/6,1,2.125):
            cases.append([method,h,.4,.5])
            for s in (0,.25,.79999,.8,.80001,1):
                for v in (0,.001,.15,.5,.85,.999,1):
                    cases.append([method,h,s,v,(-.5,0,.35,1.25)[rng.randrange(4)]])
        for _ in range(2048):
            cases.append([method,rng.random(),rng.random(),rng.random(),rng.random()])
    cases.extend([['hsv',.7,1.25,1.5,-1],['hsv',-.8,-.5,.9],['ok_hsl',.1,1.1,.5]])
    save(p/'cases.json',cases)
    invoke(STOCK,p,work/'user',['--script','res://oracle.gd','--quit-after','10'])
    subprocess.run(['node',HOME/'tests/p6_colors.mjs',work],cwd=HOME,check=True)


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='colors-',dir=base) as folder:
        compare(Path(folder))
