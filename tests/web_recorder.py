"""Check the actual Godot/Recorder inventories against both export profiles."""
import json
from pathlib import Path
import sys
import tempfile

HOME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HOME / 'build'))
from source import STOCK, TRACE, PIN, RECORDER, WEB_RECORDER_ONLY, toolcheck, invoke
from registry import Registry
from spatial import NODES, TYPES
import toolchain

PROBE = '''extends SceneTree
func _initialize():
    print("GDMINI-CLASSDB ", JSON.stringify(ClassDB.get_class_list()))
    quit()
'''


def inventory(exe, project, user):
    result = invoke(exe, project, user, ['--script', 'res://probe.gd', '--quit-after', '5'])
    return set(json.loads(next(line.partition('GDMINI-CLASSDB ')[2]
                               for line in result.splitlines() if 'GDMINI-CLASSDB ' in line)))


def main():
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME / '.work', prefix='web-classdb-') as temp:
        project = Path(temp) / 'project'
        (project / '.godot').mkdir(parents=True)
        (project / 'project.godot').write_text('config_version=5\n', 'utf8')
        (project / 'probe.gd').write_text(PROBE, 'utf8')
        (project / '.godot/global_script_class_cache.cfg').write_text('list=Array[Dictionary]([])\n', 'utf8')
        official = inventory(STOCK, project, Path(temp) / 'stock')
        recorder = inventory(TRACE, project, Path(temp) / 'trace')
        registered = set(Registry(()).classes) | set(NODES) | set(TYPES)
        current = toolchain.verify_recorder(PIN, RECORDER)
        required = official & registered
        modules = set(WEB_RECORDER_ONLY)
        assert modules <= official, sorted(modules - official)
        if current:
            required |= modules
        else:
            # Only exempt the exact missing module classes of the older pair.
            assert not modules & recorder, sorted(modules & recorder)
            required -= modules
        missing = sorted(required - recorder)
        assert not missing, 'Registered class unavailable to Recorder: ' + ', '.join(missing)
        print('PASS', len(required), 'registered classes in both executables,',
              'Web' if current else 'legacy', 'Recorder')


if __name__ == '__main__':
    main()
