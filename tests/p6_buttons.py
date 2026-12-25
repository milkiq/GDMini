"""A script-only UI factory must work without a pre-authored text node."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
import ui
from source import stage,invoke,STOCK
from link import link
from distribution import arrange
from emit import compile_js


def check_propagation(work,p):
    move=['move',58,18,0]
    down=['mouse',58,18,1]
    up=['mouse',58,18,0]
    cases=[
        ['pass outside owner',1,[move,down,up]],
        ['pass click only',1,[down,up]],
        ['stop outside owner',0,[move,down,up]],
        ['motion outside owner',1,[move,down,['move',61,19,1],up]],
        ['motion back inside',1,[move,down,['move',61,19,1],['move',10,10,1],['mouse',10,10,0]]],
        ['release without motion',1,[['move',10,10,0],['mouse',10,10,1],['mouse',150,80,0]]],
        ['touch outside owner',1,[['touch',58,18,1],['touch',58,18,0]]],
        ['touch into owner',1,[['touch',58,18,1],['drag',10,10,1],['touch',10,10,0]]],
        ['touch release',1,[['touch',10,10,1],['touch',150,80,0]]],
        ['drag outside owner',1,[['touch',10,10,1],['drag',58,18,1],['touch',58,18,0]]],
        ['drag back inside',1,[['touch',10,10,1],['drag',58,18,1],['drag',11,11,1],['touch',11,11,0]]]
    ]
    source.save(p/'actions.json',cases)
    invoke(STOCK,p,work/'user',['--script','res://propagation.gd','--quit-after','20'])
    subprocess.run(['node',HOME/'tests/p6_pass.mjs',work],cwd=HOME,check=True)


def compare(work):
    p=work/'probe'
    stage(HOME/'tests/p6_buttons',p)
    shutil.copyfile(HOME/'tests/p6_ui/seed.gd',p/'seed.gd')
    for ext in ('.tscn','.gd'):
        text=(p/('menu'+ext)).read_text('utf8')
        (p/('bonus'+ext)).write_text(text.replace('menu.gd','bonus.gd').replace('Open','Extra'),encoding='utf8')
    invoke(STOCK,p,work/'user',['--script','res://seed.gd','--quit-after','6'])
    invoke(STOCK,p,work/'user',['--editor','--import'])
    with (p/'project.godot').open('a',encoding='utf8') as config:
        config.write('\n[gui]\ntheme/custom_font="res://sample.ttf"\n[gdmini]\nlazy_resources=["res://bonus.tscn"]\n')
    invoke(STOCK,p,work/'user',['--script','res://reference.gd','--quit-after','20'])
    check_propagation(work,p)
    raw,events,issues=source.extract(p)
    assert not issues,issues
    assert raw['defaultFont']['path']=='res://sample.ttf'
    assert all(n['type']=='Control' for scene in raw['scenes'].values() for n in scene['nodes'])
    for name,rules in [('single',None),('late',{'version':1,'packages':[{'name':'extras','roots':['res://bonus.tscn']}]})]:
        ir,files,issues=link(p,raw,events,rules=rules)
        assert not issues,issues
        types=ir['ui']['constructors']
        assert types['res://menu.gd']['Button']=={'fontIndex':0,'package':'main'}
        assert '|Open 17' in ir['ui']['fonts'][0]['runs']
        if rules:
            assert types['res://bonus.gd']['Button']=={'fontIndex':1,'package':'extras'}
            assert '|Extra 17' in ir['ui']['fonts'][1]['runs']
            assert '|Extra 17' not in ir['ui']['fonts'][0]['runs']
            ir,physical,report=arrange(ir,files,rules,'douyin')
            assert any('font' in row['roles'] and row['package']=='extras' for row in report['files'].values())
            for key,body in physical.items():
                path=work/'payload'/key
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(body)
        source.save(work/(name+'.json'),{'features':ir['features'],'actions':ir['actions']})
        (work/(name+'.mjs')).write_text(compile_js(ir),encoding='utf8')
    subprocess.run(['node',HOME/'tests/p6_buttons.mjs',work],cwd=HOME,check=True)


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='buttons-',dir=base) as folder:
        source.CACHE=ui.CACHE=Path(folder)
        compare(Path(folder))
