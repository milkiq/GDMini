"""Author a local Theme with nested margins and RichTextLabel instances."""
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


def compare(work):
    project=work/'theme-probe'
    stage(HOME/'tests/p6_theme',project)
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','60'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'ui_margin_container','fonts','ui_rich_text'}<={f['id'] for f in ir['features']}
    assert {f['size'] for f in ir['ui']['fonts']}=={16,19,20,22,24}
    assert not any(value['kind']=='Theme' for value in raw.get('catalog',{}).values())
    (work/'theme.mjs').write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_theme.mjs',work],cwd=HOME,check=True)
    for name,expected in [('disabled','MODULE_DISABLED'),('orphan','CANVAS_MODE'),('glyph-mode','UI_MODE')]:
        bad=deepcopy(raw)
        if name=='orphan':bad['scenes']['res://view.tscn']['nodes'][0]['props'].append(['layout_mode',2])
        if name=='glyph-mode':bad['scenes']['res://caption.tscn']['nodes'][0]['props'].append(['visible_characters_behavior',4])
        try:issues=link(project,bad,events,('ui_margin_container',) if name=='disabled' else ())[2]
        except Unsupported as exc:issues=[exc.issue]
        assert any(e['code']==expected for e in issues),(name,expected,issues)
    print('3 invalid theme profiles rejected.')


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='theme-',dir=base) as folder:
        source.CACHE=ui.CACHE=Path(folder)
        compare(Path(folder))
