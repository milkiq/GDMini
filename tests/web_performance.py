"""Compare live custom monitors and the subset of engine counters available in JS."""
from pathlib import Path
import os
import shutil
from tempfile import TemporaryDirectory

from p5_shared import HOME, TESTS, compare, oracle, replay
from web_preloader import DRIVER, NATIVE
from cli import project_build
from source import toolcheck

MAIN = '''extends Node

var count := 0

func _score(a: int, b: int) -> int:
    count += 1
    return count + a * b

func _keep() -> bool:
    return true

func exercise():
    var rows := []
    var args := [2, 7]
    var first := Performance.get_monitor_modification_time()
    Performance.add_custom_monitor(&"level/score", _score, args, Performance.MONITOR_TYPE_QUANTITY)
    Performance.add_custom_monitor(&"level/special", _keep, [], Performance.MONITOR_TYPE_PERCENTAGE)
    args[0] = 0
    var added := Performance.get_monitor_modification_time()
    rows.append([Performance.has_custom_monitor(&"level/score"), Performance.get_custom_monitor_names(),
        Performance.get_custom_monitor_types(), count, first <= added])
    var score = Performance.get_custom_monitor(&"level/score")
    var second = Performance.get_custom_monitor(&"level/score")
    rows.append([count, score, second, Performance.get_custom_monitor(&"level/special")])
    rows.append([Performance.get_monitor(Performance.TIME_FPS) == Engine.get_frames_per_second(),
        Performance.get_monitor(Performance.OBJECT_NODE_COUNT) == get_tree().get_node_count(),
        Performance.get_monitor(Performance.TIME_PROCESS) >= 0,
        Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) >= 0,
        Performance.get_monitor(Performance.AUDIO_OUTPUT_LATENCY) >= 0])
    var extra := Node.new()
    var before := Performance.get_monitor(Performance.OBJECT_NODE_COUNT)
    add_child(extra)
    var after := Performance.get_monitor(Performance.OBJECT_NODE_COUNT)
    extra.free()
    rows.append([after - before, Performance.get_monitor(Performance.OBJECT_NODE_COUNT) == before])
    Performance.remove_custom_monitor(&"level/score")
    rows.append([Performance.get_custom_monitor_names(), Performance.get_custom_monitor_types(),
        Performance.has_custom_monitor(&"level/score"), Performance.get_monitor_modification_time() >= added])
    Performance.remove_custom_monitor(&"level/special")
    rows.append([Performance.get_custom_monitor_names(), Performance.get_custom_monitor_types()])
    return rows
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    (project / 'main.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[node name="Main" type="Node"]
script = ExtResource("1")
''', 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    expected = oracle(project, NATIVE)
    assert expected[1] == [2, 15, 16, True], expected
    assert expected[3] == [1, True], expected
    for renderer in ('webgl2', 'webgl3d'):
        out = work / renderer
        result = project_build(project, out, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        assert 'dist/performance.js' in result['modules'], result['modules']
        compare(replay(out / 'payload/game.mjs', DRIVER), expected, renderer)
        print('PASS', renderer, len(expected), 'performance and custom monitors')
    (project / 'main.gd').write_text(MAIN.replace('Performance.TIME_FPS', 'Performance.MEMORY_STATIC'), 'utf8')
    for renderer in ('webgl2', 'webgl3d'):
        result = project_build(project, work / ('negative-' + renderer), 'module', renderer=renderer,
                               only_check=True, single_package=True)
        assert any(i['code'] == 'PERFORMANCE_MONITOR' for i in result['issues']), result.get('issues', result)
        print('PASS', renderer, 'unsupported native memory counter rejected')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with TemporaryDirectory(dir=HOME / '.work', prefix='web-performance-') as folder:
        os.environ['GDMINI_TEMP'] = folder
        run(Path(folder))
