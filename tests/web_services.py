"""Exercise real GDScript through both export profiles. No remote services or game needed."""
import os
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, save
from cli import project_build
from source import PIN, RECORDER, toolcheck
from toolchain import verify_recorder

PROBE = '''extends SceneTree
func _initialize():
    var n = load("res://main.tscn").instantiate()
    var out = FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    out.store_string(JSON.stringify([n.byte_case(), n.make_client()], "", true, true))
    out.close()
    n.free()
    quit()
'''


def run(work):
    project = work / 'project'
    shutil.copytree(TESTS / 'web_services', project)
    full = verify_recorder(PIN, RECORDER)
    if full:
        with (project / 'main.gd').open('a', encoding='utf8') as f:
            f.write('\n' + (project / 'socket.gd.inc').read_text('utf8'))
    else:
        print('SKIP WebSocketPeer script compilation with the previous Recorder')
    save(work / 'expected.json', oracle(project, PROBE))
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        subprocess.run(['node', TESTS / 'web_services.mjs', dest, str(int(full))],
                       cwd=HOME, check=True, timeout=35)


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-svc-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
