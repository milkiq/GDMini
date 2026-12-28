"""Differential replay of live region edits, custom maps, and avoidance."""
import json
from pathlib import Path
import subprocess
import tempfile

from navigation_agent import TESTS, build_payload, compare, link, source

PROJECT = TESTS / 'navigation_dynamic'


def native(folder):
    scene = folder / 'native'
    source.stage(PROJECT, scene)
    script = scene / 'main.gd'
    script.write_text(script.read_text('utf8') +
        '\n    if tick == 8:\n        print("DYNAMIC ", JSON.stringify([reports,events]))\n        get_tree().quit()\n', 'utf8')
    output = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', '20'])
    rows = [json.loads(s[8:]) for s in output.splitlines() if s.startswith('DYNAMIC ')]
    assert len(rows) == 1, rows
    reports, events = rows[0]
    assert [r[-1] for r in reports[1:7]] == [20, 20, 30, 50, 50, 65], reports
    assert [r[1] for r in reports[-9:-2]] == [55, 55, 30, 55, 30, 25, 25], reports
    assert [r[1] for r in events if r[0] == 'path'] == [1, 3, 4, 5, 6, 7], events
    assert [r[1] for r in events if r[0] != 'path'] == [10, 15, 100, 100, 5, 5, 5], events
    assert reports[-2:] == [[10, 0, 0, 0], [1]], reports[-2:]
    return rows[0]


def replay(output):
    run = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const api=await import(pathToFileURL(process.argv[1]))
        const games=[0,1].map(()=>{
          const stage=api.instantiateScene()
          return {room:api.entryNode(stage),tree:api.createGame(stage).tree}
        })
        for(let i=0;i<8;i++)for(const {tree} of games)tree.physicsStep()
        console.log(JSON.stringify(games.map(({room})=>[room.reports,room.events])))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=30)
    assert run.returncode == 0, run.stderr.decode('utf8', 'replace')[-1600:]
    return json.loads(run.stdout)


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='navigation-dynamic-', dir=base) as directory:
        folder = Path(directory)
        expected = native(folder)
        raw, trace, issues = source.extract(PROJECT)
        assert not issues, issues
        ir, files, issues = link(PROJECT, raw, trace)
        assert not issues, issues
        features = {f['id'] for f in ir['features']}
        assert {'navigation', 'navigation_path', 'navigation_agent', 'navigation_avoidance'} <= features
        assert not {'physics', 'space_queries', 'navigation_outlines'} & features, features
        for target in ('module', 'wechat'):
            output = folder / target
            output.mkdir()
            build_payload(output, target, ir, files)
            modules = source.read(output / 'report/modules.json')
            assert {'dist/navigation-map.js', 'dist/navigation-velocity.js'} <= set(modules)
            assert not any(m.startswith(('dist/physics-', 'node_modules/planck/')) for m in modules)
            if target == 'module':
                games = replay(output)
                assert len(games) == 2
                count = sum(compare(game, expected) for game in games)
                print('PASS', count, 'Godot dynamic navigation and avoidance values across two isolated games')
        print('PASS module and WeChat map, agent and obstacle bundles without a physics backend')


if __name__ == '__main__':
    main()
