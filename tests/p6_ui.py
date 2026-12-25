"""Stock UI event oracle, disposable UID font and lazy atlas sharing."""
import copy
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
from source import stage, invoke, STOCK, Unsupported
import ui
from link import link
from emit import compile_js
from distribution import arrange

FIXTURE=HOME/'tests/p6_ui'
RULES={'version':1,'packages':[{'name':'extra','roots':['res://extra.tscn']}]}


def capture(project,profile):
    stage(FIXTURE,project)
    invoke(STOCK,project,profile,['--script','res://seed.gd','--quit-after','6'])
    invoke(STOCK,project,profile,['--editor','--import'])
    uid=re.search(r'uid="([^"]+)"',(project/'sample.ttf.import').read_text('utf8'))[1]
    with (project/'project.godot').open('a',encoding='utf8') as f:
        f.write('\n[gui]\ntheme/custom_font="'+uid+'"\n[gdmini]\nlazy_resources=["res://extra.tscn"]\n')
    invoke(STOCK,project,profile,['--script','res://reference.gd','--quit-after','60'])


def failed_import(work):
    cfg=work/'project.godot'
    payload=(b'config_version=5\r\n[gui]\r\ntheme/custom_font = "uid://aa"\r\ntheme/custom_font.mobile="other"\r\n'
             b'[other]\r\ntheme/custom_font="unchanged"\r\n')
    cfg.write_bytes(payload)
    def fail(*args,**kwargs):
        assert cfg.read_bytes()==payload.replace(b'theme/custom_font = "uid://aa"\r\n',b'')
        raise RuntimeError('interrupt')
    with patch.object(source,'invoke',fail):
        try:
            source.import_assets(work,work/'profile')
        except RuntimeError as e:
            assert str(e)=='interrupt'
        else:
            raise AssertionError('expected a failed import')
    assert cfg.read_bytes()==payload


def compare(work):
    failed_import(work)
    project=work/'source'
    capture(project,work/'profile')
    original=(project/'project.godot').read_bytes()
    raw,events,issues=source.extract(project)
    assert not issues,issues
    assert (project/'project.godot').read_bytes()==original
    ir,files,issues=link(project,raw,events,rules=RULES)
    assert not issues,issues
    assert {'ui_texture_button','ui_panel_container','ui_rich_text'}<={f['id'] for f in ir['features']}
    assert not any(key.endswith(('.ttf','.otf')) for key in files)
    fonts=ir['ui']['fonts']
    assert len(fonts)==3
    main=next(f for f in fonts if '|Level One' in f['runs'])
    late=next(f for f in fonts if '|Level Two ~' in f['runs'])
    assert any('outline' in f and f['outline'] for f in fonts)
    assert '|Level Two ~' not in main['runs']
    assert '|Only ?' not in main['runs'] and '|Only ?' in late['runs']
    assert set(late['pages']) & set(main['pages'])
    assert set(late['pages']) - set(main['pages'])
    linked,physical,report=arrange(ir,files,RULES,'browser')
    for key in set(late['pages'])-set(main['pages']):
        assert report['files'][key]['package']=='extra'
    for key in main['pages']:
        assert report['files'][key]['package']=='main'
    script=compile_js(linked)
    assert 'Level Two ~' not in str(main['runs'])
    for key,data in physical.items():
        path=work/'payload'/key
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    (work/'ui_game.mjs').write_text(script,'utf8')
    shutil.copyfile(project/'native.json',work/'native.json')
    subprocess.run(['node',HOME/'tests/p6_ui.mjs',work],cwd=HOME,check=True)
    invalid=copy.deepcopy(raw)
    rich=next(n for n in invalid['scenes']['res://view.tscn']['nodes'] if n['type']=='RichTextLabel')
    rich['props'].append(['text','[url]danger[/url]'])
    try:
        link(project,invalid,events,rules=RULES)
    except Unsupported as e:
        assert e.issue['code']=='UI_BBCODE'
    else:
        raise AssertionError('unsupported BBCode accepted')
    print('P6 UI passed, unique glyph pages',len(ir['ui']['images']))


if __name__=='__main__':
    root=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='controls-',dir=root) as temp:
        source.CACHE=ui.CACHE=Path(temp)
        compare(Path(temp))
