"""Public project settings have typed values and per-host overrides in both profiles."""
import argparse
import json
import os
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from web_values import PROBE, DRIVER
from project_values import SETTINGS
from cli import project_build
from source import toolcheck

KEYS = ["application/config/name", "application/config/version", "application/config/features",
        "application/config/tags", "application/config/auto_accept_quit", "application/run/max_fps",
        "display/window/size/viewport_width", "display/window/size/viewport_height",
        "display/window/stretch/aspect", "display/window/stretch/scale_mode", "display/window/stretch/mode",
        "physics/common/physics_ticks_per_second", "physics/common/physics_jitter_fix",
        "physics/2d/default_gravity", "physics/2d/default_gravity_vector", "physics/3d/default_gravity_vector",
        "rendering/renderer/rendering_method", "rendering/environment/defaults/default_clear_color",
        "internationalization/locale/fallback", "gui/common/snap_controls_to_pixels",
        "gui/timers/tooltip_delay_sec", "input_devices/pointing/emulate_mouse_from_touch",
        "input_devices/buffering/agile_event_flushing", "audio/driver/mix_rate"]


def run(work):
    project = work / 'project'
    project.mkdir()
    cfg = (TESTS / 'web_services/project.godot').read_text('utf8').replace('[application]', '''[application]
config/name.web="Web Name"
config/name.mobile="Mobile Name"
config/version="1.0.5"
config/tags=PackedStringArray("actors", "puzzle")
config/description="description-sentinel"
run/max_fps=90''')
    (project / 'project.godot').write_text(cfg + '''
[physics]
2d/default_gravity=728.5
2d/default_gravity.mobile=500.0
2d/default_gravity_vector=Vector2(0.8, 0.6)
[auth]
password="test-unrelated-config"
''', 'utf8')
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    assert not set(KEYS) - SETTINGS.keys(), set(KEYS) - SETTINGS.keys()
    fields = [line.replace('KEY', json.dumps(key)) for key in KEYS for line in (
        'ProjectSettings.has_setting(KEY)', 'ProjectSettings.get_setting(KEY)')]
    fields.extend(['ProjectSettings.get_setting_with_override("application/run/max_fps")',
                   'ProjectSettings.get_setting_with_override_and_custom_features("application/config/name",PackedStringArray(["web"]))',
                   'ProjectSettings.get_setting_with_override_and_custom_features("application/config/name",PackedStringArray(["mobile"]))',
                   'ProjectSettings.get_setting_with_override_and_custom_features("physics/2d/default_gravity",PackedStringArray(["mobile"]))',
                   'ProjectSettings.get_setting_with_override_and_custom_features("application/config/name",PackedStringArray())',
                   'ProjectSettings.has_setting("missing/option")','ProjectSettings.get_setting("missing/option", 23)'])
    (project / 'main.gd').write_text('extends Node\nfunc values() -> Array:\n    return [\n        ' +
        ',\n        '.join(fields) + ']\nfunc platform_name():\n    return ProjectSettings.get_setting_with_override("application/config/name")\n', 'utf8')
    calls = '[["values",[]],["platform_name",[]]]'
    expected = oracle(project, PROBE.replace('CALLS',calls))
    # Match a Web host, independently of the platform running the oracle.
    expected[1] = expected[0][len(KEYS)*2+1]
    assert expected[1] == 'Web Name'
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        path = dest / 'payload/game.mjs'
        source = path.read_text('utf8')
        assert 'test-unrelated-config' not in source
        assert ('description-sentinel' in source) == ('application/config/description' in KEYS)
        rows = replay(path, DRIVER.replace('CALLS',calls))
        for i, (got, want) in enumerate(zip(rows[0], expected[0], strict=True)):
            compare(got, want, renderer + ' ' + fields[i])
        compare(rows,expected,renderer)
        print('PASS',renderer,len(fields)+1,'setting and host override probes')


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--all',action='store_true',help='compare every selected public setting')
    if parser.parse_args().all:
        KEYS=sorted(SETTINGS)
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-settings-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
