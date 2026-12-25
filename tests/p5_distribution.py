"""Cross-check the release plugin with the CLI, then inspect local mini-game assets."""
import os
from p5_shared import HOME, Path, sys, read, save
from cli import project_build, tree_hash
from editor import verify_editor
from douyin_assets import verify_assets


def run(out):
    src=HOME/'examples/route-lab'
    out.mkdir(exist_ok=False,parents=True)
    sdk=tree_hash()[0]
    packages={}
    for target in ('douyin','browser'):
        work=out/target
        built=project_build(src,work,target,renderer='webgl2')
        assert built['status']=='built',built['issues']
        assert built['toolchain']==sdk and 'dist/webgl.js' in built['modules'] and 'dist/raster.js' not in built['modules']
        files=built['files']
        packages[target]=dict(sha256=built['archive'],zip_bytes=(work/'export.zip').stat().st_size,
            files=files,bytes=sum(f['bytes'] for f in files.values()),features=built['features'])
    assert read(out/'douyin/report/linked.json')==read(out/'browser/report/linked.json')
    archive=out/'douyin/export.zip'
    verify_editor(src,archive,out/'editor.json',renderer='webgl2')
    assert read(out/'editor.json')['same_as_cli'] and read(out/'editor.json')['sdk']==sdk
    files=packages['douyin']['files']
    assert all(not f.endswith(('.wasm','.pck','.gd','.tscn','.map')) for f in files)
    assert len([k for k in files if k.endswith('.png')])>=2
    assert b'data:image/png' not in (out/'douyin/payload/game.js').read_bytes()
    compiler=os.environ.get('GDMINI_RSPUCK')
    assets=verify_assets(archive,compiler) if compiler else None
    if compiler:
        assert assets['verified']['standalone']==assets['verified']['nested']==len(assets['assets'])>=2
    assert tree_hash()[0]==sdk,'SDK changed during export'
    save(out/'summary.json',dict(status='pass',sdk=sdk,plugin_matches=True,targets=packages,compiler=assets))
    print('PASS stock plugin and CLI identical',packages['douyin']['zip_bytes'],'bytes',
          'Douyin compiler checked' if compiler else 'Douyin compiler not configured')


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
