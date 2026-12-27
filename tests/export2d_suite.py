"""Project-independent 2D export regression suite. No external network or game assets."""
from pathlib import Path
import argparse
import os
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def run(*args):
    print('>', *args, flush=True)
    subprocess.run(args, cwd=ROOT, check=True)


def script(name, *args):
    run(sys.executable, '-B', '-X', 'utf8', ROOT/'tests'/name, *args)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--portable', action='store_true', help='skip tests requiring Godot and Chrome')
    parser.add_argument('--plugin', type=Path, help='use installed plugin for the workbench test')
    args = parser.parse_args()
    run('node', '--test', 'tests/export2d_runtime.test.mjs', 'tests/export2d_draw.test.mjs')
    run('node', 'tests/export2d_audio.mjs')
    run('node', 'tests/export2d_storage.mjs')
    script('p6_image_optimize.py')
    script('p6_export_variant.py')
    if args.portable:
        script('export2d_storage.py')
        return
    work = ROOT/'.work'
    work.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='export2d-suite-', dir=work) as temp:
        os.environ['GDMINI_TEMP'] = temp
        script('export2d_compiler.py', Path(temp)/'compiler')
        script('export2d_storage.py', '--godot')
        script('export2d_draw.py')
        script('p6_shader.py', Path(temp)/'shader', '--no-visual')
        run('node', 'tests/export2d_draw.webgl.mjs')
        script('export2d_editor.py', *(['--plugin', args.plugin.resolve()] if args.plugin else []))
    print('PASS export2d export regressions')


if __name__ == '__main__':
    main()
