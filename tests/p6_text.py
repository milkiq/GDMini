"""Read nested Resource text through normal GDScript in stock and exported games."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
import source
import ui
from source import stage,invoke,STOCK
from link import link
from emit import compile_js
from distribution import arrange


def verify(work):
    project=work/'input'
    stage(HOME/'tests/p6_text',project)
    # Two distinct resources share a byte payload. The third file is present
    # in the project but not declared or referenced, so it must not ship.
    base=(project/'copy.tres').read_text('utf8')
    for name in ('bonus','mirror','unused'):
        text=base.replace('Atlas','Moon Grove' if name!='unused' else 'Unreachable')
        (project/(name+'.tres')).write_text(text.replace('internal-only','unpublished'),encoding='utf8')
    with (project/'project.godot').open('a',encoding='utf8') as config:
        config.write('\n[gdmini]\nlazy_resources=PackedStringArray("res://bonus.tres","res://mirror.tres")\n')
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','30'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    assert raw['catalog']['res://copy.tres']['kind']=='Resource'
    assert 'res://unused.tres' not in raw['catalog']
    lazy=['res://bonus.tres','res://mirror.tres']
    for rules in (None,{'version':1,'packages':[]},{'version':1,'packages':[{'name':'night','roots':lazy}]}):
        ir,files,issues=link(project,raw,events,rules=rules)
        assert not issues,issues
        jobs={f['size']:f['runs'] for f in ir['ui']['fonts']}
        assert set(jobs)=={14,16,20,22,24}
        for size in (16,20):
            assert '|Atlas' in jobs[size] and '|z7' not in jobs[size]
        assert '|Atlas' in jobs[24] and '|Atlas' not in jobs[22]
        assert '|z7' in jobs[22] and '|z7' not in jobs[24]
        assert '|z7' not in jobs[14] and '|Atlas' not in jobs[14]
        for r in jobs.values():
            assert '|internal-only' not in r and '|not-for-display' not in r
        assert files
        if rules is None:
            source.save(work/'plan.json',{'features':ir['features'],'actions':ir['actions']})
            (work/'book.mjs').write_text(compile_js(ir),encoding='utf8')
            assert 'decodePackageValue' not in compile_js(ir)
            continue
        linked,physical,report=arrange(ir,files,rules,'douyin')
        js=compile_js(linked)
        if not rules['packages']:
            assert 'decodePackageValue' not in js and 'Moon Grove' in js
            continue
        tables=[row for row in report['files'].values() if 'resource' in row['roles']]
        assert len(tables)==1 and tables[0]['resources']==lazy and tables[0]['package']=='night'
        assert 'decodePackageValue' in js and 'Moon Grove' not in js and 'unpublished' not in js
        source.save(work/'late-plan.json',{'features':ir['features'],'actions':ir['actions']})
        (work/'late.mjs').write_text(js,encoding='utf8')
        for path,body in physical.items():
            if not path.startswith('packs/night/'):
                assert b'Moon Grove' not in body and b'unpublished' not in body
            assert b'Unreachable' not in body
            out=work/'payload'/path
            out.parent.mkdir(exist_ok=True,parents=True)
            out.write_bytes(body)
    subprocess.run(['node',HOME/'tests/p6_text.mjs',work],cwd=HOME,check=True)
    subprocess.run(['node',HOME/'tests/p6_text_packages.mjs',work],cwd=HOME,check=True)


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_UI_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='text-',dir=base) as temp:
        source.CACHE=ui.CACHE=Path(temp)
        verify(Path(temp))
