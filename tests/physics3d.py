"""Run a native 4.8 character/area scene and the exported JS module in lockstep."""
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import project_build


def compare(actual, expected, path=()):
    if isinstance(expected, list):
        assert isinstance(actual, list) and len(actual) == len(expected), (path, actual, expected)
        return sum(compare(a, b, (*path, i)) for i, (a, b) in enumerate(zip(actual, expected)))
    if type(expected) is float:
        # The native servers report a discrete safe/unsafe bracket. The JS
        # primitive sweep solves for first contact, within the native interval.
        tolerance = .004 if path in ((0, 3, 0), (0, 3, 1)) else .002
        assert type(actual) in (int, float) and math.isclose(actual, expected, abs_tol=tolerance), (
            path, actual, expected)
    else:
        assert type(actual) is type(expected) and actual == expected, (path, actual, expected)
    return 1


def run_case(folder, jolt):
    folder.mkdir()
    src = folder / 'source'
    source.stage(TESTS / 'physics3d', src)
    config = src / 'project.godot'
    if not jolt:
        config.write_text(config.read_text('utf8').replace('3d/physics_engine="Jolt Physics"', ''), 'utf8')
    # Keep any cache or generated UID files produced by the reference run
    # separate from the input to the plugin.
    native = folder / 'native'
    source.stage(src, native)
    lines = source.invoke(source.STOCK, native, folder / 'user', ['--fixed-fps', '60', '--quit-after', '20'])
    expected = [json.loads(s[4:]) for s in lines.splitlines() if s.startswith('P3D ')]
    assert len(expected) == 15 and expected[0][-1] == 12.5 and expected[8][8], expected
    assert expected[-1] == [['enter', 1, 'Hero'], ['shape+', 1, True, 0, 0],
                            ['exit', 6 if jolt else 7, 'Hero'], ['shape-', 6 if jolt else 7, True, 0, 0]]
    output = folder / 'export'
    result = project_build(src, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    assert result['physics'] == 'spatial' and 'physics3d' in result['features']
    assert 'dist/spatial/physics.js' in result['modules']
    assert not any(k.startswith('node_modules/') for k in result['modules'])
    node = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const {createGame}=await import(pathToFileURL(process.argv[1]))
        const rows=[]
        const game=createGame({log(level,prefix,text){
          if(level!=='log'||prefix!=='P3D ')throw Error(JSON.stringify([level,prefix,text]))
          rows.push(JSON.parse(text))
        }}).startGame()
        for(let i=0;i<20;i++)game.step(1/60)
        console.log(JSON.stringify(rows))
    """, output / 'payload/game.mjs'], capture_output=True, timeout=35)
    assert node.returncode == 0, node.stderr.decode('utf8', 'replace')[-1300:]
    count = compare(json.loads(node.stdout), expected)
    print('PASS', folder.name, count, 'native/JS 3D motion, ray, shape, direct-space and signal checks')


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='physics3d-', dir=base) as name:
        folder = Path(name)
        run_case(folder / 'Default', False)
        run_case(folder / 'Jolt', True)
        # No physics nodes, no script call. A fixed game must not carry
        # physics solvers or a third-party 2D package.
        tiny = folder / 'tiny'
        tiny.mkdir()
        (tiny / 'project.godot').write_bytes((TESTS / 'physics3d/project.godot').read_bytes())
        (tiny / 'main.tscn').write_text('[gd_scene format=3]\n[node name="Root" type="Node3D"]\n', 'utf8')
        small = project_build(tiny, folder / 'tiny-build', 'wechat', renderer='webgl3d')
        assert small['status'] == 'built', small['issues']
        assert small['physics'] == 'none' and 'physics3d' not in small['features']
        assert not any(k.startswith('dist/spatial/physics') for k in small['modules']), small['modules']
        print('PASS physics solvers excluded from a 3D mini-game that does not use them')


if __name__ == '__main__':
    main()
