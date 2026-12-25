"""Compare focus ownership, hidden focus and CanvasItem visibility to stock Godot."""
from copy import deepcopy
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage,invoke,STOCK,Unsupported
from link import link
from emit import compile_js


def compare(work):
    project=work/'focus-probe'
    stage(HOME/'tests/p6_focus',project)
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','20'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'viewports','gui_focus','control','visibility','ui_colors','gui_router'}<={f['id'] for f in ir['features']}
    source.save(work/'plan.json',{'features':ir['features'],'actions':ir['actions']})
    (work/'focus.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_focus.mjs',work],cwd=HOME,check=True)
    for case in ('gui_focus','visibility','mode','ui_colors','gui_router'):
        bad=deepcopy(raw)
        if case=='mode':bad['scenes']['res://view.tscn']['nodes'][1]['props'].append(['focus_mode',-1])
        try:issues=link(project,bad,events,() if case=='mode' else (case,))[2]
        except Unsupported as exc:issues=[exc.issue]
        code='CANVAS_MODE' if case=='mode' else 'MODULE_DISABLED'
        assert any(e['code']==code for e in issues),(case,issues)
    print('5 invalid focus, theme, and visibility profiles rejected.')


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='focus-',dir=base) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp))
