"""Round-trip spawned scenes and custom nodes with stock Godot on loopback."""
import os
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path
from rpc_bindings import validate_spawnables
from source import Unsupported, toolcheck
from web_multiplayer import RENDERERS, build, server


def check_scene_table():
    path = 'res://unit.tscn'
    packed = {'k': 'PackedScene', 'path': path}
    validate_spawnables({'k': 'Array', 'v': [packed] * 255}, {path}, 'Spawner')
    for invalid in (None, [], {'k': 'PackedStringArray', 'v': [path]},
                    {'k': 'Array', 'v': [packed] * 256}, {'k': 'Array', 'v': [path]},
                    {'k': 'Array', 'v': [{'k': 'Resource', 'path': path}]},
                    {'k': 'Array', 'v': [{'k': 'PackedScene', 'path': 'res://unknown.tscn'}]}):
        try:
            validate_spawnables(invalid, {path}, 'Spawner')
        except Unsupported as exc:
            assert exc.issue['code'] == 'SPAWN_SCENES', exc.issue
        else:
            raise AssertionError('unexpected spawnable scene table')
    print('PASS scene index 255 reserved for custom data, invalid scene tables rejected')


def run(work):
    check_scene_table()
    project = TESTS / 'web_spawner'
    for renderer in RENDERERS:
        run_dir = work / renderer
        run_dir.mkdir()
        dest = run_dir / 'client'
        modules = build(project, dest, renderer)
        required = {'dist/' + m + '.js' for m in ('multiplayer-spawner', 'scene-spawn',
                    'multiplayer-synchronizer', 'scene-sync', 'scene-rpc', 'websocket-multiplayer')}
        assert required <= modules, required - modules
        with server(run_dir, 'web_spawner_server.gd', project) as ports:
            subprocess.run(['node', TESTS / 'web_spawner.mjs', dest, renderer, ports[0]],
                           cwd=HOME, timeout=35, check=True)


if __name__ == '__main__':
    toolcheck()
    base = HOME / '.work/web-spawner'
    base.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base) as temp:
        os.environ['GDMINI_TEMP'] = temp
        run(Path(temp))
