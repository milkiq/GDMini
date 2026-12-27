"""Compare native Godot 4.8 direct-space and kinematic queries to both 2D backends."""
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import build_payload, project_build
from link import link


def native(folder):
    scene = folder / 'native'
    source.stage(TESTS / 'physics_queries', scene)
    script = scene / 'main.gd'
    script.write_text(script.read_text('utf8') +
        '\n    if tick == 4:\n        print("QUERY ", JSON.stringify(reports))\n        get_tree().quit()\n', 'utf8')
    lines = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '6'])
    reports = [json.loads(row[6:]) for row in lines.splitlines() if row.startswith('QUERY ')]
    assert len(reports) == 1, reports
    rows = reports[0]
    assert rows[0][4:7] == [1, 90, -1] and rows[15][:2] == [.49609375, .5], rows
    assert rows[-1] == [3, 600, True, True, 250], rows[-1]
    return rows


def replay(output):
    result = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        import {readFileSync} from 'node:fs'
        const path=pathToFileURL(process.argv[1])
        const api=await import(path)
        if(api.initRapier){
          const bytes=readFileSync(new URL('rapier_wasm2d_bg.wasm',path))
          await api.initRapier(async imports=>(await WebAssembly.instantiate(bytes,imports)).instance.exports)
        }
        const stage=api.instantiateScene(),room=api.entryNode(stage),game=api.createGame(stage)
        for(let i=0;i<4;i++)game.tree.physicsStep()
        console.log(JSON.stringify(room.reports))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert result.returncode == 0, result.stderr.decode('utf8', 'replace')[-1300:]
    return json.loads(result.stdout)


def compare(actual, expected):
    assert len(actual) == len(expected), (actual, expected)
    count = 0
    for i, (row, reference) in enumerate(zip(actual, expected)):
        assert len(row) == len(reference), (i, row, reference)
        for a, b in zip(row, reference):
            if isinstance(b, bool):
                assert a is b, (i, row, reference)
            else:
                assert type(a) in (int, float) and math.isclose(a, b, abs_tol=1e-5), (i, row, reference)
            count += 1
    return count


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='physics-queries-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        project = TESTS / 'physics_queries'
        raw, trace, issues = source.extract(project)
        assert not issues, issues
        ir, files, issues = link(project, raw, trace)
        assert not issues, issues
        features = {entry['id'] for entry in ir['features']}
        assert {'space_queries', 'convex_shape', 'segment_shapes', 'shape_tests', 'rid'} <= features, features
        assert 'navigation' not in features and 'space.empty' not in features, features
        for backend in ('planck', 'rapier'):
            output = folder / backend
            output.mkdir()
            build_payload(output, 'module', ir, files, physics=backend)
            modules = source.read(output / 'report/modules.json')
            assert 'dist/physics-query.js' in modules and 'dist/physics-sweep.js' in modules
            assert any('node_modules/planck/' in k for k in modules) == (backend == 'planck')
            assert any('node_modules/@dimforge/rapier2d/' in k for k in modules) == (backend == 'rapier')
            count = compare(replay(output), expected)
            print('PASS', backend, count, 'native/JS ray, point, cast, RID, shape and motion checks')

        small = project_build(TESTS / 'fixtures/physics', folder / 'small', 'wechat')
        assert small['status'] == 'built', small['issues']
        assert 'physics' in small['features'] and 'space_queries' not in small['features']
        assert 'dist/physics-query.js' not in small['modules'], small['modules']
        assert 'dist/physics-sweep.js' not in small['modules'], small['modules']
        print('PASS unused direct-space code removed from a motion-only mini-game')


if __name__ == '__main__':
    main()
