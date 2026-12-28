"""Export real GDScript and talk to stock Godot 4.8 on loopback only."""
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager, ExitStack

from p5_shared import HOME, TESTS, Path
from cli import project_build
from source import STOCK, invoke, save, stage, toolcheck

PROBE = '''extends SceneTree
func _initialize():
    call_deferred("_probe")

func _probe():
    var n = load("res://main.tscn").instantiate()
    root.add_child(n)
    var f := FileAccess.open("res://.godot/probe.json", FileAccess.WRITE)
    f.store_string(JSON.stringify([n.defaults(), n.subtree()], "", true, true))
    f.close()
    n.free()
    quit()
'''

RENDERERS = ('webgl2', 'webgl3d')
MODULES = {'dist/packet-peer.js', 'dist/multiplayer-peer.js', 'dist/network.js',
           'dist/websocket-multiplayer.js', 'dist/scene-multiplayer.js'}
RTC = {'dist/webrtc.js', 'dist/webrtc-multiplayer.js', 'hosts/webrtc.mjs'}


def expected(work, project):
    src = work / 'oracle'
    stage(project, src)
    invoke(STOCK, src, work / 'import', ['--editor', '--import'])
    (src / '__probe.gd').write_text(PROBE, 'utf8')
    invoke(STOCK, src, work / 'probe', ['--script', 'res://__probe.gd', '--quit-after', '100'])
    save(work / 'expected.json', json.loads((src / '.godot/probe.json').read_text('utf8')))


def ports():
    with ExitStack() as stack:
        sockets = [stack.enter_context(socket.socket()) for _ in range(3)]
        for sock in sockets:
            sock.bind(('127.0.0.1', 0))
        return [str(sock.getsockname()[1]) for sock in sockets]


@contextmanager
def server(work, driver='web_multiplayer_server.gd', project=None):
    src = work / 'server'
    if project:
        stage(project, src)
    else:
        src.mkdir()
    (src / 'project.godot').write_text('config_version=5\n[application]\nconfig/name="Loopback"\n', 'utf8')
    shutil.copyfile(TESTS / driver, src / 'server.gd')
    profile = work / 'server-profile'
    profile.mkdir()
    env = dict(os.environ, APPDATA=str(profile), LOCALAPPDATA=str(profile), GDMINI_TRACE_FILE='')
    log = work / 'server.log'
    with log.open('wb') as output:
        selected = ports()
        process = subprocess.Popen([STOCK, '--headless', '--path', src, '--log-file', profile / 'run.log',
                                    '--script', 'res://server.gd', '--', *selected],
                                   stdout=output, stderr=subprocess.STDOUT, cwd=src, env=env,
                                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        try:
            deadline = time.monotonic() + 20
            while not (src / 'ready').exists():
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise AssertionError(log.read_text('utf8', errors='replace')[-2000:])
                time.sleep(.03)
            yield selected
        except BaseException:
            print(log.read_text('utf8', errors='replace')[-2000:])
            raise
        finally:
            (src / 'stop').touch()
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
    text = log.read_text('utf8', errors='replace')
    assert process.returncode == 0 and 'SCRIPT ERROR' not in text and 'Assertion failed' not in text, text[-2400:]


def run_clients(work, exports):
    with server(work) as selected:
        subprocess.run(['node', TESTS / 'web_multiplayer.mjs', work / 'expected.json', *exports, *selected],
                       cwd=HOME, check=True, timeout=75)


def build(project, dest, renderer):
    result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
    assert result['status'] == 'built', result.get('issues', result)
    return set(json.loads((dest / 'report/modules.json').read_text('utf8')))


def check_profiles(work, project):
    script = project / 'main.gd'
    script.write_text('extends Node\nfunc alive():\n    return true\n', 'utf8')
    for renderer in RENDERERS:
        modules = build(project, work / ('empty-' + renderer), renderer)
        assert not modules.intersection(MODULES | RTC), modules.intersection(MODULES | RTC)
    script.write_text('extends Node\nfunc current():\n    return multiplayer.get_unique_id()\n', 'utf8')
    for renderer in RENDERERS:
        dest = work / ('offline-' + renderer)
        modules = build(project, dest, renderer)
        assert 'dist/scene-multiplayer.js' in modules
        assert not modules.intersection({'dist/network.js', 'dist/websocket-multiplayer.js',
                                         'dist/variant-binary.js'}), modules
        subprocess.run(['node', TESTS / 'web_multiplayer.mjs', '--offline', dest, renderer],
                       cwd=HOME, check=True, timeout=25)
    script.write_text('extends Node\nvar peer := WebSocketMultiplayerPeer.new()\n'
                      'func unsafe():\n    return peer.get_var(true)\n', 'utf8')
    for renderer in RENDERERS:
        dest = work / ('negative-' + renderer)
        result = project_build(project, dest, 'module', renderer=renderer, only_check=True, single_package=True)
        assert any(issue['code'] == 'VARIANT_OBJECTS' for issue in result['issues']), result
        assert not (dest / 'payload/game.mjs').exists()
    print('PASS both profiles strip unused multiplayer and reject object-mode packets')


def run(work):
    project = work / 'project'
    shutil.copytree(TESTS / 'web_multiplayer', project)
    expected(work, project)
    exports = []
    for renderer in RENDERERS:
        dest = work / renderer
        modules = build(project, dest, renderer)
        assert MODULES.issubset(modules), MODULES.difference(modules)
        assert not modules.intersection(RTC), modules.intersection(RTC)
        exports.append(dest)
    run_clients(work, exports)
    check_profiles(work, project)


if __name__ == '__main__':
    toolcheck()
    base = HOME / '.work' / 'web-multiplayer'
    base.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
