"""Run the same Geometry2D program through the 2D and spatial compilers."""
import json
from pathlib import Path
import subprocess
import tempfile

from check_scene_rows import TESTS, check_scene, compare, source
from cli import project_build

PROJECT = TESTS / 'geometry2d'


def spatial(folder, expected):
    scene = folder / 'spatial'
    source.stage(PROJECT, scene)
    for name in ('main.gd', 'main.tscn'):
        path = scene / name
        data = path.read_text('utf8').replace('Node2D', 'Node3D')
        if name.endswith('.gd'):
            data += '\n    print("GEOMETRY ", JSON.stringify(reports))\n'
        path.write_text(data, 'utf8')
    output = folder / 'spatial-module'
    result = project_build(scene, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    assert result['physics'] == 'none' and 'dist/geometry-queries.js' in result['modules']
    proc = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        const api=await import(pathToFileURL(process.argv[1]))
        api.createGame({log(level,prefix,text){
          if(level!=='log'||prefix!=='GEOMETRY ')throw Error(JSON.stringify([level,prefix,text]))
          console.log(text)
        }}).startGame()
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert proc.returncode == 0, proc.stderr.decode('utf8', 'replace')[-1200:]
    count = compare(json.loads(proc.stdout), expected, 4e-5)
    print('PASS', count, 'spatial Geometry2D checks without a physics backend')

    (scene / 'main.gd').write_text('extends Node3D\n', 'utf8')
    empty = project_build(scene, folder / 'spatial-small', 'wechat', renderer='webgl3d')
    assert empty['status'] == 'built', empty['issues']
    assert 'dist/geometry-queries.js' not in empty['modules']


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='geometry-queries-', dir=base) as directory:
        folder = Path(directory)
        count, expected, _, _, ir = check_scene(PROJECT, folder, 4e-5)
        features = {f['id'] for f in ir['features']}
        methods = {k.split('@')[0] for k in ir['bindings'] if k.startswith('Geometry2D.')}
        assert len(methods) == 24 and count > 1000, (methods, count)
        assert {'geometry_queries', 'geometry_polygons'} <= features and 'physics' not in features
        print('PASS', count, 'native/JS geometry queries, contours, triangulations and offsets')
        spatial(folder, expected)
        simple = folder / 'simple'
        source.stage(PROJECT, simple)
        (simple / 'main.gd').write_text('extends Node2D\nvar inside := Geometry2D.is_point_in_circle(Vector2.ZERO, Vector2.ONE, 2.0)\n', 'utf8')
        small = project_build(simple, folder / 'small', 'wechat')
        assert small['status'] == 'built', small['issues']
        assert 'dist/geometry-queries.js' in small['modules'] and 'dist/polygon-boolean.js' not in small['modules']
        assert 'geometry_polygons' not in small['features']
        print('PASS unused polygon operations and spatial Geometry2D removed from mini-games')


if __name__ == '__main__':
    main()
