"""Match authored and edited paths and dynamic node defaults in Godot 4.8."""
import copy
from pathlib import Path
import tempfile

from check_scene_rows import check_scene, source, link, TESTS
from cli import project_build


def main():
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='curve-path-', dir=base) as directory:
        folder = Path(directory)
        project = TESTS / 'path_curves'
        count, rows, raw, trace, ir = check_scene(project, folder, 4e-5)
        assert count > 1200 and rows[0] == [True, True, 1, True, False, True]
        assert rows[1] == [False, 0, 0, True, 0, 5, 0, 0]
        assert rows[4][:4] == [15, .75, 9, 7]
        features = {item['id'] for item in ir['features']}
        assert {'paths', 'curves', 'navigation', 'collision_polygon'} <= features
        invalid = copy.deepcopy(raw)
        invalid['catalog']['res://main.tscn::road']['knots'].pop()
        try:
            _, _, errors = link(project, invalid, trace)
        except source.Unsupported as exc:
            errors = [exc.issue]
        assert any(item['code'] == 'CURVE_KNOTS' for item in errors), errors
        print('PASS', count, 'native/JS path, editing, tessellation, rotation and constructor checks')

        small = project_build(TESTS / 'fixtures/physics', folder / 'small', 'wechat')
        assert small['status'] == 'built', small['issues']
        assert 'dist/bezier.js' not in small['modules'] and 'dist/path.js' not in small['modules']
        print('PASS unused curve and follower removed from the mini-game')


if __name__ == '__main__':
    main()
