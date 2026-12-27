"""Spatial games use the shared graph and grid algorithms without a physics provider."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import project_build

PROJECT = TESTS / 'astar3d'


def native(folder):
    scene = folder / 'native'
    source.stage(PROJECT, scene)
    lines = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '4'])
    rows = [json.loads(s[6:]) for s in lines.splitlines() if s.startswith('ROUTE ')]
    assert len(rows) == 34 and sum(len(group) for group in rows[1:-1]) == 512
    assert rows[0] == [[4,5,7],3,5,0,0,4,7,31,36,[4,6,7],[7]], rows[0]
    assert rows[-1][:3] == [[1,3],True,10], rows[-1]
    return rows


def replay(out):
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const {createGame}=await import(pathToFileURL(process.argv[1]))
        const rows=[]
        createGame({log(level,prefix,text){
          if(level!=='log'||prefix!=='ROUTE ')throw Error(JSON.stringify([level,prefix,text]))
          rows.push(JSON.parse(text))
        }}).startGame()
        console.log(JSON.stringify(rows))
    """, out / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert proc.returncode == 0, proc.stderr.decode('utf8', 'replace')[-1400:]
    return json.loads(proc.stdout)


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='astar3d-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        out = folder / 'module'
        result = project_build(PROJECT, out, 'module', renderer='webgl3d')
        assert result['status'] == 'built', result['issues']
        assert 'pathfinding3d' in result['features'] and result['physics'] == 'none'
        actual = replay(out)
        assert len(actual) == len(expected)
        for i,(a,b) in enumerate(zip(actual,expected)):
            assert a == b, (i,a,b)
        print('PASS 512 native/JS spatial graph paths, segment projection and planar A* in a 3D game')
        tiny = folder / 'tiny'
        source.stage(PROJECT, tiny)
        script = tiny / 'main.gd'
        script.write_text('extends Node3D\nvar graph := AStar3D.new()\n', 'utf8')
        graph = project_build(tiny, folder / 'graph', 'wechat', renderer='webgl3d')
        assert graph['status'] == 'built', graph['issues']
        assert 'dist/astar-graph.js' in graph['modules']
        assert 'dist/astar-grid.js' not in graph['modules'] and 'dist/astar-jump.js' not in graph['modules']
        script.write_text('extends Node3D\n', 'utf8')
        empty = project_build(tiny, folder / 'empty', 'wechat', renderer='webgl3d')
        assert empty['status'] == 'built', empty['issues']
        assert not any('astar' in k for k in empty['modules']), empty['modules']
        print('PASS unused spatial pathfinding modules excluded from mini-games')


if __name__ == '__main__':
    main()
