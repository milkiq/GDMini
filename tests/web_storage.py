"""Compare a project-local save, data reads and persistent directories to Godot 4.8."""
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
    var rows = [n.binary_case(), n.text_case("b.csv"), n.dir_case(), n.persisted(), n.config_case(),\n        n.variant_case(), n.packed_case(), n.scene_case()]
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    n.free()
    quit()
'''


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    scene += 'custom = PackedByteArray(0, 123, 255)\nnormals = PackedVector3Array(1,2,3)\n'
    scene += 'channels = PackedFloat64Array(2.5, 1.23456789)\n'
    (project / 'main.tscn').write_text(scene, 'utf8')
    shutil.copy(TESTS / 'web_storage.gd', project / 'main.gd')
    (project / 'defaults.cfg').write_text('[base]\n; default volume\nmusic = 0.75\n', 'utf8')
    (project / 'input.bin').write_bytes(bytes([0, 255, 127, 128, 254, 0, 1]))
    save(work / 'expected.json', oracle(project, PROBE))
    for renderer in ['webgl2', 'webgl3d']:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        subprocess.run(['node', TESTS / 'web_storage.mjs', dest], cwd=HOME, check=True, timeout=30)


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-storage-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
