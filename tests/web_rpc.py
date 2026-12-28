"""Build two tiny clients and use one stock Godot 4.8 server on loopback."""
import os
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path
from registry import Registry
from rpc_bindings import plan
from source import Unsupported, extract, stage, toolcheck
from web_multiplayer import build, server


def reject_unsafe(work):
    project = work / 'negative'
    stage(TESTS / 'web_multiplayer', project)
    (project / 'main.gd').write_text('''extends Node
@rpc("any_peer")
func unsafe(_actor: Node):
    pass

func choose(method: String):
    rpc_config(method, {"rpc_mode": MultiplayerAPI.RPC_MODE_ANY_PEER})

func internal():
    rpc_config("queue_free", {"rpc_mode": MultiplayerAPI.RPC_MODE_ANY_PEER})

func outside():
    var cfg := SceneReplicationConfig.new()
    cfg.add_property(^"../Other:position")
''', 'utf8')
    scene, records, issues = extract(project)
    assert not issues, issues
    native = Registry().native
    rows = {r['events'][0]['function_name']: r for r in records if r['path'] == 'res://main.gd'}
    for method, code in [('unsafe', 'RPC_DATA'), ('choose', 'RPC_DECLARATION'),
                         ('internal', 'RPC_DECLARATION'), ('outside', 'SYNC_PROPERTY')]:
        try:
            plan(scene, [rows[method]], native)
        except Unsupported as exc:
            assert exc.issue['code'] == code, exc.issue
        else:
            raise AssertionError('unexpected multiplayer declaration ' + method)
    print('PASS Recorder declarations reject objects, dynamic dispatch, native calls and escaping paths')


def run(work):
    reject_unsafe(work)
    project = TESTS / 'web_rpc'
    spatial = work / 'spatial'
    stage(project, spatial)
    settings = spatial / 'project.godot'
    settings.write_text(settings.read_text('utf8').replace('main.tscn', 'space.tscn'), 'utf8')
    exports = []
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        modules = build(spatial if renderer == 'webgl3d' else project, dest, renderer)
        required = {'dist/' + m + '.js' for m in ('scene-rpc', 'rpc-methods', 'rpc-data', 'scene-sync',
                    'multiplayer-synchronizer', 'scene-multiplayer', 'variant-binary', 'websocket-multiplayer')}
        assert required <= modules, required - modules
        assert not modules.intersection({'dist/webrtc.js', 'dist/webrtc-multiplayer.js', 'hosts/webrtc.mjs',
                                         'dist/multiplayer-spawner.js', 'dist/scene-spawn.js'})
        exports.append(dest)
    with server(work, 'web_rpc_server.gd', project) as ports:
        subprocess.run(['node', TESTS / 'web_rpc.mjs', work / 'server/defaults.json', *exports, ports[0]],
                       cwd=HOME, timeout=30, check=True)


if __name__ == '__main__':
    toolcheck()
    base = HOME / '.work/web-rpc'
    base.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base) as temp:
        os.environ['GDMINI_TEMP'] = temp
        run(Path(temp))
