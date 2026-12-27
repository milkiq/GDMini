"""Run the same unmodified action-map and time code in the editor and the two export profiles."""
import os
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, save
from cli import project_build
from source import toolcheck

PROBE = '''extends SceneTree
func _initialize():
    var n = load("res://main.tscn").instantiate()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    var rows = [n.dates(), n.setup(), n.move_case(0.0,0.0), n.move_case(0.2,0.1),
        n.move_case(0.45,0.65), n.move_case(1.0,0.7)]
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    n.free()
    quit()
'''


def fixture(project):
    project.mkdir()
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    shutil.copy(TESTS / 'web_platform.gd', project / 'main.gd')
    cfg = (TESTS / 'web_services/project.godot').read_text('utf8') + '\n[input]\n'
    for name, code, axis, direction in [('left', 65, 0, -1), ('right', 68, 0, 1), ('up', 87, 1, -1), ('down', 83, 1, 1)]:
        cfg += f'win_{name}={{"deadzone":0.25,"events":[Object(InputEventKey,"physical_keycode":{code}),' \
               f'Object(InputEventJoypadMotion,"device":-1,"axis":{axis},"axis_value":{direction}.0)]}}\n'
    (project / 'project.godot').write_text(cfg, 'utf8')


def run(work):
    project = work / 'project'
    fixture(project)
    save(work / 'expected.json', oracle(project, PROBE))
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        subprocess.run(['node', TESTS / 'web_platform.mjs', dest], cwd=HOME, check=True, timeout=30)


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-platform-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
