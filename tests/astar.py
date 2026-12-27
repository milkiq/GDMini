"""Compare exported AStar2D and AStarGrid2D calls directly to native Godot 4.8."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import project_build


def native(folder):
    scene = folder / 'native'
    source.stage(TESTS / 'astar', scene)
    script = scene / 'main.gd'
    script.write_text(script.read_text('utf8') +
        '\n    for row in reports:\n        print("ASTAR ", JSON.stringify(row))\n    get_tree().quit()\n', 'utf8')
    lines = source.invoke(source.STOCK, scene, folder / 'profile', ['--quit-after', '5'])
    rows = [json.loads(s[6:]) for s in lines.splitlines() if s.startswith('ASTAR ')]
    assert len(rows) == 140 and rows[0][0] == [0, 10, 30] and rows[1][0] == [0, 20, 30], rows[:4]
    assert rows[2][:2] == [[], [0, 10]]
    assert rows[4] == [4, -2, 6, 0, 35] and rows[11] == [True, False, False, 1], rows[4:12]
    assert sum(len(row) for row in rows[12:76]) == sum(len(row) for row in rows[76:]) == 1024
    assert any(len(path) > 3 for row in rows[76:] for path in row)
    return rows


def replay(output):
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const api=await import(pathToFileURL(process.argv[1]))
        const stage=api.instantiateScene(),room=api.entryNode(stage)
        api.createGame(stage)
        console.log(JSON.stringify(room.reports))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert proc.returncode == 0, proc.stderr.decode('utf8', 'replace')[-1800:]
    return json.loads(proc.stdout)


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='astar-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        out = folder / 'export'
        result = project_build(TESTS / 'astar', out, 'module')
        assert result['status'] == 'built', result['issues']
        assert {'astar', 'pathfinding', 'astar_jump'} <= set(result['features']), result['features']
        actual = replay(out)
        assert len(actual) == len(expected)
        for i, (row, reference) in enumerate(zip(actual, expected)):
            assert row == reference, (i, row, reference)
        print('PASS 1024 graph paths, 1024 grid jump paths, directed edges, weights, disable, nearest point and grid data')
        small = project_build(TESTS / 'fixtures/pathfinding', folder / 'small', 'wechat')
        assert small['status'] == 'built', small['issues']
        assert 'dist/astar-grid.js' in small['modules'] and 'dist/astar-graph.js' not in small['modules']
        assert 'dist/astar-jump.js' not in small['modules'], small['modules']
        print('PASS ordinary grid mini-game excludes AStar2D and jump search')


if __name__ == '__main__':
    main()
