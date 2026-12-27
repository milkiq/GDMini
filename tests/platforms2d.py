"""One-way platforms, segment chains and collision ownership via native and exported scenes."""
from pathlib import Path
import tempfile

from check_scene_rows import TESTS, build_payload, compare, link, native, replay, source
from cli import project_build

PROJECT = TESTS / 'platforms2d'


def verify(project, folder, steps, expected, tolerance, required, title):
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    features = {item['id'] for item in ir['features']}
    assert required <= features, features
    for backend in ('planck', 'rapier'):
        output = folder / backend
        output.mkdir()
        build_payload(output, 'module', ir, files, physics=backend)
        count = compare(replay(output, steps), expected, tolerance)
        print('PASS', backend, count, title, flush=True)


def run(folder):
    expected = native(PROJECT, folder, 4)
    assert expected[0] == [True, 1, 1] and expected[1] == [False] and expected[3][0] is True, expected[:4]
    assert [False, False, False, True] in expected and [True, True, False, True] in expected, expected[-16:]
    assert expected[-1][:2] == [True, -1] and expected[-9] == [False], expected[-10:]
    assert expected[-8] == [2, 2] and expected[-7][-1] and expected[-2][-2], expected[-8:]
    verify(PROJECT, folder, 4, expected, .0002,
           {'one_way', 'concave_segments', 'mutable_shape_owners', 'collision_priority'},
           'directional platforms, segment chains and owner state')
    small = project_build(TESTS / 'fixtures/physics', folder / 'small', 'wechat')
    assert small['status'] == 'built', small['issues']
    payload = (folder / 'small' / 'payload' / 'game.js').read_text('utf8')
    for key in ('shape_owner_clear_shapes','set_one_way_collision_margin','get_segments','set_collision_priority',
                'body_shape_exited','area_shape_entered','oneWayEnd','queryShapes','set_linear_damp_space_override_mode',
                'Invalid world boundary distance','Invalid world boundary transform','Invalid separation ray length'):
        assert key not in payload, key
    print('PASS unused platform settings and mutable shapes pruned')


def signals(folder):
    project = TESTS / 'area_signals'
    folder.mkdir()
    expected = native(project, folder, 8)
    assert len(expected) == 37 and expected[-1] == [8, False, False], expected
    assert expected[1] == [1, 3, True, True, 0, 0] and expected[2] == [1, 3, True, True, 1, 1]
    verify(project, folder, 8, expected, 0, {'area_shape_signals'},
           'body and area shape events, disabling and tree exits')


def disable_modes(folder):
    project = TESTS / 'disable_mode'
    folder.mkdir()
    expected = native(project, folder, 9)
    assert expected[2][1:5] == [0, 1, False, 0] and expected[4][1:6] == [1, 0, True, 2, 0], expected
    assert expected[-1][5:] == [2, 11, 0, True], expected[-1]
    verify(project, folder, 9, expected, .0001, {'collision_disable_mode'},
           'inherited process mode, area membership and rigid disable state')


def fields(folder):
    project = TESTS / 'area_fields'
    folder.mkdir()
    expected = native(project, folder, 17)
    assert expected[4][1:5] == [5, 5.5, 0, -90] and expected[6][1:5] == [.75, 2.5, 60, 30], expected
    assert expected[-1][1:5] == [3, 5.5, 0, -60], expected[-1]
    verify(project, folder, 17, expected, .00005, {'area_damping'},
           'overlapping gravity, linear and angular damping fields')


def boundaries(folder):
    project = TESTS / 'world_boundary'
    folder.mkdir()
    expected = native(project, folder, 9)
    assert expected[2] == [True, False, True] and expected[21] == [.5, .50390625, 1], expected
    assert expected[23] == [True, 15, 17, -1, True, True] and expected[29] == [4, False, True, True], expected[23:]
    verify(project, folder, 9, expected, .00005, {'world_boundary'},
           'world boundary rays, overlaps, shape tests, motion and resource edits')


def separation(folder):
    project = TESTS / 'separation_ray'
    folder.mkdir()
    expected = native(project, folder, 4)
    assert expected[0][-2:] == [12, False] and expected[15] == [.3984375, .40234375, 1, 2, 22, 16], expected[:16]
    assert not expected[16][3] and expected[17][3] and expected[24][3], expected[16:25]
    assert expected[33] == [True, 3.984375, -1] and expected[34][:5] == [True, False, True, True, True], expected[33:]
    verify(project, folder, 4, expected, .00005, {'separation_ray'},
           'separation rays, slope contact, floor snap, motion switches and reused result buffers')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='platforms2d-', dir=base) as directory:
        run(Path(directory))
        signals(Path(directory) / 'signals')
        disable_modes(Path(directory) / 'disabled')
        fields(Path(directory) / 'fields')
        boundaries(Path(directory) / 'boundary')
        separation(Path(directory) / 'rays')
