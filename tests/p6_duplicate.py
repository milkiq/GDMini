"""Stock 4.8 comparison for live Node.duplicate state and scene templates."""
from copy import deepcopy
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
import ui
from source import stage,invoke,STOCK,Unsupported
from link import link
from emit import compile_js
from node_duplicate import _NATIVE


def compare(work):
    project=work/'probe'
    stage(HOME/'tests/p6_duplicate',project)
    source.save(project/'profiles.json',sorted(_NATIVE))
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','20'])
    storage=source.read(project/'.godot/storage.json')
    for native,fields in _NATIVE.items():
        keys=fields.split()
        assert [key for key in storage[native] if key in keys]==keys,(native,storage[native],keys)
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,_,issues=link(project,raw,events)
    assert not issues,issues
    assert {'node_duplicate','node_groups','scene_bindings','scripts','collections'}<={f['id'] for f in ir['features']}
    assert ir['duplicate']['scripts']['res://item.gd']==['action','external','score']
    assert not set(ir['duplicate']['native']['Control'])&{'owner','global_position','position','size'}
    source.save(work/'plan.json',{'features':ir['features'],'actions':ir['actions']})
    (work/'duplicate.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_duplicate.mjs',work],cwd=HOME,check=True)
    for case in ('disabled','zero','unknown','dynamic'):
        trace=deepcopy(events)
        body=next(fn['events'] for fn in trace if fn['events'][0].get('function_name')=='make_option')
        if case=='dynamic':
            call=next(e for e in body if e.get('method',{}).get('name')=='duplicate')
            call['arguments']=[dict(i=1,m='member',name='accepted',t='int')]
        elif case!='disabled':
            value=next(e['constant'] for e in body if e.get('constant',{}).get('v')=='7')
            value['v']='0' if case=='zero' else '47'
        try:issues=link(project,deepcopy(raw),trace,('node_duplicate',) if case=='disabled' else ())[2]
        except Unsupported as exc:issues=[exc.issue]
        expected='MODULE_DISABLED' if case=='disabled' else 'NODE_DUPLICATE_FLAGS'
        assert any(e['code']==expected for e in issues),(case,issues)
    print(len(storage),'native ClassDB storage profiles and 4 negative compiler checks passed.')


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='duplicate-',dir=base) as folder:
        source.CACHE=ui.CACHE=Path(folder)
        compare(Path(folder))
