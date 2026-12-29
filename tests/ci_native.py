"""Focused Windows merge checks on a compiled SDK with the pinned toolchain."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import time

import editor
from editor import HOME, toolcheck
from cli import project_build
from toolchain import sha256_file, verify_file

CASES = ('paths', 'space_contracts', 'script_services', 'script_guard', 'script_errors', 'script_fields')


def check_editor(out):
    # This worker owns the editor profile and diagnostic files, even on concurrent runs.
    editor.CACHE = out
    project = HOME / 'tests/switch'
    report = project_build(project, out / 'cli', 'douyin')
    if report['status'] != 'built':
        raise AssertionError(report)
    editor.verify_editor(project, out / 'cli/export.zip', out / 'editor.json')


def check(name, scratch, preview):
    print('RUN', name, flush=True)
    start = time.monotonic()
    with TemporaryDirectory(dir=scratch, prefix='n-') as tmp:
        if name == 'preview':
            args = ['tests/ci_plugin.py', preview]
        elif name == 'editor':
            args = ['tests/ci_native.py', '--editor-worker', tmp]
        else:
            args = [f'tests/p6_{name}.py', Path(tmp) / 'out']
        # Keep the preview extractor's system TEMP outside the checkout.
        proc = subprocess.run([sys.executable, '-B', '-X', 'utf8', *args], cwd=HOME,
                              env=dict(os.environ, GDMINI_TEMP=tmp), timeout=600,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return proc.returncode, proc.stdout.decode('utf8', 'replace'), time.monotonic() - start


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs', type=int, choices=range(1, 9), default=1)
    parser.add_argument('--preview', type=Path, help='also test the unpacked slim ZIP')
    parser.add_argument('--editor-worker', type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if not __debug__:
        raise SystemExit('Python assertions must be enabled')
    if args.editor_worker:
        return check_editor(args.editor_worker)
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    scratch = Path(os.environ.get('GDMINI_TEMP') or HOME / '.work').resolve()
    names = ['editor', *CASES]
    if args.preview:
        args.preview = args.preview.resolve(strict=True)
        digest = sha256_file(args.preview)
        names.insert(0, 'preview')
    failures = []
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        tasks = {pool.submit(check, name, scratch, args.preview): name for name in names}
        for task in as_completed(tasks):
            name = tasks[task]
            try:
                code, log, seconds = task.result()
                print(f'{"FAIL" if code else "PASS"} {name} ({seconds:.1f}s)\n{log}', flush=True)
            except (OSError, subprocess.TimeoutExpired) as error:
                print('FAIL', name, error, flush=True)
                code = 1
            if code:
                failures.append(name)
    if failures:
        raise SystemExit('Failed native checks: ' + ', '.join(failures))
    if args.preview:
        verify_file(args.preview, digest, 'CI_PREVIEW')


if __name__ == '__main__':
    main()
