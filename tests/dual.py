"""The oracle is consumed only by tests. No sample or reference data is supplied to the compiler."""
import sys,subprocess,math,json,tempfile,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import CACHE,HOME,STOCK,stage,shutil,invoke,save,read
def dual(src,module,queries):
    with tempfile.TemporaryDirectory(dir=CACHE,prefix='reference-') as d:
        root=Path(d);project=root/'input';stage(src.resolve(),project)
        cache=project/'.godot';cache.mkdir()
        if 'run/main_scene="uid://' in (project/'project.godot').read_text('utf-8-sig'):
            # A clean copy has no import cache. Ask the original editor to index its UIDs.
            invoke(STOCK,project,root/'user',['--editor','--import'])
        else:
            (cache/'global_script_class_cache.cfg').write_text('list=Array[Dictionary]([])\n','utf8')
        save(cache/'oracle.json',queries)
        shutil.copyfile(HOME/'tests/native.gd',project/'observe.gd')
        invoke(STOCK,project,root/'profile',['--script','res://observe.gd','--fixed-fps','60','--quit-after',str(queries['ticks']+12)])
        expected=[c['value'] for c in queries['checks']]
        native=read(cache/'native.json')
        js=json.loads(subprocess.check_output(['node',HOME/'tests/observe.mjs',module.resolve(),cache/'oracle.json'],cwd=HOME,text=True,timeout=15))
        assert len(expected)==len(native)==len(js)
        match=lambda a,b:all(math.isclose(float(x),float(y),rel_tol=0,abs_tol=.0005) for x,y in zip(a,b))
        assert match(expected,native) and match(native,js),(expected,native,js)
        return dict(ticks=queries['ticks'],expected=expected,official=native,generated=js,match=True)
def oracle(ticks,*tuples):
    return {'ticks':ticks,'checks':[dict(node=p,key=k,value=v) for p,k,v in tuples]}
cases={
 'flight':oracle(60,('.', 'position.x',60),('.', 'speed',60)),
 'meter':oracle(60,('.', 'total',9)),
 'switch':oracle(60,('.','beats',2),('Marker','position.x',190),('Marker','rotation',.5),('Goal','position.x',380)),
}
