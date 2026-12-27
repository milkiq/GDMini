"""Exercise actual data channels in both browser payloads. No public ICE servers."""
import json
import os
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, Path
from cli import project_build
from source import toolcheck


def run(work):
    project = work / 'project'
    shutil.copytree(TESTS / 'web_multiplayer', project)
    shutil.copyfile(TESTS / 'web_webrtc.gd', project / 'main.gd')
    outputs = []
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        report = project_build(project, dest, 'browser', renderer=renderer, single_package=True)
        assert report['status'] == 'built', report.get('issues', report)
        modules = set(json.loads((dest / 'report/modules.json').read_text('utf8')))
        assert {'hosts/webrtc.mjs', 'dist/webrtc.js', 'dist/webrtc-multiplayer.js'} <= modules, modules
        assert not modules.intersection({'dist/scene-multiplayer.js', 'dist/websocket-multiplayer.js',
                                         'dist/network.js'}), modules
        outputs.append(dest)
    subprocess.run(['node', TESTS / 'web-webrtc-browser.cjs', *outputs], cwd=HOME, timeout=75, check=True)


if __name__ == '__main__':
    toolcheck()
    base = HOME / '.work' / 'web-multiplayer'
    base.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
