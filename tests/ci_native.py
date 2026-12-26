"""Focused Windows merge checks on a compiled SDK with the pinned toolchain."""
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from editor import HOME, toolcheck, verify_editor
from cli import project_build


def main():
    if not __debug__:
        raise SystemExit('Python assertions must be enabled')
    toolcheck()
    scratch = HOME / '.work'
    scratch.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=scratch, prefix='native-') as tmp:
        out = Path(tmp)
        project = HOME / 'tests/switch'
        report = project_build(project, out / 'cli', 'douyin')
        if report['status'] != 'built':
            raise AssertionError(report)
        verify_editor(project, out / 'cli/export.zip', out / 'editor.json')
        for case in ('paths', 'space_contracts', 'script_services', 'script_guard', 'script_errors', 'script_fields'):
            print('RUN', case, flush=True)
            subprocess.run([sys.executable, '-B', '-X', 'utf8', f'tests/p6_{case}.py', out / case],
                           cwd=HOME, check=True, timeout=600)


if __name__ == '__main__':
    main()
