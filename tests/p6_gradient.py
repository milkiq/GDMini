"""Stock gradient pixels and a compiled GDScript color change in four fill modes."""
import argparse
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


def compare(work,render):
    project=work/'gradient-probe'
    stage(HOME/'tests/p6_gradient',project)
    invoke(STOCK,project,work/'user',['--editor','--import'])
    invoke(STOCK,project,work/'user',['--script','res://reference.gd','--quit-after','10'])
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events)
    assert not issues,issues
    assert {'gradient_texture','curves','resources'}<={f['id'] for f in ir['features']}
    assert len(files)==4
    for path,desc in ir['textures'].items():
        assert desc['gradient']['path']=='res://view.tscn::Palette'
        assert desc['gradient']['path'] in ir['graph'][path]['preloads']
    (work/'gradient.mjs').write_text(compile_js(ir),encoding='utf8')
    for file,data in files.items():
        (work/file).parent.mkdir(parents=True,exist_ok=True)
        (work/file).write_bytes(data)
    subprocess.run(['node',HOME/'tests/p6_gradient.mjs',work, *(['--native-window'] if render else [])],
                   cwd=HOME,check=True,timeout=80)
    for case,expected in [('disabled','MODULE_DISABLED'),('layout','TEXTURE_GRADIENT'),('ref','TEXTURE_GRADIENT')]:
        bad=deepcopy(raw)
        gradient=next(iter(bad['textures'].values()))['gradient']
        if case=='layout':gradient['shape'][0]=7
        if case=='ref':gradient['path']='res://view.tscn'
        try:issues=link(project,bad,events,('gradient_texture',) if case=='disabled' else ())[2]
        except Unsupported as exc:issues=[exc.issue]
        assert any(e['code']==expected for e in issues),(case,expected,issues)
    print('3 gradient texture rejection checks passed.')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--native-window',action='store_true')
    args=parser.parse_args()
    root=Path(os.environ.get('GDMINI_IMAGES_WORK',HOME/'.work/p6-a')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gradient-',dir=root) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp),args.native_window)
