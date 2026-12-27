"""Round-trip synchronized atlas animation, sparse patterns and tile physics."""
from copy import deepcopy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import build_payload, project_build
from link import link


def stage(folder):
    # Reuse the existing atlas and its original cell/region dimensions.
    source.stage(TESTS / 'fixtures/tiles', folder)
    for filename in ('layer.gd', 'main.tscn', 'tiles.tres'):
        shutil.copyfile(TESTS / 'tile_features' / filename, folder / filename)


def native(folder):
    scene = folder / 'native'
    stage(scene)
    script = scene / 'layer.gd'
    script.write_text(script.read_text('utf8') +
        '\n    if tick == 6:\n        print("TILE ", JSON.stringify(reports))\n        get_tree().quit()\n', 'utf8')
    source.invoke(source.STOCK, scene, folder / 'import', ['--editor', '--import'])
    log = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '9'])
    rows = [json.loads(row[5:]) for row in log.splitlines() if row.startswith('TILE ')]
    assert len(rows) == 1, rows
    rows = rows[0]
    assert rows[9] == [2, 11, 4, 2, 3, 6, 2, 0], rows[9]
    assert rows[16] == [8, 1, 1] and rows[17][5:11] == ['coral', 4, 5.5, -2.25, 'star', 2]
    # The old negative fixture was a two-frame atlas and a three-vertex
    # polygon. Test both, and sample either side of all eight orientations.
    assert rows[19] == [1, False, 1, 3, -2, 1, 2], rows[19]
    for i in range(8):
        assert rows[20+i*2:22+i*2] == [[True, True, i, 2, True], [False]], rows
    assert rows[36:39] == [[True, True, -2, 3, True], [False], [False]], rows
    assert rows[39] == [3, True, 1.5, 60, 2], rows[39:]
    assert rows[40:48] == [[i, True, False] for i in range(8)], rows[40:48]
    assert rows[48] == [True, False] and rows[49] == [True, True, 60, 0] and rows[50] == [True]*4, rows[48:]
    assert rows[-2:] == [[True, 60, 6], [True, 60, 7]], rows[-2:]
    return rows


def replay(output):
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        import {readFileSync} from 'node:fs'
        const path=pathToFileURL(process.argv[1])
        const api=await import(path)
        if(api.initRapier){
          const bytes=readFileSync(new URL('rapier_wasm2d_bg.wasm',path))
          await api.initRapier(async imports=>(await WebAssembly.instantiate(bytes,imports)).instance.exports)
        }
        const stage=api.instantiateScene(),board=api.entryNode(stage),game=api.createGame(stage)
        for(let i=0;i<6;i++)game.tree.physicsStep()
        const frames=[]
        for(const delta of [0,.6,.5,1,.5,.5]){
          game.tree.process(delta)
          const commands=[]
          board.drawCommands([1,0,0,1,0,0],commands)
          frames.push(commands.filter(c=>c.offset.y===3).map(c=>c.texture.source))
        }
        console.log(JSON.stringify({reports:board.reports,frames}))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert not proc.returncode, proc.stderr.decode('utf8', 'replace')[-1300:]
    return json.loads(proc.stdout)


def negatives(src, raw, trace):
    for expected in ('TILE_ANIMATION', 'TILE_PATTERN', 'TILE_METADATA', 'POLYGON_PIECES','TILE_PHYSICS'):
        data = deepcopy(raw)
        spec = data['catalog']['res://tiles.tres']
        sources = {s['id']:s for s in spec['sources']}
        tiles = {tuple(t['coords']):t for t in sources[7]['tiles']}
        triangle = tiles[1, 1]['alternatives'][0]
        if expected == 'TILE_ANIMATION':
            sources[12]['tiles'][0]['animation']['separation'] = [40, 0]
        elif expected == 'TILE_PATTERN':
            data['catalog'][spec['patterns'][0]]['cells'][0] = -2
        elif expected == 'TILE_METADATA':
            triangle['custom'][2] = [5, [1]]
        elif expected == 'TILE_PHYSICS':
            triangle['motion'] = [[0,'invalid',0,0]]
        else:
            triangle['outlines'][0]['pieces'] = [[0, 1, 12]]
        try:
            _, _, issues = link(src, data, trace)
        except source.Unsupported as error:
            issues = [error.issue]
        assert any(issue['code'] == expected for issue in issues), (expected, issues)
    print('PASS invalid atlas frame, pattern coordinates, metadata and polygon partition rejected')


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='tile-features-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        src = folder / 'scene'
        stage(src)
        raw, trace, issues = source.extract(src)
        assert not issues, issues
        ir, files, issues = link(src, raw, trace)
        assert not issues, issues
        features = {entry['id'] for entry in ir['features']}
        assert {'tile_animation', 'tile_polygons', 'tile_metadata', 'tile_patterns', 'tile_bodies',
                'one_way','tile_surfaces','moving_platform'} <= features
        negatives(src, raw, trace)
        for backend in ('planck', 'rapier'):
            out = folder / backend
            out.mkdir()
            payload = build_payload(out, 'module', ir, files, physics=backend)
            assert sum(k.endswith('.png') for k in payload) == 1
            actual = replay(out)
            assert len(actual['reports']) == len(expected)
            for i, (row, reference) in enumerate(zip(actual['reports'], expected)):
                assert row == reference and all(isinstance(a, bool) == isinstance(b, bool)
                                                for a, b in zip(row, reference)), (i, row, reference)
            # Regions come from the native TileSetAtlasSource. These frame
            # indices follow the two clips' respective speed and durations.
            regions = expected[10:14]
            assert actual['frames'] == [[regions[a], regions[b]]
                for a, b in [(0, 0), (0, 1), (1, 1), (0, 2), (0, 3), (1, 0)]], actual['frames']
            print('PASS', backend, sum(map(len, expected)), 'native/JS tile values and 12 atlas frame samples')
        small = project_build(TESTS / 'fixtures/tiles', folder / 'small', 'wechat')
        assert small['status'] == 'built', small['issues']
        for module in ('tile-pattern', 'tile-animation', 'tile-details','tile-surface'):
            assert 'dist/' + module + '.js' not in small['modules'], small['modules']
        print('PASS static maps exclude unused pattern, metadata and animation modules')


if __name__ == '__main__':
    main()
