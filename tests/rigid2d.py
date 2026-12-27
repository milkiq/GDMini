"""Exercise authored and scripted 2D dynamics against the pinned Godot runtime."""
import copy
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

PROJECT = TESTS / 'rigid2d'


def native(folder):
    scene = folder / 'native'
    source.stage(PROJECT, scene)
    script = scene / 'main.gd'
    script.write_text(script.read_text('utf8') +
        '\n    if tick == 12:\n        print("RIGID ", JSON.stringify(reports))\n        get_tree().quit()\n', 'utf8')
    log = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '14'])
    results = [json.loads(line[6:]) for line in log.splitlines() if line.startswith('RIGID ')]
    assert len(results) == 1, log[-1800:]
    rows = results[0]
    assert rows[0][:4] == [True, True, -1, 60] and rows[1] == [False, 10], rows[:4]
    assert rows[-2][5:7] == [11, 1] and rows[-1][0] > 0, rows[-3:]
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
        for(let i=0;i<12;i++)game.tree.physicsStep()
        console.log(JSON.stringify(room.reports))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert result.returncode == 0, result.stderr.decode('utf8', 'replace')[-1600:]
    return json.loads(result.stdout)


def compare(actual, expected):
    assert len(actual) == len(expected), (len(actual), len(expected), actual[-5:], expected[-5:])
    count = 0
    for i, (row, reference) in enumerate(zip(actual, expected)):
        assert len(row) == len(reference), (i, row, reference)
        for column, (a, b) in enumerate(zip(row, reference)):
            if isinstance(b, bool):
                assert a is b, (i, row, reference)
            else:
                # Only the two kinematic TOI distances use the existing
                # backend's continuous fraction, versus Godot's binary search.
                distance = (i == 0 and column == 7) or (len(row) == 6 and i > 4 and column == 1)
                tol = .004 if distance else 2e-4
                assert type(a) in (int, float) and math.isclose(a, b, abs_tol=tol), (i, row, reference)
            count += 1
    return count


def run(folder):
    expected = native(folder)
    raw, trace, issues = source.extract(PROJECT)
    assert not issues, issues
    ir, files, issues = link(PROJECT, raw, trace)
    assert not issues, issues
    features = {item['id'] for item in ir['features']}
    assert {'rigid', 'animatable', 'moving_platform', 'physics_server', 'physics_material'} <= features, features
    for case, code in [('mass','RIGID_PARAMETER'), ('continuous_cd','RIGID_PARAMETER'),
                       ('bounce','PHYSICS_MATERIAL'), ('velocity','MOVING_PLATFORM')]:
        data = copy.deepcopy(raw)
        nodes = {n['path']: n for n in data['scenes']['res://main.tscn']['nodes']}
        if case == 'bounce':
            data['catalog']['res://surface.tres']['bounce'] = 2.0
        elif case == 'velocity':
            nodes['./Belt']['props'].append(['constant_angular_velocity', 'invalid'])
        else:
            nodes['./Body']['props'].append([case, -1])
        try:
            _, _, errors = link(PROJECT, data, trace)
        except source.Unsupported as error:
            errors = [error.issue]
        assert any(item['code'] == code for item in errors), (case, errors)
    for backend in ('planck', 'rapier'):
        output = folder / backend
        output.mkdir()
        build_payload(output, 'module', ir, files, physics=backend)
        actual = replay(output)
        count = compare(actual, expected)
        print('PASS', backend, count, 'native/JS checks for forces, sleep, contacts, platforms, server motion')
    small = project_build(TESTS / 'fixtures/physics', folder / 'small', 'wechat')
    assert small['status'] == 'built', small['issues']
    for name in ('rigid-body', 'rigid-step', 'physics-server', 'moving-platform', 'physics-material'):
        assert 'dist/' + name + '.js' not in small['modules'], name
    print('PASS unused dynamic simulation removed from a character-only mini-game')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='rigid-2d-', dir=base) as directory:
        run(Path(directory))
