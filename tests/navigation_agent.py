"""Stock/extracted GDScript navigation queries and agent transitions across two regions."""
from copy import deepcopy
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

PROJECT = TESTS / 'navigation_agent'


def native(folder):
    scene = folder / 'native'
    source.stage(PROJECT, scene)
    script = scene / 'main.gd'
    script.write_text(script.read_text('utf8') +
        '\n    if tick == 12:\n        print("AGENT ", JSON.stringify([reports,events]))\n        get_tree().quit()\n', 'utf8')
    lines = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '150'])
    data = [json.loads(row[6:]) for row in lines.splitlines() if row.startswith('AGENT ')]
    assert len(data) == 1, data
    rows, signals = data[0]
    assert rows[0] == [True, True, True, 2, 1, 80, 80, 60], rows[0]
    assert [r[0] for r in rows[1:5]] == [7, 11, 11, 5], rows[:5]
    assert rows[-1][0] == 12 and rows[-1][6:9] == [True, True, True]
    assert [v[1] for v in signals if v[0] == 'finish'] == [4, 9, 12], signals
    assert [v[1] for v in signals if v[0] == 'target'] == [4, 12]
    return data[0]


def replay(output):
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const api=await import(pathToFileURL(process.argv[1]))
        const stage=api.instantiateScene(),room=api.entryNode(stage),game=api.createGame(stage)
        for(let i=0;i<30&&room.tick<12;i++)game.tree.physicsStep()
        console.log(JSON.stringify([room.reports,room.events]))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert proc.returncode == 0, proc.stderr.decode('utf8', 'replace')[-1500:]
    return json.loads(proc.stdout)


def compare(actual, expected, where=()):
    if isinstance(expected, list):
        assert isinstance(actual, list) and len(actual) == len(expected), (where, actual, expected)
        return sum(compare(a, b, (*where, i)) for i, (a,b) in enumerate(zip(actual, expected)))
    if type(expected) is float:
        assert type(actual) in (int,float) and math.isclose(actual, expected, abs_tol=.0001), (where, actual, expected)
    else:
        assert type(actual) is type(expected) and actual == expected, (where, actual, expected)
    return 1


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='navigation-agent-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        raw, trace, issues = source.extract(PROJECT)
        assert not issues, issues
        ir, files, issues = link(PROJECT, raw, trace)
        assert not issues, issues
        features = {f['id'] for f in ir['features']}
        assert {'world_2d', 'navigation', 'navigation_path', 'navigation_agent'} <= features
        assert not {'physics', 'space_queries'} & features, features
        invalid = deepcopy(raw)
        agent = next(n for n in invalid['scenes']['res://main.tscn']['nodes'] if n['type'] == 'NavigationAgent2D')
        agent['props'].append(['avoidance_priority', 1.5])
        try:
            _, _, rejected = link(PROJECT, invalid, trace)
        except source.Unsupported as error:
            rejected = [error.issue]
        assert any(issue['code'] == 'NAVIGATION_AVOIDANCE' for issue in rejected), rejected
        for target in ('module','wechat'):
            output = folder / target
            output.mkdir()
            build_payload(output, target, ir, files)
            modules = source.read(output / 'report/modules.json')
            assert 'dist/navigation-agent.js' in modules
            assert 'dist/navigation-link.js' not in modules
            assert not any(k.startswith(('dist/physics-', 'node_modules/planck/')) for k in modules), modules
            if target == 'module':
                count = compare(replay(output), expected)
                print('PASS', count, 'native/JS navigation query, path metadata, waypoint and agent state checks')
        print('PASS navigation World2D and agent mini-game exports without 2D physics')
        older = project_build(TESTS / 'p6_space', folder / 'regions', 'wechat')
        assert older['status'] == 'built', older['issues']
        assert 'dist/navigation.js' in older['modules']
        assert not any(k in older['modules'] for k in ('dist/navigation-agent.js','dist/navigation-path.js',
                                                      'dist/navigation-avoidance.js','dist/navigation-velocity.js'))
        print('PASS map-only mini-game excludes the agent and extended query modules')


if __name__ == '__main__':
    main()
