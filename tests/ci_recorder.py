"""Provision a fresh CI runner from a trusted Recorder ZIP or verify the restored cache."""
import argparse
import os
from pathlib import Path
import shutil
import tempfile
import urllib.request
from zipfile import BadZipFile

from ci_plugin import HOME, RECORDER, recorder_files, toolcheck
from source import PIN, Unsupported
from toolchain import verify_recorder


def install(archive, *, allow_legacy=False):
    # Only write the reviewed members after checking all hashes.
    binaries = recorder_files(archive, allow_legacy=allow_legacy)
    RECORDER.mkdir(parents=True, exist_ok=False)
    for name, data in binaries.items():
        (RECORDER / name).write_bytes(data)
        if 'platform=macos' in PIN['options']:
            (RECORDER / name).chmod(0o755)


def prepare(optional, url, local):
    if RECORDER.exists():
        print('Verifying cached Recorder', RECORDER)
    elif local:
        install(Path(local), allow_legacy=optional)
    elif url:
        if not url.startswith('https://'):
            raise ValueError('GDMINI_RECORDER_URL must be an HTTPS URL')
        (HOME / '.work').mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=HOME / '.work') as tmp:
            archive = Path(tmp) / 'recorder.zip'
            with urllib.request.urlopen(url, timeout=120) as response, archive.open('wb') as output:
                shutil.copyfileobj(response, output)
            install(archive, allow_legacy=optional)
    else:
        hint = ('No pinned Recorder cache. Set GDMINI_RECORDER_URL to a standalone ZIP matching '
                'build/toolchain.json or provide a local GDMINI_RECORDER_ZIP. See compat/README.md.')
        if not optional:
            raise SystemExit(hint)
        message = 'SKIP Recorder-dependent tests and preview upload (not verified). ' + hint
        print('::notice::' + message)
        if os.getenv('GITHUB_STEP_SUMMARY'):
            with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf8') as summary:
                print(message, file=summary)
        return False
    # Check both paths with the same editor, ClassDB and Recorder pins.
    toolcheck(require_current=not optional)
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--optional', action='store_true', help='PR checks only. Never used for releases.')
    try:
        ready = prepare(parser.parse_args().optional, os.getenv('GDMINI_RECORDER_URL'), os.getenv('GDMINI_RECORDER_ZIP'))
    except (BadZipFile, OSError, ValueError, Unsupported) as exc:
        parser.error(f'{exc}. Use a clean GDMINI_TOOLS directory, run npm run setup:godot, then retry with '
                     'a GDMINI_RECORDER_ZIP matching build/toolchain.json. See compat/README.md.')
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf8') as output:
            print('ready=' + str(ready).lower(), file=output)
            # A compatible legacy pair may exercise the PR, but must never
            # populate the shared cache used by a release of this toolchain.
            current = ready and verify_recorder(PIN, RECORDER)
            print('current=' + str(current).lower(), file=output)
