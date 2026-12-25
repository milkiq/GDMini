"""Compare import output with stock Texture2D and verify physical ownership."""
import json
import os
from pathlib import Path
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
from p6_animation import stamp
import source
from source import stage, invoke, STOCK, Unsupported, read
from link import link
from emit import compile_js
from distribution import arrange
from image_files import texture

FIXTURE=HOME/'tests/p6_images'
RULES={'version':1,'packages':[{'name':'garden','roots':['res://next.tscn']}]}


def compare(work):
    project=work/'generated'
    stage(FIXTURE,project)
    stamp(project/'pattern.png',[7,28,140,255])
    with (project/'project.godot').open('a',encoding='utf8') as file:
        file.write('\n[gdmini]\nlazy_resources=["res://next.tscn"]\n')
    invoke(STOCK,project,work/'profile',['--editor','--import'])
    cfg=project/'glyph.svg.import'
    cfg.write_text(cfg.read_text('utf8').replace('svg/scale=1.0','svg/scale=1.5'),'utf8')
    # A same-second reimport can reuse the previous .ctex even though the
    # staged .import changed. A fresh directory has no editor-side cache.
    cold=work/'fresh'
    stage(project,cold)
    project=cold
    invoke(STOCK,project,work/'profile',['--editor','--import'])
    invoke(STOCK,project,work/'profile',['--script','res://reference.gd','--quit-after','8'])
    native=read(project/'.godot/images.json')
    assert native['Icon']==[36,36] and native['Paint']==native['Icon'],native
    raw,events,issues=source.extract(project)
    assert not issues,issues
    ir,files,issues=link(project,raw,events,rules=RULES)
    assert not issues,issues
    textures=ir['textures']
    assert len(files)==4 and len(textures)==5
    assert 'gradient_texture' not in {f['id'] for f in ir['features']}
    assert all('gradient' not in t for t in textures.values())
    assert 'generated' not in json.dumps(textures)
    for label,path in [('Icon','res://glyph.svg'),('Paint','res://view.tscn::Canvas'),('Wash','res://view.tscn::Wash')]:
        desc=textures[path]
        assert native[label]==[desc['width'],desc['height']]
        assert files[desc['asset']]==(project/'.godot'/(label+'.png')).read_bytes()
    assert textures['res://glyph.svg']['asset']==textures['res://view.tscn::Canvas']['asset']
    cloth=textures['res://next.tscn::Cloth']
    assert cloth['repeat']==2 and files[cloth['asset']]==(project/'pattern.png').read_bytes()
    for target in ('browser','douyin','wechat','taptap'):
        linked,payload,report=arrange(ir,files,RULES,target)
        code=compile_js(linked)
        assert 'iVBOR' not in code and 'base64' not in code and 'generated' not in code
        assert all(report['files'][t['asset']]['package']==('garden' if 'next.tscn' in path else 'main')
                   for path,t in textures.items())
        assert sorted(v for k,v in payload.items() if k.endswith('.png'))==sorted(files.values())
    for bad in [dict(kind='svg',png='abc'),dict(kind='other'),dict(kind='diffuse',path='res://../bad.png')]:
        try:texture(project,'res://scratch',{'width':36,'height':36,'generated':bad})
        except Unsupported as exc:assert exc.issue['code'] in ('TEXTURE','ASSET_PATH')
        else:raise AssertionError('malformed texture accepted')
    print('Stock raster parity, bytes:',sum(map(len,files.values())),'unique files:',len(files),'targets: 4')


if __name__=='__main__':
    root=Path(os.environ.get('GDMINI_IMAGES_WORK',HOME/'.work/p6-a')).resolve()
    root.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='images-',dir=root) as temp:
        source.CACHE=Path(temp)
        compare(Path(temp))
